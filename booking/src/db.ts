import { nowIso } from "./http";
import { randomId } from "./ids";
import type { EmailMessage } from "./email";

export type PlanRow = {
  id: string;
  code: string;
  name: string;
  summary: string;
  min_party: number;
  max_party: number;
  duration_minutes: number;
  duration_label: string;
  bookable: number;
  giftable: number;
  price_published: number;
  sort_order: number;
};

export type PriceRow = { plan_id: string; party_size: number; unit_price: number };

export type SlotRow = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  note: string;
  created_at: string;
};

export type BookingRow = {
  id: string;
  public_code: string;
  customer_id: string | null;
  plan_id: string;
  party_size: number;
  slot_id: string | null;
  status: string;
  amount: number;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  note: string;
  venue: string;
  hold_expires_at: string | null;
  reschedule_count: number;
  gift_voucher_id: string | null;
  merchant_trade_no: string | null;
  manage_token: string;
  manage_token_hash: string;
  created_at: string;
  updated_at: string;
  confirmed_at: string | null;
  cancelled_at: string | null;
  completed_at: string | null;
};

export type VoucherRow = {
  id: string;
  code: string;
  public_token: string;
  plan_id: string;
  party_size: number;
  amount: number;
  buyer_customer_id: string | null;
  buyer_name: string;
  buyer_email: string;
  recipient_name: string;
  message: string;
  status: string;
  expires_at: string | null;
  redeemed_booking_id: string | null;
  merchant_trade_no: string | null;
  hold_expires_at: string | null;
  created_at: string;
  paid_at: string | null;
  redeemed_at: string | null;
};

export type PaymentRow = {
  id: string;
  kind: string;
  booking_id: string | null;
  gift_voucher_id: string | null;
  merchant_trade_no: string;
  amount: number;
  status: string;
  ecpay_trade_no: string | null;
  raw_payload: string | null;
  paid_at: string | null;
  created_at: string;
};

export async function getSettings(db: D1Database): Promise<Record<string, string>> {
  const { results } = await db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  const out: Record<string, string> = {};
  for (const row of results ?? []) out[row.key] = row.value;
  return out;
}

export function settingNumber(settings: Record<string, string>, key: string, fallback: number): number {
  const n = Number(settings[key]);
  return Number.isFinite(n) ? n : fallback;
}

export async function listPlans(db: D1Database): Promise<Array<PlanRow & { prices: PriceRow[] }>> {
  const plans = await db.prepare("SELECT * FROM plans ORDER BY sort_order, name").all<PlanRow>();
  const prices = await db.prepare("SELECT * FROM plan_prices").all<PriceRow>();
  return (plans.results ?? []).map((plan) => ({
    ...plan,
    prices: (prices.results ?? []).filter((price) => price.plan_id === plan.id),
  }));
}

export async function getPlanByCode(db: D1Database, code: string): Promise<(PlanRow & { prices: PriceRow[] }) | null> {
  const plan = await db.prepare("SELECT * FROM plans WHERE code = ?").bind(code).first<PlanRow>();
  if (!plan) return null;
  const prices = await db.prepare("SELECT * FROM plan_prices WHERE plan_id = ?").bind(plan.id).all<PriceRow>();
  return { ...plan, prices: prices.results ?? [] };
}

export function unitPriceFor(plan: { prices: PriceRow[]; price_published: number }, partySize: number): number | null {
  if (!plan.price_published) return null;
  const row = plan.prices.find((price) => price.party_size === partySize);
  return row ? row.unit_price : null;
}

export async function upsertCustomer(
  db: D1Database,
  input: { email: string; name: string; phone: string },
): Promise<string> {
  const email = input.email.trim().toLowerCase();
  const existing = await db.prepare("SELECT id FROM customers WHERE email = ?").bind(email).first<{ id: string }>();
  const stamp = nowIso();
  if (existing) {
    await db
      .prepare("UPDATE customers SET name = ?, phone = ?, updated_at = ? WHERE id = ?")
      .bind(input.name, input.phone, stamp, existing.id)
      .run();
    return existing.id;
  }
  const id = randomId("cus_");
  await db
    .prepare("INSERT INTO customers (id, email, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, email, input.name, input.phone, stamp, stamp)
    .run();
  return id;
}

export async function writeOutbox(
  db: D1Database,
  message: EmailMessage,
  provider: string,
  status: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO email_outbox
      (id, to_email, to_name, subject, text_body, html_body, kind, related_type, related_id, status, provider, created_at, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      randomId("mail_"),
      message.toEmail,
      message.toName ?? "",
      message.subject,
      message.textBody,
      message.htmlBody,
      message.kind,
      message.relatedType ?? null,
      message.relatedId ?? null,
      status,
      provider,
      nowIso(),
      status === "sent" ? nowIso() : null,
    )
    .run();
}

export async function expireHolds(db: D1Database, now: string): Promise<void> {
  await db
    .prepare(
      `UPDATE bookings SET status = 'cancelled', cancelled_at = ?, updated_at = ?, hold_expires_at = NULL
       WHERE status = 'pending_payment' AND hold_expires_at IS NOT NULL AND hold_expires_at <= ?`,
    )
    .bind(now, now, now)
    .run();
  await db
    .prepare(
      `UPDATE payments SET status = 'failed'
       WHERE status = 'pending' AND booking_id IN (SELECT id FROM bookings WHERE status = 'cancelled' AND confirmed_at IS NULL)`,
    )
    .run();
  await db
    .prepare(
      `UPDATE gift_vouchers SET status = 'cancelled'
       WHERE status = 'pending_payment' AND hold_expires_at IS NOT NULL AND hold_expires_at <= ?`,
    )
    .bind(now)
    .run();
}
