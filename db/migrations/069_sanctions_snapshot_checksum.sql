-- Older successes acquire a verified digest on their next full import.
ALTER TABLE sanctions_sync_log ADD COLUMN export_checksum TEXT;
