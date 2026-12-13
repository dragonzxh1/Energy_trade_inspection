-- Active rows at query time. Save the returned sync bounds with each edition.
WITH warnings AS (
  SELECT nullif(regexp_replace(lower(btrim(suspicious_domain)), '^www[.]', ''), '') AS host, synced_at
  FROM fraud_alerts WHERE source='storagespoofing' AND list_type='blacklist'
), directory AS (
  SELECT nullif(regexp_replace(regexp_replace(lower(btrim(official_url)), '^https?://(www[.])?', ''), '[/#?].*$', ''), '') AS host
  FROM fraud_alerts WHERE source='storagespoofing' AND list_type='whitelist'
)
SELECT count(*) AS entries, count(host) AS with_domain, count(DISTINCT host) AS hosts,
  count(DISTINCT host) FILTER (WHERE host IN (SELECT host FROM directory)) AS overlap,
  (SELECT count(*) FROM directory) AS directory_rows,
  (SELECT count(DISTINCT host) FROM directory) AS directory_hosts,
  min(synced_at) AS earliest_sync, max(synced_at) AS latest_sync
FROM warnings;
