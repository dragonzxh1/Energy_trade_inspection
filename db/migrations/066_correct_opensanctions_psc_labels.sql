-- Correct entities already imported by migration 015. The original snapshot
-- metadata also covers rows no longer present in the current OpenSanctions feed.
WITH psc_entities AS (
  SELECT entity.id, COALESCE(current_entry.dataset, entity.metadata_json->>'dataset') AS dataset
  FROM entities entity
  LEFT JOIN sanctions_entries current_entry ON current_entry.id = substr(entity.id, 4)
  WHERE entity.id LIKE 'os-%'
    AND entity.sanction_status = 'listed'
    AND opensanctions_is_psc_only(COALESCE(current_entry.dataset, entity.metadata_json->>'dataset'))
)
UPDATE entities entity
SET sanction_status = 'unknown',
    risk_level = CASE WHEN entity.authenticity_score < 35 THEN 'critical'
                      WHEN entity.authenticity_score < 60 THEN 'high'
                      ELSE 'medium' END,
    score_breakdown_json = entity.score_breakdown_json - 'sanctions',
    metadata_json = entity.metadata_json || jsonb_build_object('portStateControlSource', psc_entities.dataset),
    updated_at = NOW()
FROM psc_entities
WHERE entity.id = psc_entities.id;
