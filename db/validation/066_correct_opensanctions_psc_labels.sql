SELECT count(*) AS psc_only_entities_still_listed
FROM entities entity
LEFT JOIN sanctions_entries current_entry ON current_entry.id = substr(entity.id, 4)
WHERE entity.id LIKE 'os-%'
  AND entity.sanction_status = 'listed'
  AND opensanctions_is_psc_only(COALESCE(current_entry.dataset, entity.metadata_json->>'dataset'));
