import { authorizeAdmin } from "./auth";
import {
  expireHolds,
  getPlanByCode,
  getSettings,
  listPlans,
  settingNumber,
  unitPriceFor,
  upsertCustomer,
  writeOutbox,
  type BookingRow,
  type PaymentRow,
  type PlanRow,
  type PriceRow,
  type SlotRow,
  type VoucherRow,
} from "./db";
import {
  createOutboxProvider,
  createResendProvider,
  type EmailProvider,
} from "./email";
import {
  ecpayCheckoutUrl,
  generateCheckMacValue,
  sanitizeEcpayText,
  taipeiTradeDate,
  verifyCheckMacValue,
  type EcpayParams,
} from "./ecpay";
import {
  corsHeaders,
  html,
  isEmail,
  json,
  nowIso,
  parseOrigins,
  readForm,
  redirect,
  text,
  withCors,
} from "./http";
import { merchantTradeNo, randomCode, randomId, randomToken, sha256Hex } from "./ids";
import {
  bookingConfirmMail,
  cancelMail,
  giftPaidMail,
  giftRedeemMail,
  rescheduleMail,
  sendPair,
  venueMail,
} from "./notify";
import { evaluateChangePolicy, quoteAmount, type CancelPolicy } from "./policy";
import { computeEnd, findConflicts, slotTakenByBooking } from "./slots";

type PlanWithPrices = PlanRow & { prices: PriceRow[] };

function policyFrom(settings: Record<string, string>): CancelPolicy {
  return {
    cancelFullRefundDays: settingNumber(settings, "cancel_full_refund_days", 7),
    rescheduleLimit: settingNumber(settings, "reschedule_limit", 1),
    refundRatioBefore: settingNumber(settings, "refund_ratio_before", 1),
    refundRatioWithin: settingNumber(settings, "refund_ratio_within", 0),
  };
}

function publicPlan(plan: PlanWithPrices) {
  return {
    code: plan.code,
    name: plan.name,
    summary: plan.summary,
    minParty: plan.min_party,
    maxParty: plan.max_party,
    durationMinutes: plan.duration_minutes,
    durationLabel: plan.duration_label,
    bookable: Boolean(plan.bookable),
    giftable: Boolean(plan.giftable),
    pricePublished: Boolean(plan.price_published),
    prices: plan.price_published
      ? plan.prices.map((price) => ({
          partySize: price.party_size,
          unitPrice: price.unit_price,
          total: quoteAmount(price.unit_price, price.party_size),
        }))
      : [],
    priceNote: plan.price_published ? "" : "價格即將公布",
  };
}

async function emailProvider(env: Env): Promise<EmailProvider> {
  const writer = {
    write: (message: Parameters<typeof writeOutbox>[1], provider: string, status: string) =>
      writeOutbox(env.DB, message, provider, status),
  };
  const mode = (env.EMAIL_MODE || "outbox").toLowerCase();
  if (mode === "live" && env.EMAIL_PROVIDER === "resend" && env.RESEND_API_KEY) {
    return createResendProvider(env.RESEND_API_KEY, env.MAIL_FROM, writer);
  }
  return createOutboxProvider(writer);
}

async function loadBookings(db: D1Database): Promise<BookingRow[]> {
  const { results } = await db.prepare("SELECT * FROM bookings").all<BookingRow>();
  return results ?? [];
}

async function loadSlots(db: D1Database): Promise<SlotRow[]> {
  const { results } = await db.prepare("SELECT * FROM slots ORDER BY starts_at").all<SlotRow>();
  return results ?? [];
}

function slotIsFree(slot: SlotRow, bookings: BookingRow[], now: string): boolean {
  if (slot.status !== "open") return false;
  return !bookings.some((booking) =>
    slotTakenByBooking(
      {
        status: booking.status,
        holdExpiresAt: booking.hold_expires_at,
        slotId: booking.slot_id,
      },
      slot.id,
      now,
    ),
  );
}

async function checkoutFields(
  env: Env,
  input: { tradeNo: string; amount: number; itemName: string; desc: string },
): Promise<{ action: string; fields: EcpayParams }> {
  const fields: EcpayParams = {
    MerchantID: env.ECPAY_MERCHANT_ID,
    MerchantTradeNo: input.tradeNo,
    MerchantTradeDate: taipeiTradeDate(),
    PaymentType: "aio",
    TotalAmount: String(input.amount),
    TradeDesc: sanitizeEcpayText(input.desc, 200) || "Postea booking",
    ItemName: sanitizeEcpayText(input.itemName, 200) || "Postea",
    ReturnURL: `${env.WORKER_PUBLIC_URL.replace(/\/$/, "")}/ecpay/return`,
    ChoosePayment: "Credit",
    EncryptType: "1",
    ClientBackURL: `${env.PUBLIC_SITE_URL.replace(/\/$/, "")}/book/result/`,
    OrderResultURL: `${env.WORKER_PUBLIC_URL.replace(/\/$/, "")}/ecpay/result`,
    NeedExtraPaidInfo: "N",
  };
  fields.CheckMacValue = await generateCheckMacValue(fields, env.ECPAY_HASH_KEY, env.ECPAY_HASH_IV);
  return { action: ecpayCheckoutUrl(env.ECPAY_ENV), fields };
}

async function uniqueVoucherCode(db: D1Database): Promise<string> {
  for (let i = 0; i < 8; i += 1) {
    const code = randomCode(12);
    const existing = await db.prepare("SELECT id FROM gift_vouchers WHERE code = ?").bind(code).first();
    if (!existing) return code;
  }
  throw new Error("無法產生兌換碼");
}

async function confirmPaidBooking(env: Env, booking: BookingRow, payment: PaymentRow, payload: EcpayParams): Promise<void> {
  if (booking.status === "confirmed" || booking.status === "rescheduled" || booking.status === "completed") {
    return;
  }
  const stamp = nowIso();
  await env.DB.prepare(
    `UPDATE bookings SET status = 'confirmed', confirmed_at = ?, updated_at = ?, hold_expires_at = NULL WHERE id = ?`,
  )
    .bind(stamp, stamp, booking.id)
    .run();
  await env.DB.prepare(
    `UPDATE payments SET status = 'paid', ecpay_trade_no = ?, raw_payload = ?, paid_at = ? WHERE id = ?`,
  )
    .bind(payload.TradeNo ?? "", JSON.stringify(payload), stamp, payment.id)
    .run();

  const plan = await env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(booking.plan_id).first<PlanRow>();
  const slot = booking.slot_id
    ? await env.DB.prepare("SELECT * FROM slots WHERE id = ?").bind(booking.slot_id).first<SlotRow>()
    : null;
  if (!plan || !slot) return;
  const settings = await getSettings(env.DB);
  const manageUrl = `${env.PUBLIC_SITE_URL.replace(/\/$/, "")}/manage/?token=${encodeURIComponent(booking.manage_token)}`;
  const mail = bookingConfirmMail({ booking: { ...booking, status: "confirmed" }, plan, slot, manageUrl });
  const provider = await emailProvider(env);
  await sendPair(provider, mail.guest, settings.notify_email ?? "", mail.host);
}

async function confirmPaidVoucher(env: Env, voucher: VoucherRow, payment: PaymentRow, payload: EcpayParams): Promise<void> {
  if (voucher.status === "unused" || voucher.status === "redeemed") return;
  const stamp = nowIso();
  await env.DB.prepare(`UPDATE gift_vouchers SET status = 'unused', paid_at = ?, hold_expires_at = NULL WHERE id = ?`)
    .bind(stamp, voucher.id)
    .run();
  await env.DB.prepare(
    `UPDATE payments SET status = 'paid', ecpay_trade_no = ?, raw_payload = ?, paid_at = ? WHERE id = ?`,
  )
    .bind(payload.TradeNo ?? "", JSON.stringify(payload), stamp, payment.id)
    .run();
  const plan = await env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(voucher.plan_id).first<PlanRow>();
  if (!plan) return;
  const settings = await getSettings(env.DB);
  const voucherUrl = `${env.PUBLIC_SITE_URL.replace(/\/$/, "")}/gifts/voucher/?t=${encodeURIComponent(voucher.public_token)}`;
  const mail = giftPaidMail({ ...voucher, status: "unused" }, plan, voucherUrl);
  const provider = await emailProvider(env);
  await sendPair(provider, mail.guest, settings.notify_email ?? "", mail.host);
}

async function handleEcpayNotify(env: Env, params: EcpayParams, apply: boolean): Promise<Response> {
  const ok = await verifyCheckMacValue(params, env.ECPAY_HASH_KEY, env.ECPAY_HASH_IV);
  if (!ok) return text("0|Error", 400);
  if (params.SimulatePaid === "1") return text("1|OK");
  const tradeNo = params.MerchantTradeNo ?? "";
  const payment = await env.DB.prepare("SELECT * FROM payments WHERE merchant_trade_no = ?")
    .bind(tradeNo)
    .first<PaymentRow>();
  if (!payment) return text("1|OK");
  if (!apply) return text("1|OK");
  if (params.RtnCode === "1") {
    if (payment.status !== "paid") {
      if (payment.kind === "booking" && payment.booking_id) {
        const booking = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(payment.booking_id).first<BookingRow>();
        if (booking) await confirmPaidBooking(env, booking, payment, params);
      }
      if (payment.kind === "gift" && payment.gift_voucher_id) {
        const voucher = await env.DB.prepare("SELECT * FROM gift_vouchers WHERE id = ?")
          .bind(payment.gift_voucher_id)
          .first<VoucherRow>();
        if (voucher) await confirmPaidVoucher(env, voucher, payment, params);
      }
    }
  } else if (payment.status === "pending") {
    await env.DB.prepare("UPDATE payments SET status = 'failed', raw_payload = ? WHERE id = ?")
      .bind(JSON.stringify(params), payment.id)
      .run();
  }
  return text("1|OK");
}

async function requireAdmin(request: Request, env: Env): Promise<Response | null> {
  const ok = await authorizeAdmin(request, env);
  if (!ok) return json({ error: "需要後台驗證" }, 401);
  return null;
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const db = env.DB;
  const now = nowIso();
  await expireHolds(db, now);
  const settings = await getSettings(db);
  const holdMinutes = settingNumber(settings, "hold_minutes", 15);
  const bufferMinutes = settingNumber(settings, "buffer_minutes", 60);
  const path = url.pathname.replace(/\/$/, "") || "/";

  if (request.method === "GET" && path === "/api/health") {
    return json({ ok: true, env: env.APP_ENV, emailMode: env.EMAIL_MODE });
  }

  if (request.method === "GET" && path === "/api/plans") {
    const plans = await listPlans(db);
    return json({
      plans: plans.map(publicPlan),
      holdMinutes,
      bufferMinutes,
      policy: policyFrom(settings),
    });
  }

  if (request.method === "GET" && path === "/api/slots") {
    const planCode = url.searchParams.get("plan") ?? "";
    const plan = planCode ? await getPlanByCode(db, planCode) : null;
    const duration = plan?.duration_minutes ?? settingNumber(settings, "default_duration_minutes", 120);
    const slots = await loadSlots(db);
    const bookings = await loadBookings(db);
    const open = slots
      .filter((slot) => slotIsFree(slot, bookings, now))
      .filter((slot) => Date.parse(slot.starts_at) > Date.parse(now))
      .map((slot) => ({
        id: slot.id,
        startsAt: slot.starts_at,
        endsAt: slot.ends_at || computeEnd(slot.starts_at, duration),
      }));
    return json({ slots: open, durationMinutes: duration });
  }

  if (request.method === "POST" && path === "/api/bookings") {
    const body = await readForm(request);
    const plan = await getPlanByCode(db, body.planCode ?? "");
    const partySize = Number(body.partySize);
    if (!plan || !plan.bookable) return json({ error: "這個方案目前不能預約" }, 400);
    if (!Number.isInteger(partySize) || partySize < plan.min_party || partySize > plan.max_party) {
      return json({ error: "人數不符合這個方案" }, 400);
    }
    const unit = unitPriceFor(plan, partySize);
    if (unit == null) return json({ error: "價格即將公布，請先私訊詢問" }, 400);
    if (!body.contactName || !isEmail(body.contactEmail ?? "")) return json({ error: "請填寫姓名與有效 email" }, 400);
    const slot = await db.prepare("SELECT * FROM slots WHERE id = ?").bind(body.slotId ?? "").first<SlotRow>();
    if (!slot) return json({ error: "找不到這個時段" }, 400);
    const bookings = await loadBookings(db);
    if (!slotIsFree(slot, bookings, now)) return json({ error: "這個時段剛被預約，請另選時段" }, 409);

    const customerId = await upsertCustomer(db, {
      email: body.contactEmail,
      name: body.contactName,
      phone: body.contactPhone ?? "",
    });
    const bookingId = randomId("bkg_");
    const tradeNo = merchantTradeNo();
    const manageToken = randomToken();
    const holdExpires = new Date(Date.now() + holdMinutes * 60_000).toISOString();
    const amount = quoteAmount(unit, partySize);
    await db
      .prepare(
        `INSERT INTO bookings (
          id, public_code, customer_id, plan_id, party_size, slot_id, status, amount,
          contact_name, contact_email, contact_phone, note, venue, hold_expires_at, reschedule_count,
          gift_voucher_id, merchant_trade_no, manage_token, manage_token_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?, ?, ?, ?, '', ?, 0, NULL, ?, ?, ?, ?, ?)`,
      )
      .bind(
        bookingId,
        randomCode(8),
        customerId,
        plan.id,
        partySize,
        slot.id,
        amount,
        body.contactName,
        body.contactEmail.trim().toLowerCase(),
        body.contactPhone ?? "",
        body.note ?? "",
        holdExpires,
        tradeNo,
        manageToken,
        await sha256Hex(manageToken),
        now,
        now,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO payments (id, kind, booking_id, gift_voucher_id, merchant_trade_no, amount, status, created_at)
         VALUES (?, 'booking', ?, NULL, ?, ?, 'pending', ?)`,
      )
      .bind(randomId("pay_"), bookingId, tradeNo, amount, now)
      .run();

    const checkout = await checkoutFields(env, {
      tradeNo,
      amount,
      itemName: `${plan.name} ${partySize}人`,
      desc: "Postea booking",
    });
    return json({
      bookingId,
      merchantTradeNo: tradeNo,
      amount,
      holdExpiresAt: holdExpires,
      checkout,
    });
  }

  if (request.method === "GET" && path === "/api/bookings/status") {
    const tradeNo = url.searchParams.get("tradeNo") ?? "";
    const payment = await db.prepare("SELECT * FROM payments WHERE merchant_trade_no = ?").bind(tradeNo).first<PaymentRow>();
    if (!payment) return json({ error: "找不到這筆付款" }, 404);
    if (payment.kind === "booking" && payment.booking_id) {
      const booking = await db.prepare("SELECT * FROM bookings WHERE id = ?").bind(payment.booking_id).first<BookingRow>();
      const plan = booking
        ? await db.prepare("SELECT * FROM plans WHERE id = ?").bind(booking.plan_id).first<PlanRow>()
        : null;
      const slot = booking?.slot_id
        ? await db.prepare("SELECT * FROM slots WHERE id = ?").bind(booking.slot_id).first<SlotRow>()
        : null;
      return json({
        kind: "booking",
        paymentStatus: payment.status,
        bookingStatus: booking?.status ?? "",
        planName: plan?.name ?? "",
        partySize: booking?.party_size ?? 0,
        amount: booking?.amount ?? payment.amount,
        startsAt: slot?.starts_at ?? "",
        contactName: booking?.contact_name ?? "",
        venue: booking?.venue ?? "",
      });
    }
    const voucher = payment.gift_voucher_id
      ? await db.prepare("SELECT * FROM gift_vouchers WHERE id = ?").bind(payment.gift_voucher_id).first<VoucherRow>()
      : null;
    const plan = voucher ? await db.prepare("SELECT * FROM plans WHERE id = ?").bind(voucher.plan_id).first<PlanRow>() : null;
    return json({
      kind: "gift",
      paymentStatus: payment.status,
      voucherStatus: voucher?.status ?? "",
      planName: plan?.name ?? "",
      partySize: voucher?.party_size ?? 0,
      amount: voucher?.amount ?? payment.amount,
      publicToken: voucher?.status === "unused" || voucher?.status === "redeemed" ? voucher.public_token : "",
      code: voucher?.status === "unused" || voucher?.status === "redeemed" ? voucher.code : "",
    });
  }

  if (request.method === "POST" && path === "/api/gifts") {
    const body = await readForm(request);
    const plan = await getPlanByCode(db, body.planCode ?? "");
    const partySize = Number(body.partySize);
    if (!plan || !plan.giftable) return json({ error: "這個方案目前不能做成禮券" }, 400);
    if (!Number.isInteger(partySize) || partySize < plan.min_party || partySize > plan.max_party) {
      return json({ error: "人數不符合這個方案" }, 400);
    }
    const unit = unitPriceFor(plan, partySize);
    if (unit == null) return json({ error: "價格即將公布，請先私訊詢問" }, 400);
    if (!body.buyerName || !isEmail(body.buyerEmail ?? "") || !body.recipientName) {
      return json({ error: "請填寫買家資料與收禮人名字" }, 400);
    }
    const customerId = await upsertCustomer(db, {
      email: body.buyerEmail,
      name: body.buyerName,
      phone: body.buyerPhone ?? "",
    });
    const voucherId = randomId("gft_");
    const tradeNo = merchantTradeNo();
    const amount = quoteAmount(unit, partySize);
    const code = await uniqueVoucherCode(db);
    const publicToken = randomToken(18);
    const holdExpires = new Date(Date.now() + holdMinutes * 60_000).toISOString();
    await db
      .prepare(
        `INSERT INTO gift_vouchers (
          id, code, public_token, plan_id, party_size, amount, buyer_customer_id, buyer_name, buyer_email,
          recipient_name, message, status, expires_at, merchant_trade_no, hold_expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', NULL, ?, ?, ?)`,
      )
      .bind(
        voucherId,
        code,
        publicToken,
        plan.id,
        partySize,
        amount,
        customerId,
        body.buyerName,
        body.buyerEmail.trim().toLowerCase(),
        body.recipientName,
        body.message ?? "",
        tradeNo,
        holdExpires,
        now,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO payments (id, kind, booking_id, gift_voucher_id, merchant_trade_no, amount, status, created_at)
         VALUES (?, 'gift', NULL, ?, ?, ?, 'pending', ?)`,
      )
      .bind(randomId("pay_"), voucherId, tradeNo, amount, now)
      .run();
    const checkout = await checkoutFields(env, {
      tradeNo,
      amount,
      itemName: `禮券 ${plan.name} ${partySize}人`,
      desc: "Postea gift",
    });
    return json({ voucherId, merchantTradeNo: tradeNo, amount, checkout });
  }

  if (request.method === "GET" && path === "/api/gifts/voucher") {
    const token = url.searchParams.get("t") ?? "";
    const voucher = await db.prepare("SELECT * FROM gift_vouchers WHERE public_token = ?").bind(token).first<VoucherRow>();
    if (!voucher || voucher.status === "pending_payment" || voucher.status === "cancelled") {
      return json({ error: "找不到這張禮券" }, 404);
    }
    const plan = await db.prepare("SELECT * FROM plans WHERE id = ?").bind(voucher.plan_id).first<PlanRow>();
    return json({
      recipientName: voucher.recipient_name,
      message: voucher.message,
      planName: plan?.name ?? "",
      partySize: voucher.party_size,
      status: voucher.status,
      code: voucher.code,
      expiresAt: voucher.expires_at,
    });
  }

  if (request.method === "POST" && path === "/api/gifts/lookup") {
    const body = await readForm(request);
    const code = (body.code ?? "").trim().toUpperCase();
    const voucher = await db.prepare("SELECT * FROM gift_vouchers WHERE code = ?").bind(code).first<VoucherRow>();
    if (!voucher || voucher.status === "pending_payment" || voucher.status === "cancelled") {
      return json({ error: "兌換碼不正確" }, 404);
    }
    if (voucher.status === "redeemed") return json({ error: "這張禮券已經用過了" }, 409);
    if (voucher.expires_at && Date.parse(voucher.expires_at) < Date.parse(now)) {
      return json({ error: "這張禮券已過期" }, 409);
    }
    const plan = await db.prepare("SELECT * FROM plans WHERE id = ?").bind(voucher.plan_id).first<PlanRow>();
    return json({
      planCode: plan?.code ?? "",
      planName: plan?.name ?? "",
      partySize: voucher.party_size,
      recipientName: voucher.recipient_name,
    });
  }

  if (request.method === "POST" && path === "/api/gifts/redeem") {
    const body = await readForm(request);
    const code = (body.code ?? "").trim().toUpperCase();
    const voucher = await db.prepare("SELECT * FROM gift_vouchers WHERE code = ?").bind(code).first<VoucherRow>();
    if (!voucher || voucher.status !== "unused") return json({ error: "這張禮券不能兌換" }, 409);
    if (!body.contactName || !isEmail(body.contactEmail ?? "")) return json({ error: "請填寫姓名與有效 email" }, 400);
    const slot = await db.prepare("SELECT * FROM slots WHERE id = ?").bind(body.slotId ?? "").first<SlotRow>();
    if (!slot) return json({ error: "找不到這個時段" }, 400);
    const bookings = await loadBookings(db);
    if (!slotIsFree(slot, bookings, now)) return json({ error: "這個時段剛被預約，請另選時段" }, 409);
    const plan = await db.prepare("SELECT * FROM plans WHERE id = ?").bind(voucher.plan_id).first<PlanRow>();
    if (!plan) return json({ error: "方案不存在" }, 400);
    const customerId = await upsertCustomer(db, {
      email: body.contactEmail,
      name: body.contactName,
      phone: body.contactPhone ?? "",
    });
    const bookingId = randomId("bkg_");
    const manageToken = randomToken();
    await db
      .prepare(
        `INSERT INTO bookings (
          id, public_code, customer_id, plan_id, party_size, slot_id, status, amount,
          contact_name, contact_email, contact_phone, note, venue, hold_expires_at, reschedule_count,
          gift_voucher_id, merchant_trade_no, manage_token, manage_token_hash, created_at, updated_at, confirmed_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, '', NULL, 0, ?, NULL, ?, ?, ?, ?, ?)`,
      )
      .bind(
        bookingId,
        randomCode(8),
        customerId,
        plan.id,
        voucher.party_size,
        slot.id,
        voucher.amount,
        body.contactName,
        body.contactEmail.trim().toLowerCase(),
        body.contactPhone ?? "",
        body.note ?? "",
        voucher.id,
        manageToken,
        await sha256Hex(manageToken),
        now,
        now,
        now,
      )
      .run();
    const updated = await db
      .prepare(`UPDATE gift_vouchers SET status = 'redeemed', redeemed_booking_id = ?, redeemed_at = ? WHERE id = ? AND status = 'unused'`)
      .bind(bookingId, now, voucher.id)
      .run();
    if (!updated.meta.changes) {
      await db.prepare("DELETE FROM bookings WHERE id = ?").bind(bookingId).run();
      return json({ error: "這張禮券已經用過了" }, 409);
    }
    const booking = await db.prepare("SELECT * FROM bookings WHERE id = ?").bind(bookingId).first<BookingRow>();
    const manageUrl = `${env.PUBLIC_SITE_URL.replace(/\/$/, "")}/manage/?token=${encodeURIComponent(manageToken)}`;
    if (booking) {
      const mail = giftRedeemMail(booking, plan, slot, manageUrl);
      const provider = await emailProvider(env);
      await sendPair(provider, mail.guest, settings.notify_email ?? "", mail.host);
    }
    return json({ ok: true, bookingId, manageToken, startsAt: slot.starts_at, planName: plan.name });
  }

  if (request.method === "GET" && path === "/api/manage") {
    const token = url.searchParams.get("token") ?? "";
    const hash = await sha256Hex(token);
    const booking = await db.prepare("SELECT * FROM bookings WHERE manage_token_hash = ?").bind(hash).first<BookingRow>();
    if (!booking) return json({ error: "連結無效" }, 404);
    const plan = await db.prepare("SELECT * FROM plans WHERE id = ?").bind(booking.plan_id).first<PlanRow>();
    const slot = booking.slot_id
      ? await db.prepare("SELECT * FROM slots WHERE id = ?").bind(booking.slot_id).first<SlotRow>()
      : null;
    const decision = slot
      ? evaluateChangePolicy({
          nowIso: now,
          startsAt: slot.starts_at,
          amount: booking.amount,
          rescheduleCount: booking.reschedule_count,
          status: booking.status,
          policy: policyFrom(settings),
        })
      : null;
    return json({
      status: booking.status,
      planName: plan?.name ?? "",
      planCode: plan?.code ?? "",
      partySize: booking.party_size,
      amount: booking.amount,
      startsAt: slot?.starts_at ?? "",
      venue: booking.venue,
      contactName: booking.contact_name,
      policy: decision,
    });
  }

  if (request.method === "POST" && path === "/api/manage/cancel") {
    const body = await readForm(request);
    const hash = await sha256Hex(body.token ?? "");
    const booking = await db.prepare("SELECT * FROM bookings WHERE manage_token_hash = ?").bind(hash).first<BookingRow>();
    if (!booking) return json({ error: "連結無效" }, 404);
    const slot = booking.slot_id
      ? await db.prepare("SELECT * FROM slots WHERE id = ?").bind(booking.slot_id).first<SlotRow>()
      : null;
    if (!slot) return json({ error: "沒有時段" }, 400);
    const decision = evaluateChangePolicy({
      nowIso: now,
      startsAt: slot.starts_at,
      amount: booking.amount,
      rescheduleCount: booking.reschedule_count,
      status: booking.status,
      policy: policyFrom(settings),
    });
    if (!decision.canCancel) return json({ error: decision.reason }, 400);
    await db
      .prepare(`UPDATE bookings SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ?`)
      .bind(now, now, booking.id)
      .run();
    if (decision.refundAmount > 0) {
      await db
        .prepare(`INSERT INTO refunds (id, booking_id, amount, status, note, created_at) VALUES (?, ?, ?, 'pending_manual', ?, ?)`)
        .bind(randomId("rfd_"), booking.id, decision.refundAmount, "客人取消，待手動退款", now)
        .run();
      await db.prepare(`UPDATE bookings SET status = 'refunded', updated_at = ? WHERE id = ?`).bind(now, booking.id).run();
    }
    const plan = await db.prepare("SELECT * FROM plans WHERE id = ?").bind(booking.plan_id).first<PlanRow>();
    if (plan) {
      const provider = await emailProvider(env);
      const mail = cancelMail(booking, plan, decision.refundAmount);
      await sendPair(provider, mail, settings.notify_email ?? "", {
        subject: `取消：${plan.name}／${booking.contact_name}`,
        textBody: `${booking.contact_name} 取消了預約。退款 NT$${decision.refundAmount}，請手動處理。`,
        htmlBody: mail.htmlBody,
        kind: "cancel_host",
        relatedType: "booking",
        relatedId: booking.id,
      });
    }
    return json({ ok: true, refundAmount: decision.refundAmount });
  }

  if (request.method === "POST" && path === "/api/manage/reschedule") {
    const body = await readForm(request);
    const hash = await sha256Hex(body.token ?? "");
    const booking = await db.prepare("SELECT * FROM bookings WHERE manage_token_hash = ?").bind(hash).first<BookingRow>();
    if (!booking) return json({ error: "連結無效" }, 404);
    const slot = booking.slot_id
      ? await db.prepare("SELECT * FROM slots WHERE id = ?").bind(booking.slot_id).first<SlotRow>()
      : null;
    if (!slot) return json({ error: "沒有時段" }, 400);
    const decision = evaluateChangePolicy({
      nowIso: now,
      startsAt: slot.starts_at,
      amount: booking.amount,
      rescheduleCount: booking.reschedule_count,
      status: booking.status,
      policy: policyFrom(settings),
    });
    if (!decision.canReschedule) return json({ error: decision.reason }, 400);
    const next = await db.prepare("SELECT * FROM slots WHERE id = ?").bind(body.slotId ?? "").first<SlotRow>();
    if (!next) return json({ error: "找不到新時段" }, 400);
    const bookings = await loadBookings(db);
    if (!slotIsFree(next, bookings.filter((row) => row.id !== booking.id), now)) {
      return json({ error: "這個時段剛被預約，請另選時段" }, 409);
    }
    await db
      .prepare(
        `UPDATE bookings SET slot_id = ?, status = 'rescheduled', reschedule_count = reschedule_count + 1, venue = '', updated_at = ? WHERE id = ?`,
      )
      .bind(next.id, now, booking.id)
      .run();
    const plan = await db.prepare("SELECT * FROM plans WHERE id = ?").bind(booking.plan_id).first<PlanRow>();
    if (plan) {
      const manageUrl = `${env.PUBLIC_SITE_URL.replace(/\/$/, "")}/manage/?token=${encodeURIComponent(body.token ?? "")}`;
      const provider = await emailProvider(env);
      const mail = rescheduleMail(booking, plan, next, manageUrl);
      await sendPair(provider, mail, settings.notify_email ?? "", {
        subject: `改期：${plan.name}／${booking.contact_name}`,
        textBody: `${booking.contact_name} 已改期。`,
        htmlBody: mail.htmlBody,
        kind: "reschedule_host",
        relatedType: "booking",
        relatedId: booking.id,
      });
    }
    return json({ ok: true, startsAt: next.starts_at });
  }

  if (path.startsWith("/api/admin")) {
    const denied = await requireAdmin(request, env);
    if (denied) return denied;
    return handleAdmin(request, env, url, settings, bufferMinutes);
  }

  return json({ error: "找不到這個路徑" }, 404);
}

async function handleAdmin(
  request: Request,
  env: Env,
  url: URL,
  settings: Record<string, string>,
  bufferMinutes: number,
): Promise<Response> {
  const db = env.DB;
  const path = url.pathname.replace(/\/$/, "") || "/";
  const now = nowIso();

  if (request.method === "GET" && path === "/api/admin/slots") {
    return json({ slots: await loadSlots(db), bufferMinutes });
  }

  if (request.method === "POST" && path === "/api/admin/slots") {
    const body = await readForm(request);
    const startsAt = body.startsAt ?? "";
    if (!startsAt || Number.isNaN(Date.parse(startsAt))) return json({ error: "請填開始時間" }, 400);
    const duration = Number(body.durationMinutes) || settingNumber(settings, "default_duration_minutes", 120);
    const endsAt = body.endsAt && !Number.isNaN(Date.parse(body.endsAt)) ? body.endsAt : computeEnd(startsAt, duration);
    const existing = await loadSlots(db);
    const conflicts = findConflicts({ startsAt, endsAt, status: "open" }, existing.map((slot) => ({
      id: slot.id,
      startsAt: slot.starts_at,
      endsAt: slot.ends_at,
      status: slot.status,
    })), bufferMinutes);
    if (conflicts.length) return json({ error: "這個時段和既有時段重疊，或緩衝時間不夠" }, 409);
    const id = randomId("slot_");
    await db
      .prepare(`INSERT INTO slots (id, starts_at, ends_at, status, note, created_at) VALUES (?, ?, ?, 'open', ?, ?)`)
      .bind(id, startsAt, endsAt, body.note ?? "", now)
      .run();
    return json({ ok: true, id, startsAt, endsAt });
  }

  const slotMatch = path.match(/^\/api\/admin\/slots\/([^/]+)$/);
  if (slotMatch && (request.method === "PATCH" || request.method === "POST")) {
    const body = await readForm(request);
    const status = body.status === "closed" ? "closed" : "open";
    await db.prepare("UPDATE slots SET status = ? WHERE id = ?").bind(status, slotMatch[1]).run();
    return json({ ok: true });
  }

  if (request.method === "GET" && path === "/api/admin/bookings") {
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const status = url.searchParams.get("status") ?? "";
    const bookings = await loadBookings(db);
    const plans = await listPlans(db);
    const slots = await loadSlots(db);
    const rows = bookings
      .filter((booking) => (status ? booking.status === status : true))
      .filter((booking) => {
        if (!q) return true;
        return [booking.contact_name, booking.contact_email, booking.contact_phone, booking.public_code, booking.merchant_trade_no]
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((booking) => ({
        ...booking,
        planName: plans.find((plan) => plan.id === booking.plan_id)?.name ?? "",
        startsAt: slots.find((slot) => slot.id === booking.slot_id)?.starts_at ?? "",
      }));
    return json({ bookings: rows });
  }

  const bookingMatch = path.match(/^\/api\/admin\/bookings\/([^/]+)$/);
  if (bookingMatch && request.method === "GET") {
    const booking = await db.prepare("SELECT * FROM bookings WHERE id = ?").bind(bookingMatch[1]).first<BookingRow>();
    if (!booking) return json({ error: "找不到預約" }, 404);
    return json({ booking });
  }

  const venueMatch = path.match(/^\/api\/admin\/bookings\/([^/]+)\/venue$/);
  if (venueMatch && request.method === "POST") {
    const body = await readForm(request);
    const venue = (body.venue ?? "").trim();
    if (!venue) return json({ error: "請填地點" }, 400);
    const booking = await db.prepare("SELECT * FROM bookings WHERE id = ?").bind(venueMatch[1]).first<BookingRow>();
    if (!booking) return json({ error: "找不到預約" }, 404);
    await db.prepare("UPDATE bookings SET venue = ?, updated_at = ? WHERE id = ?").bind(venue, now, booking.id).run();
    const plan = await db.prepare("SELECT * FROM plans WHERE id = ?").bind(booking.plan_id).first<PlanRow>();
    const slot = booking.slot_id
      ? await db.prepare("SELECT * FROM slots WHERE id = ?").bind(booking.slot_id).first<SlotRow>()
      : null;
    if (body.notify === "1" && plan && slot) {
      const provider = await emailProvider(env);
      await provider.send(venueMail({ ...booking, venue }, plan, slot));
      if (settings.notify_email) {
        await provider.send({
          ...venueMail({ ...booking, venue }, plan, slot),
          toEmail: settings.notify_email,
          toName: "Tina",
          kind: "venue_host",
        });
      }
    }
    return json({ ok: true });
  }

  const cancelMatch = path.match(/^\/api\/admin\/bookings\/([^/]+)\/cancel$/);
  if (cancelMatch && request.method === "POST") {
    const body = await readForm(request);
    const booking = await db.prepare("SELECT * FROM bookings WHERE id = ?").bind(cancelMatch[1]).first<BookingRow>();
    if (!booking) return json({ error: "找不到預約" }, 404);
    await db
      .prepare(`UPDATE bookings SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ?`)
      .bind(now, now, booking.id)
      .run();
    if (body.refund === "1") {
      await db
        .prepare(`INSERT INTO refunds (id, booking_id, amount, status, note, created_at) VALUES (?, ?, ?, 'pending_manual', ?, ?)`)
        .bind(randomId("rfd_"), booking.id, booking.amount, body.note ?? "後台取消並標記退款", now)
        .run();
      await db.prepare(`UPDATE bookings SET status = 'refunded', updated_at = ? WHERE id = ?`).bind(now, booking.id).run();
    }
    return json({ ok: true });
  }

  const completeMatch = path.match(/^\/api\/admin\/bookings\/([^/]+)\/complete$/);
  if (completeMatch && request.method === "POST") {
    await db
      .prepare(`UPDATE bookings SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?`)
      .bind(now, now, completeMatch[1])
      .run();
    return json({ ok: true });
  }

  const refundMatch = path.match(/^\/api\/admin\/bookings\/([^/]+)\/refund$/);
  if (refundMatch && request.method === "POST") {
    const body = await readForm(request);
    await db
      .prepare(`UPDATE refunds SET status = 'recorded', note = ?, recorded_at = ? WHERE booking_id = ?`)
      .bind(body.note ?? "綠界退款已手動處理", now, refundMatch[1])
      .run();
    await db.prepare(`UPDATE bookings SET status = 'refunded', updated_at = ? WHERE id = ?`).bind(now, refundMatch[1]).run();
    return json({ ok: true });
  }

  if (request.method === "GET" && path === "/api/admin/gifts") {
    const { results } = await db.prepare("SELECT * FROM gift_vouchers ORDER BY created_at DESC").all<VoucherRow>();
    const plans = await listPlans(db);
    return json({
      gifts: (results ?? []).map((gift) => ({
        ...gift,
        planName: plans.find((plan) => plan.id === gift.plan_id)?.name ?? "",
      })),
    });
  }

  if (request.method === "GET" && path === "/api/admin/outbox") {
    const { results } = await db
      .prepare("SELECT * FROM email_outbox ORDER BY created_at DESC LIMIT 200")
      .all<Record<string, string>>();
    return json({ messages: results ?? [] });
  }

  const outboxMatch = path.match(/^\/api\/admin\/outbox\/([^/]+)$/);
  if (outboxMatch && request.method === "GET") {
    const message = await db.prepare("SELECT * FROM email_outbox WHERE id = ?").bind(outboxMatch[1]).first();
    if (!message) return json({ error: "找不到信件" }, 404);
    return json({ message });
  }

  if (request.method === "GET" && path === "/api/admin/settings") {
    const plans = await listPlans(db);
    return json({ settings, plans: plans.map(publicPlan), rawPlans: plans });
  }

  if (request.method === "POST" && path === "/api/admin/settings") {
    const body = await readForm(request);
    const allowed = [
      "buffer_minutes",
      "hold_minutes",
      "cancel_full_refund_days",
      "reschedule_limit",
      "refund_ratio_before",
      "refund_ratio_within",
      "notify_email",
      "default_duration_minutes",
    ];
    for (const key of allowed) {
      if (body[key] == null) continue;
      if (key !== "notify_email" && body[key] === "") continue;
      await db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(key, body[key])
        .run();
    }
    if (body.planCode) {
      const plan = await getPlanByCode(db, body.planCode);
      if (plan) {
        if (body.durationMinutes) {
          await db.prepare("UPDATE plans SET duration_minutes = ? WHERE id = ?").bind(Number(body.durationMinutes), plan.id).run();
        }
        if (body.durationLabel) {
          await db.prepare("UPDATE plans SET duration_label = ? WHERE id = ?").bind(body.durationLabel, plan.id).run();
        }
        if (body.bookable != null) {
          await db.prepare("UPDATE plans SET bookable = ? WHERE id = ?").bind(body.bookable === "1" ? 1 : 0, plan.id).run();
        }
        if (body.pricePublished != null) {
          await db
            .prepare("UPDATE plans SET price_published = ? WHERE id = ?")
            .bind(body.pricePublished === "1" ? 1 : 0, plan.id)
            .run();
        }
        if (body.unitPrice && body.partySize) {
          await db
            .prepare(
              `INSERT INTO plan_prices (plan_id, party_size, unit_price) VALUES (?, ?, ?)
               ON CONFLICT(plan_id, party_size) DO UPDATE SET unit_price = excluded.unit_price`,
            )
            .bind(plan.id, Number(body.partySize), Number(body.unitPrice))
            .run();
        }
      }
    }
    return json({ ok: true, settings: await getSettings(db) });
  }

  return json({ error: "找不到這個後台路徑" }, 404);
}

function autoPostHtml(action: string, fields: EcpayParams): string {
  const inputs = Object.entries(fields)
    .map(([key, value]) => `<input type="hidden" name="${key}" value="${value.replace(/"/g, "&quot;")}" />`)
    .join("");
  return `<!doctype html><html lang="zh-Hant"><body><p>正在前往付款…</p><form id="pay" method="post" action="${action}">${inputs}</form><script>document.getElementById("pay").submit()</script></body></html>`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const allowed = parseOrigins(env.CORS_ORIGINS || env.PUBLIC_SITE_URL);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin, allowed) });
    }

    try {
      if (url.pathname === "/ecpay/return" && request.method === "POST") {
        const params = await readForm(request);
        return handleEcpayNotify(env, params, true);
      }

      if (url.pathname === "/ecpay/result" && request.method === "POST") {
        const params = await readForm(request);
        await handleEcpayNotify(env, params, true);
        const tradeNo = encodeURIComponent(params.MerchantTradeNo ?? "");
        const ok = params.RtnCode === "1" ? "1" : "0";
        return redirect(`${env.PUBLIC_SITE_URL.replace(/\/$/, "")}/book/result/?tradeNo=${tradeNo}&rtn=${ok}`);
      }

      if (url.pathname === "/ecpay/back") {
        return redirect(`${env.PUBLIC_SITE_URL.replace(/\/$/, "")}/experiences/`);
      }

      if (url.pathname === "/dev/checkout" && request.method === "GET" && env.APP_ENV !== "production") {
        return html("<p>請從預約頁建立訂單後再付款。</p>");
      }

      if (url.pathname.startsWith("/api/")) {
        const response = await handleApi(request, env, url);
        return withCors(response, origin, allowed);
      }

      if (url.pathname === "/" || url.pathname === "") {
        return json({ service: "postea-booking", ok: true });
      }

      return withCors(json({ error: "找不到這個路徑" }, 404), origin, allowed);
    } catch (error) {
      const message = error instanceof Error ? error.message : "伺服器錯誤";
      console.error(JSON.stringify({ level: "error", message }));
      return withCors(json({ error: "伺服器暫時無法處理，請稍後再試" }, 500), origin, allowed);
    }
  },

  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await expireHolds(env.DB, nowIso());
  },
} satisfies ExportedHandler<Env>;

export { autoPostHtml };
