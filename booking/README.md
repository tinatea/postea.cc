# Postèa 預約與禮券 Worker

Cloudflare Workers + D1。前台仍是 repo 根目錄的 Astro 靜態站，這個目錄不會進入 GitHub Pages 建置。

## 本機

```bash
cd booking
cp .dev.vars.example .dev.vars
npm install
npx wrangler d1 migrations apply postea-booking --local
npx wrangler d1 execute postea-booking --local --file=./seed/local.sql
npx wrangler dev --local --ip 127.0.0.1 --port 8787
```

根目錄另開：

```bash
cp .env.example .env
npm install
npm run dev
```

`.dev.vars` 使用綠界官方測試特店（MerchantID `3002607`）。HashKey / HashIV 只放 secrets，不要寫進前端。

本機後台：打開 `http://127.0.0.1:4321/admin/`，通行碼與 `ADMIN_TOKEN` 相同（範例為 `dev-admin-token`）。

開發模式 `EMAIL_MODE=outbox`，信件只寫入 D1，可在後台「信件」預覽。

工作室通知信箱在後台設定的 `notify_email`。預設是空的；沒填時只寄客人信，後台會顯示警告。本機 seed 使用 `notify@example.com`。

## 測試

```bash
cd booking
npm test
npm run typecheck
```

模擬綠界付款通知：用同一組 HashKey / HashIV 產生 CheckMacValue，POST `application/x-www-form-urlencoded` 到 `/ecpay/return`。`SimulatePaid=1` 不會把訂單改成已付款。

## 之後部署（這一輪不要做）

1. `npx wrangler d1 create postea-booking`，把回傳的 `database_id` 寫進 `wrangler.toml`。
2. `npx wrangler d1 migrations apply postea-booking --remote`
3. 設定 secrets：`ECPAY_HASH_KEY`、`ECPAY_HASH_IV`、`ADMIN_TOKEN`。正式金流再換公司帳號，並把 `ECPAY_ENV=production`、`ECPAY_MERCHANT_ID` 換成正式特店。
4. 視需要設定 `CF_ACCESS_TEAM_DOMAIN`、`CF_ACCESS_AUD`，`ADMIN_AUTH_MODE=both` 或 `access`。
5. `npx wrangler deploy`
6. 把 Astro 的 `PUBLIC_BOOKING_API_URL` 設成 Worker 網址後再重建 GitHub Pages。
7. 綠界後台 ReturnURL 必須是公開的 HTTPS，且能回 `1|OK`。

正式寄信前把 `EMAIL_MODE=live`、`EMAIL_PROVIDER=resend`，並設定 `RESEND_API_KEY`。在那之前維持 outbox。
