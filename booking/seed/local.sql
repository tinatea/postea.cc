-- Demo slots for local preview. Times are Asia/Taipei stored as ISO-8601 with offset.
-- Fake host inbox for local outbox only. Not a real mailbox.
INSERT INTO settings (key, value) VALUES ('notify_email', 'notify@example.com')
  ON CONFLICT(key) DO UPDATE SET value = excluded.value;

INSERT OR IGNORE INTO slots (id, starts_at, ends_at, status, note, created_at) VALUES
  ('slot_demo_1', '2027-01-10T14:00:00+08:00', '2027-01-10T16:00:00+08:00', 'open', '', '2026-12-31T00:00:00+08:00'),
  ('slot_demo_2', '2027-01-10T17:00:00+08:00', '2027-01-10T19:00:00+08:00', 'open', '', '2026-12-31T00:00:00+08:00'),
  ('slot_demo_3', '2027-01-11T10:00:00+08:00', '2027-01-11T12:00:00+08:00', 'open', '', '2026-12-31T00:00:00+08:00'),
  ('slot_demo_4', '2027-01-11T14:00:00+08:00', '2027-01-11T16:00:00+08:00', 'open', '', '2026-12-31T00:00:00+08:00'),
  ('slot_demo_5', '2027-01-17T14:00:00+08:00', '2027-01-17T16:00:00+08:00', 'open', '', '2026-12-31T00:00:00+08:00'),
  ('slot_demo_6', '2027-01-18T14:00:00+08:00', '2027-01-18T16:00:00+08:00', 'open', '', '2026-12-31T00:00:00+08:00'),
  ('slot_demo_7', '2027-01-24T11:00:00+08:00', '2027-01-24T13:00:00+08:00', 'open', '', '2026-12-31T00:00:00+08:00'),
  ('slot_demo_8', '2027-01-25T15:00:00+08:00', '2027-01-25T17:00:00+08:00', 'open', '', '2026-12-31T00:00:00+08:00');
