import { createHash } from 'node:crypto';

const API = process.env.BOOKING_API_URL || 'http://127.0.0.1:8787';
const HASH_KEY = process.env.ECPAY_HASH_KEY || 'pwFHCqoQZGmho4w6';
const HASH_IV = process.env.ECPAY_HASH_IV || 'EkRm7iFT261dpevs';
const ADMIN = process.env.ADMIN_TOKEN || 'dev-admin-token';

function ecpayUrlEncode(source) {
  return encodeURIComponent(source)
    .replace(/%20/g, '+')
    .replace(/~/g, '%7e')
    .replace(/'/g, '%27')
    .toLowerCase()
    .replace(/%2d/g, '-')
    .replace(/%5f/g, '_')
    .replace(/%2e/g, '.')
    .replace(/%21/g, '!')
    .replace(/%2a/g, '*')
    .replace(/%28/g, '(')
    .replace(/%29/g, ')');
}

function checkMac(params) {
  const entries = Object.entries(params)
    .filter(([key]) => key !== 'CheckMacValue')
    .sort(([a], [b]) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0));
  const joined = entries.map(([key, value]) => `${key}=${value}`).join('&');
  const raw = `HashKey=${HASH_KEY}&${joined}&HashIV=${HASH_IV}`;
  return createHash('sha256').update(ecpayUrlEncode(raw)).digest('hex').toUpperCase();
}

async function json(path, options) {
  const response = await fetch(`${API}${path}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(`${path} ${response.status} ${JSON.stringify(data)}`);
  return data;
}

const plans = await json('/api/plans');
if (!plans.plans?.length) throw new Error('沒有方案');

const slots = await json('/api/slots?plan=solo');
if (!slots.slots?.length) throw new Error('沒有可預約時段，請先 seed');

const created = await json('/api/bookings', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    planCode: 'solo',
    partySize: 1,
    slotId: slots.slots[0].id,
    contactName: '測試客人',
    contactEmail: 'guest@example.com',
    contactPhone: '0912000000',
  }),
});

const notify = {
  MerchantID: '3002607',
  MerchantTradeNo: created.merchantTradeNo,
  RtnCode: '1',
  RtnMsg: '交易成功',
  TradeNo: '2412310000000001',
  TradeAmt: String(created.amount),
  PaymentDate: '2026/12/31 12:30:00',
  PaymentType: 'Credit_CreditCard',
  PaymentTypeChargeFee: '0',
  TradeDate: '2026/12/31 12:29:00',
  SimulatePaid: '0',
  CustomField1: '',
  CustomField2: '',
  CustomField3: '',
  CustomField4: '',
};
notify.CheckMacValue = checkMac(notify);

const paid = await fetch(`${API}/ecpay/return`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(notify),
});
const paidText = await paid.text();
if (paidText !== '1|OK') throw new Error(`ReturnURL 應回 1|OK，實際是 ${paidText}`);

const again = await fetch(`${API}/ecpay/return`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(notify),
});
if ((await again.text()) !== '1|OK') throw new Error('重送通知應保持冪等');

const status = await json(`/api/bookings/status?tradeNo=${encodeURIComponent(created.merchantTradeNo)}`);
if (status.bookingStatus !== 'confirmed') throw new Error(`預約未成立：${JSON.stringify(status)}`);

const gift = await json('/api/gifts', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    planCode: 'solo',
    partySize: 1,
    buyerName: '送禮的人',
    buyerEmail: 'buyer@example.com',
    recipientName: '收禮的人',
    message: '把一段安靜的時間送給你。',
  }),
});
const giftNotify = { ...notify, MerchantTradeNo: gift.merchantTradeNo, TradeAmt: String(gift.amount), TradeNo: '2412310000000002' };
giftNotify.CheckMacValue = checkMac(giftNotify);
const giftPaid = await fetch(`${API}/ecpay/return`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(giftNotify),
});
if ((await giftPaid.text()) !== '1|OK') throw new Error('禮券付款通知失敗');
const giftStatus = await json(`/api/bookings/status?tradeNo=${encodeURIComponent(gift.merchantTradeNo)}`);
if (giftStatus.voucherStatus !== 'unused' || !giftStatus.publicToken) {
  throw new Error(`禮券未完成：${JSON.stringify(giftStatus)}`);
}

const outbox = await json('/api/admin/outbox', { headers: { 'X-Admin-Token': ADMIN } });
if (!outbox.messages?.length) throw new Error('outbox 沒有信件');

console.log(
  JSON.stringify(
    {
      ok: true,
      bookingTradeNo: created.merchantTradeNo,
      giftTradeNo: gift.merchantTradeNo,
      voucherToken: giftStatus.publicToken,
      voucherCode: giftStatus.code,
      outbox: outbox.messages.length,
      status,
    },
    null,
    2,
  ),
);
