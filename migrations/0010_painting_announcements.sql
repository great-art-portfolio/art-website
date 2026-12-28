-- One automatic mailing per opted-in publication. A lost provider response
-- must never turn a workflow retry into a second mailing.
CREATE TABLE IF NOT EXISTS painting_announcements (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sending',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
