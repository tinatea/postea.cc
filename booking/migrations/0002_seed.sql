INSERT INTO settings (key, value) VALUES
  ('buffer_minutes', '60'),
  ('hold_minutes', '15'),
  ('cancel_full_refund_days', '7'),
  ('reschedule_limit', '1'),
  ('refund_ratio_before', '1'),
  ('refund_ratio_within', '0'),
  ('notify_email', 'tina@postea.cc'),
  ('default_duration_minutes', '120');

INSERT INTO plans (id, code, name, summary, min_party, max_party, duration_minutes, duration_label, bookable, giftable, price_published, sort_order) VALUES
  ('plan_solo', 'solo', '為自己調一支香', '一個人來，慢慢聞香料、調出自己的味道。', 1, 1, 120, '約 1.5–2 小時', 1, 1, 1, 1),
  ('plan_together', 'together', '兩個人一起調', '兩到四位同行，各自調出自己的那一瓶。', 2, 4, 120, '約 1.5–2 小時', 1, 1, 1, 2),
  ('plan_refill', 'refill', '補香', '帶配方卡回來，再調一瓶。', 1, 1, 90, '時長由工作室設定', 0, 0, 0, 3);

INSERT INTO plan_prices (plan_id, party_size, unit_price) VALUES
  ('plan_solo', 1, 2000),
  ('plan_together', 2, 1800),
  ('plan_together', 3, 1600),
  ('plan_together', 4, 1600);
