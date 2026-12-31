const encoder = new TextEncoder();

export type EcpayParams = Record<string, string>;

/** ECPay .NET-style urlencode used by CheckMacValue. */
export function ecpayUrlEncode(source: string): string {
  return encodeURIComponent(source)
    .replace(/%20/g, "+")
    .replace(/~/g, "%7e")
    .replace(/'/g, "%27")
    .toLowerCase()
    .replace(/%2d/g, "-")
    .replace(/%5f/g, "_")
    .replace(/%2e/g, ".")
    .replace(/%21/g, "!")
    .replace(/%2a/g, "*")
    .replace(/%28/g, "(")
    .replace(/%29/g, ")");
}

export function buildCheckMacPayload(params: EcpayParams, hashKey: string, hashIv: string): string {
  const entries = Object.entries(params)
    .filter(([key]) => key !== "CheckMacValue")
    .sort(([a], [b]) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0));
  const joined = entries.map(([key, value]) => `${key}=${value}`).join("&");
  return `HashKey=${hashKey}&${joined}&HashIV=${hashIv}`;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function generateCheckMacValue(
  params: EcpayParams,
  hashKey: string,
  hashIv: string,
): Promise<string> {
  const raw = buildCheckMacPayload(params, hashKey, hashIv);
  const encoded = ecpayUrlEncode(raw);
  return (await sha256Hex(encoded)).toUpperCase();
}

export async function verifyCheckMacValue(
  params: EcpayParams,
  hashKey: string,
  hashIv: string,
): Promise<boolean> {
  const expected = await generateCheckMacValue(params, hashKey, hashIv);
  const actual = (params.CheckMacValue ?? "").toUpperCase();
  if (expected.length !== actual.length) return false;
  const a = encoder.encode(expected);
  const b = encoder.encode(actual);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function ecpayCheckoutUrl(envName: string): string {
  return envName === "production"
    ? "https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5"
    : "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5";
}

export function taipeiTradeDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}/${get("month")}/${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

export function sanitizeEcpayText(value: string, max: number): string {
  return value.replace(/[^\u4e00-\u9fffA-Za-z0-9 _\-]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
