-- A queued message can retry for 30 days. Keep only an opaque receipt
-- beyond the delivery backup's first day, with no contact or message fields.
CREATE TABLE inquiry_receipts (
  fingerprint TEXT PRIMARY KEY NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX inquiry_receipts_at ON inquiry_receipts(at);
