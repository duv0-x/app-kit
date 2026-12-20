-- kit-push: Web Push subscriptions of the app's users and the log that makes each push go out
-- once. Reference migration: the app template copies it as its migrations/0001.

CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,
  user_email TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT,
  last_error TEXT
);

-- kind and ref come from the app's jobs (e.g. kind = due, ref = <item_id>@<date>). A row is the
-- claim of one push: INSERT … ON CONFLICT DO NOTHING RETURNING lets one cron run send it.
CREATE TABLE push_log (
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (kind, ref)
);

-- The cron prunes old rows by sent_at.
CREATE INDEX push_log_sent_at ON push_log (sent_at);
