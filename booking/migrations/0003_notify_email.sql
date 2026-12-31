-- Clear the unconfirmed default host inbox. Admin can set a real address later.
UPDATE settings SET value = '' WHERE key = 'notify_email' AND value = 'tina@postea.cc';
