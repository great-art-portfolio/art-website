-- Older rows keep their original URL. A reused title cannot safely identify
-- which painting those buyers saw. Only new inquiries carry a stable key.
ALTER TABLE inquiries ADD COLUMN work_key TEXT;
ALTER TABLE inquiries ADD COLUMN submission_id TEXT;
CREATE INDEX inquiries_work ON inquiries(work_key, buyer_email, at);
