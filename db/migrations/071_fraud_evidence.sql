ALTER TABLE fraud_alerts
  ADD COLUMN official_url text,
  ADD COLUMN suspicious_domain text,
  ADD COLUMN first_observed_at timestamptz;

UPDATE fraud_alerts SET first_observed_at = synced_at,
  official_url = CASE WHEN list_type = 'whitelist' THEN scam_url END,
  scam_url = CASE WHEN list_type = 'blacklist' THEN scam_url END;

ALTER TABLE fraud_alerts ALTER COLUMN first_observed_at SET DEFAULT now();
CREATE INDEX fraud_domain_idx ON fraud_alerts(suspicious_domain) WHERE suspicious_domain IS NOT NULL;

CREATE TABLE fraud_alert_withdrawals (
  source text NOT NULL,
  previous_record jsonb NOT NULL,
  removed_at timestamptz NOT NULL DEFAULT now()
);
