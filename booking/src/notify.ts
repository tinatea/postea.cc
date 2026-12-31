import type { EmailMessage, EmailProvider } from "./email";
import { escapeHtml, formatTaipei, wrapHtml } from "./email";
import type { BookingRow, PlanRow, SlotRow, VoucherRow } from "./db";

function lines(parts: Array<string | undefined | null>): string {
  return parts.filter(Boolean).join("\n");
}

export async function sendPair(
  provider: EmailProvider,
  guest: EmailMessage,
  hostEmail: string,
  host: Omit<EmailMessage, "toEmail" | "toName">,
): Promise<void> {
  await provider.send(guest);
  if (hostEmail) {
    await provider.send({ ...host, toEmail: hostEmail, toName: "Tina" });
  }
}

export function bookingConfirmMail(input: {
  booking: BookingRow;
  plan: PlanRow;
  slot: SlotRow;
  manageUrl: string;
  siteName?: string;
}): { guest: EmailMessage; host: Omit<EmailMessage, "toEmail" | "toName"> } {
  const when = formatTaipei(input.slot.starts_at);
  const subject = `預約成立：${input.plan.name}`;
  const text = lines([
    `${input.booking.contact_name} 你好，`,
    `你的「${input.plan.name}」已經預約成立。`,
    `時間：${when}`,
    `人數：${input.booking.party_size} 人`,
    `金額：NT$${input.booking.amount}`,
    "地點確認後會再寄信通知。",
    `改期或取消：${input.manageUrl}`,
    "Postèa 香語所",
  ]);
  const html = wrapHtml(subject, [
    `${escapeHtml(input.booking.contact_name)} 你好，`,
    `你的「${escapeHtml(input.plan.name)}」已經預約成立。`,
    `時間：${escapeHtml(when)}`,
    `人數：${input.booking.party_size} 人`,
    `金額：NT$${input.booking.amount}`,
    "地點確認後會再寄信通知。",
    `改期或取消：<a href="${escapeHtml(input.manageUrl)}">${escapeHtml(input.manageUrl)}</a>`,
  ]);
  const guest: EmailMessage = {
    toEmail: input.booking.contact_email,
    toName: input.booking.contact_name,
    subject,
    textBody: text,
    htmlBody: html,
    kind: "booking_confirm",
    relatedType: "booking",
    relatedId: input.booking.id,
  };
  return {
    guest,
    host: {
      subject: `新預約：${input.plan.name}／${input.booking.contact_name}`,
      textBody: lines([
        "有一筆新的預約成立，請安排場地後回後台填地點。",
        `方案：${input.plan.name}`,
        `時間：${when}`,
        `人數：${input.booking.party_size}`,
        `客人：${input.booking.contact_name}／${input.booking.contact_email}／${input.booking.contact_phone}`,
        `金額：NT$${input.booking.amount}`,
      ]),
      htmlBody: wrapHtml("新預約成立", [
        "有一筆新的預約成立，請安排場地後回後台填地點。",
        `方案：${escapeHtml(input.plan.name)}`,
        `時間：${escapeHtml(when)}`,
        `客人：${escapeHtml(input.booking.contact_name)}`,
      ]),
      kind: "booking_confirm_host",
      relatedType: "booking",
      relatedId: input.booking.id,
    },
  };
}

export function venueMail(booking: BookingRow, plan: PlanRow, slot: SlotRow): EmailMessage {
  const when = formatTaipei(slot.starts_at);
  const subject = `地點通知：${plan.name}`;
  const text = lines([
    `${booking.contact_name} 你好，`,
    `「${plan.name}」的地點已經確認。`,
    `時間：${when}`,
    `地點：${booking.venue}`,
    "Postèa 香語所",
  ]);
  return {
    toEmail: booking.contact_email,
    toName: booking.contact_name,
    subject,
    textBody: text,
    htmlBody: wrapHtml(subject, [
      `${escapeHtml(booking.contact_name)} 你好，`,
      `「${escapeHtml(plan.name)}」的地點已經確認。`,
      `時間：${escapeHtml(when)}`,
      `地點：${escapeHtml(booking.venue)}`,
    ]),
    kind: "venue",
    relatedType: "booking",
    relatedId: booking.id,
  };
}

export function rescheduleMail(booking: BookingRow, plan: PlanRow, slot: SlotRow, manageUrl: string): EmailMessage {
  const when = formatTaipei(slot.starts_at);
  const subject = `改期確認：${plan.name}`;
  return {
    toEmail: booking.contact_email,
    toName: booking.contact_name,
    subject,
    textBody: lines([
      `${booking.contact_name} 你好，`,
      `「${plan.name}」已改到 ${when}。`,
      `改期或取消：${manageUrl}`,
      "Postèa 香語所",
    ]),
    htmlBody: wrapHtml(subject, [
      `${escapeHtml(booking.contact_name)} 你好，`,
      `「${escapeHtml(plan.name)}」已改到 ${escapeHtml(when)}。`,
      `改期或取消：<a href="${escapeHtml(manageUrl)}">${escapeHtml(manageUrl)}</a>`,
    ]),
    kind: "reschedule",
    relatedType: "booking",
    relatedId: booking.id,
  };
}

export function cancelMail(booking: BookingRow, plan: PlanRow, refundAmount: number): EmailMessage {
  const subject = `取消確認：${plan.name}`;
  const refundLine = refundAmount > 0 ? `退款金額：NT$${refundAmount}（將由工作室處理）` : "這次取消沒有退款。";
  return {
    toEmail: booking.contact_email,
    toName: booking.contact_name,
    subject,
    textBody: lines([`${booking.contact_name} 你好，`, `「${plan.name}」已取消。`, refundLine, "Postèa 香語所"]),
    htmlBody: wrapHtml(subject, [
      `${escapeHtml(booking.contact_name)} 你好，`,
      `「${escapeHtml(plan.name)}」已取消。`,
      escapeHtml(refundLine),
    ]),
    kind: "cancel",
    relatedType: "booking",
    relatedId: booking.id,
  };
}

export function giftPaidMail(voucher: VoucherRow, plan: PlanRow, voucherUrl: string): {
  guest: EmailMessage;
  host: Omit<EmailMessage, "toEmail" | "toName">;
} {
  const subject = `禮券購買確認：${plan.name}`;
  const text = lines([
    `${voucher.buyer_name} 你好，`,
    `你購買的「${plan.name}」禮券已經完成。`,
    `收禮人：${voucher.recipient_name}`,
    `兌換碼：${voucher.code}`,
    `電子禮券：${voucherUrl}`,
    "把連結或兌換碼轉給對方，就可以選時段來調香。",
    "Postèa 香語所",
  ]);
  return {
    guest: {
      toEmail: voucher.buyer_email,
      toName: voucher.buyer_name,
      subject,
      textBody: text,
      htmlBody: wrapHtml(subject, [
        `${escapeHtml(voucher.buyer_name)} 你好，`,
        `你購買的「${escapeHtml(plan.name)}」禮券已經完成。`,
        `收禮人：${escapeHtml(voucher.recipient_name)}`,
        `兌換碼：${escapeHtml(voucher.code)}`,
        `電子禮券：<a href="${escapeHtml(voucherUrl)}">${escapeHtml(voucherUrl)}</a>`,
      ]),
      kind: "gift_paid",
      relatedType: "voucher",
      relatedId: voucher.id,
    },
    host: {
      subject: `新禮券：${plan.name}／${voucher.buyer_name}`,
      textBody: lines([
        "有一張禮券已付款。",
        `方案：${plan.name}`,
        `人數：${voucher.party_size}`,
        `買家：${voucher.buyer_name}／${voucher.buyer_email}`,
        `收禮人：${voucher.recipient_name}`,
      ]),
      htmlBody: wrapHtml("新禮券已付款", [
        `方案：${escapeHtml(plan.name)}`,
        `買家：${escapeHtml(voucher.buyer_name)}`,
        `收禮人：${escapeHtml(voucher.recipient_name)}`,
      ]),
      kind: "gift_paid_host",
      relatedType: "voucher",
      relatedId: voucher.id,
    },
  };
}

export function giftRedeemMail(booking: BookingRow, plan: PlanRow, slot: SlotRow, manageUrl: string): {
  guest: EmailMessage;
  host: Omit<EmailMessage, "toEmail" | "toName">;
} {
  const when = formatTaipei(slot.starts_at);
  const subject = `禮券兌換確認：${plan.name}`;
  return {
    guest: {
      toEmail: booking.contact_email,
      toName: booking.contact_name,
      subject,
      textBody: lines([
        `${booking.contact_name} 你好，`,
        `禮券已兌換，「${plan.name}」預約成立。`,
        `時間：${when}`,
        `改期或取消：${manageUrl}`,
        "Postèa 香語所",
      ]),
      htmlBody: wrapHtml(subject, [
        `${escapeHtml(booking.contact_name)} 你好，`,
        `禮券已兌換，「${escapeHtml(plan.name)}」預約成立。`,
        `時間：${escapeHtml(when)}`,
      ]),
      kind: "gift_redeem",
      relatedType: "booking",
      relatedId: booking.id,
    },
    host: {
      subject: `禮券已兌換：${plan.name}／${booking.contact_name}`,
      textBody: lines(["有一張禮券已兌換成預約，請安排場地。", `時間：${when}`, `客人：${booking.contact_name}`]),
      htmlBody: wrapHtml("禮券已兌換", [`時間：${escapeHtml(when)}`, `客人：${escapeHtml(booking.contact_name)}`]),
      kind: "gift_redeem_host",
      relatedType: "booking",
      relatedId: booking.id,
    },
  };
}
