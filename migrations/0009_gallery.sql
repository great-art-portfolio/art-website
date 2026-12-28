-- First tracked migration. Builds an empty D1 or adopts the schema already
-- in production after 0008. Earlier scripts (in git history) dropped the
-- original inquiries table and must never run against the new one.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL DEFAULT '',
  auth TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS email_collectors (
  email TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  token TEXT,
  confirmed_at TEXT,
  token_created_at TEXT
);

CREATE TABLE IF NOT EXISTS push_message (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  body TEXT NOT NULL DEFAULT '',
  pushed_at TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT ''
);

-- One row per event. `event` is a stable dotted key (inquiry.email_failed,
-- http.5xx, client.error) to filter on; `detail` is JSON context (status,
-- provider answer, stack, slug), never secrets.
CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  level TEXT NOT NULL,
  source TEXT NOT NULL,
  event TEXT NOT NULL,
  message TEXT NOT NULL,
  route TEXT NOT NULL DEFAULT '',
  ray TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS logs_at ON logs (at);
CREATE INDEX IF NOT EXISTS logs_event ON logs (event);

-- Every inquiry as it arrived, with whether it reached her. A row stuck at
-- 'failed' is one she hasn't seen: an agent resends it.
CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  slug TEXT NOT NULL,
  painting_title TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  message TEXT NOT NULL,
  locale TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  error TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS inquiries_at ON inquiries (at);

-- Fail adoption of a partially upgraded database instead of silently
-- registering a baseline whose columns are missing. No rows are read.
SELECT endpoint, p256dh, auth, created_at FROM push_subscriptions LIMIT 0;
SELECT email, created_at, token, confirmed_at, token_created_at FROM email_collectors LIMIT 0;
SELECT id, body, pushed_at, title FROM push_message LIMIT 0;
SELECT id, at, level, source, event, message, route, ray, detail FROM logs LIMIT 0;
SELECT id, at, slug, painting_title, buyer_name, buyer_email, message, locale, status, error FROM inquiries LIMIT 0;
