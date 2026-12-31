import { describe, expect, it } from "vitest";
import { generateCheckMacValue, verifyCheckMacValue } from "../src/ecpay";

const HASH_KEY = "pwFHCqoQZGmho4w6";
const HASH_IV = "EkRm7iFT261dpevs";

describe("ECPay CheckMacValue", () => {
  it("matches the official AioCheckOut example", async () => {
    const params = {
      TradeDesc: "促銷方案",
      PaymentType: "aio",
      MerchantTradeDate: "2023/03/12 15:30:23",
      MerchantTradeNo: "ecpay20230312153023",
      MerchantID: "3002607",
      ReturnURL: "https://www.ecpay.com.tw/receive.php",
      ItemName: "Apple iphone 15",
      TotalAmount: "30000",
      ChoosePayment: "ALL",
      EncryptType: "1",
    };
    const mac = await generateCheckMacValue(params, HASH_KEY, HASH_IV);
    expect(mac).toBe("6C51C9E6888DE861FD62FB1DD17029FC742634498FD813DC43D4243B5685B840");
  });

  it("verifies a valid payload and rejects a tampered one", async () => {
    const params = {
      MerchantID: "3002607",
      MerchantTradeNo: "PTEST0001",
      MerchantTradeDate: "2026/12/31 12:00:00",
      PaymentType: "aio",
      TotalAmount: "2000",
      TradeDesc: "Postea booking",
      ItemName: "solo",
      ReturnURL: "https://example.com/ecpay/return",
      ChoosePayment: "Credit",
      EncryptType: "1",
    };
    const CheckMacValue = await generateCheckMacValue(params, HASH_KEY, HASH_IV);
    expect(await verifyCheckMacValue({ ...params, CheckMacValue }, HASH_KEY, HASH_IV)).toBe(true);
    expect(await verifyCheckMacValue({ ...params, TotalAmount: "1", CheckMacValue }, HASH_KEY, HASH_IV)).toBe(false);
  });
});
