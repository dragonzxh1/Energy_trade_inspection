-- A PSC record can also carry an independent sanctions designation. Require
-- an identified sanctions source before using a mixed PSC record as a hit.
CREATE OR REPLACE FUNCTION opensanctions_is_psc_only(dataset_names TEXT)
RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE PARALLEL SAFE
AS $$
  SELECT COALESCE(bool_or(btrim(source_name) ~* ' mou (detention list|port state control inspections)$'), false)
     AND NOT COALESCE(bool_or(btrim(source_name) ILIKE ANY (ARRAY[
       'US OFAC Specially Designated Nationals%', 'US OFAC Consolidated%',
       'EU Council Official Journal Sanctioned Entities', 'EU Financial Sanctions Files%', 'EU FSF',
       'UN Security Council Consolidated Sanctions', 'UN Security Council 1718 Designated Vessels List',
       'UK FCDO Sanctions List', 'UK HMT/OFSI%', 'SECO Sanctions/Embargoes',
       'Australian Sanctions Consolidated List', 'Canadian Consolidated Autonomous Sanctions List%',
       'Ukraine NSDC State Register of Sanctions', 'US Trade Consolidated Screening List%'
     ])), false)
  FROM unnest(string_to_array(dataset_names, ';')) AS sources(source_name)
  WHERE btrim(source_name) <> '';
$$;
