-- Postèa booking v1. customers / attendances / formulas reserved for a later member system.

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  min_party INTEGER NOT NULL,
  max_party INTEGER NOT NULL,
  duration_minutes INTEGER NOT NULL,
  duration_label TEXT NOT NULL,
  bookable INTEGER NOT NULL DEFAULT 1,
  giftable INTEGER NOT NULL DEFAULT 1,
  price_published INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE plan_prices (
  plan_id TEXT NOT NULL,
  party_size INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  PRIMARY KEY (plan_id, party_size),
  FOREIGN KEY (plan_id) REFERENCES plans(id)
);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE slots (
  id TEXT PRIMARY KEY,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE gift_vouchers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  public_token TEXT NOT NULL UNIQUE,
  plan_id TEXT NOT NULL,
  party_size INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  buyer_customer_id TEXT,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  expires_at TEXT,
  redeemed_booking_id TEXT,
  merchant_trade_no TEXT UNIQUE,
  hold_expires_at TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  redeemed_at TEXT,
  FOREIGN KEY (plan_id) REFERENCES plans(id)
);

CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  public_code TEXT NOT NULL UNIQUE,
  customer_id TEXT,
  plan_id TEXT NOT NULL,
  party_size INTEGER NOT NULL,
  slot_id TEXT,
  status TEXT NOT NULL,
  amount INTEGER NOT NULL,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  venue TEXT NOT NULL DEFAULT '',
  hold_expires_at TEXT,
  reschedule_count INTEGER NOT NULL DEFAULT 0,
  gift_voucher_id TEXT,
  merchant_trade_no TEXT UNIQUE,
  manage_token TEXT NOT NULL,
  manage_token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  confirmed_at TEXT,
  cancelled_at TEXT,
  completed_at TEXT,
  FOREIGN KEY (plan_id) REFERENCES plans(id),
  FOREIGN KEY (slot_id) REFERENCES slots(id),
  FOREIGN KEY (customer_id) REFERENCES customers(id)
);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  booking_id TEXT,
  gift_voucher_id TEXT,
  merchant_trade_no TEXT NOT NULL UNIQUE,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL,
  ecpay_trade_no TEXT,
  raw_payload TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE refunds (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  recorded_at TEXT,
  FOREIGN KEY (booking_id) REFERENCES bookings(id)
);

CREATE TABLE attendances (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  booking_id TEXT,
  attended_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id)
);

CREATE TABLE formulas (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  attendance_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (attendance_id) REFERENCES attendances(id)
);

CREATE TABLE email_outbox (
  id TEXT PRIMARY KEY,
  to_email TEXT NOT NULL,
  to_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  text_body TEXT NOT NULL,
  html_body TEXT NOT NULL,
  kind TEXT NOT NULL,
  related_type TEXT,
  related_id TEXT,
  status TEXT NOT NULL,
  provider TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sent_at TEXT
);

CREATE INDEX idx_slots_starts ON slots(starts_at);
CREATE INDEX idx_bookings_status ON bookings(status);
CREATE INDEX idx_bookings_slot ON bookings(slot_id);
CREATE INDEX idx_bookings_email ON bookings(contact_email);
CREATE INDEX idx_vouchers_status ON gift_vouchers(status);
CREATE INDEX idx_outbox_created ON email_outbox(created_at);
