interface Env {
  DB: D1Database;
  APP_ENV: string;
  EMAIL_MODE: string;
  EMAIL_PROVIDER: string;
  ECPAY_ENV: string;
  ECPAY_MERCHANT_ID: string;
  ECPAY_HASH_KEY: string;
  ECPAY_HASH_IV: string;
  PUBLIC_SITE_URL: string;
  WORKER_PUBLIC_URL: string;
  CORS_ORIGINS: string;
  MAIL_FROM: string;
  MAIL_FROM_ADDRESS: string;
  ADMIN_AUTH_MODE: string;
  ADMIN_TOKEN: string;
  CF_ACCESS_TEAM_DOMAIN: string;
  CF_ACCESS_AUD: string;
  RESEND_API_KEY?: string;
}
