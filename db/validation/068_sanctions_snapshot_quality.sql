WITH active AS (
  SELECT record_count, source_checks
  FROM sanctions_sync_log
  WHERE source = 'opensanctions' AND status = 'success' AND source_exported_at IS NOT NULL
  ORDER BY synced_at DESC LIMIT 1
)
SELECT count(*) AS invalid_active_sanctions_snapshot
FROM active
WHERE record_count IS DISTINCT FROM (SELECT count(*) FROM sanctions_entries)
   OR NOT coalesce(source_checks ?& ARRAY['us_ofac_sdn','us_ofac_cons','eu_fsf','un_sc_sanctions'], false);
