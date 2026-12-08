ALTER TABLE sanctions_sync_log ADD COLUMN source_exported_at TIMESTAMPTZ;
ALTER TABLE sanctions_sync_log ADD COLUMN source_checks JSONB;
