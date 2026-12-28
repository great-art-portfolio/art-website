-- Reserve a manual mailing before asking the provider to send it. A null
-- total means the outcome is still unknown. Never store the draft or list.
CREATE TABLE IF NOT EXISTS newsletter_sends (
  id TEXT PRIMARY KEY,
  total INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
