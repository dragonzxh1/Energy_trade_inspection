ALTER TABLE watched_trades ADD COLUMN last_screening_attempt JSONB;
ALTER TABLE watched_trades ADD COLUMN last_complete_screening JSONB;

CREATE FUNCTION opensanctions_imo_tokens(identifiers TEXT) RETURNS TEXT[]
LANGUAGE SQL IMMUTABLE PARALLEL SAFE AS $$
  SELECT regexp_split_to_array(regexp_replace(upper(coalesce(identifiers, '')), '[[:space:]]+', '', 'g'), ';');
$$;

CREATE INDEX idx_os_vessel_identifiers ON sanctions_entries USING gin (opensanctions_imo_tokens(identifiers))
WHERE schema = 'Vessel';
