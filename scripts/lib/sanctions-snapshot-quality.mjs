const REQUIRED_SOURCES = {
  us_ofac_sdn: 'US OFAC Specially Designated Nationals (SDN) List',
  us_ofac_cons: 'US OFAC Consolidated (non-SDN) List',
  eu_fsf: 'EU Financial Sanctions Files (FSF)',
  un_sc_sanctions: 'UN Security Council Consolidated Sanctions',
}

const MAX_AGE_MS = 36 * 60 * 60 * 1000

function parseExportTime(value) {
  if (typeof value !== 'string') return NaN
  return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`)
}

export function readSnapshotMetadata(index, sourceIndexes, previous, now = Date.now()) {
  const exportedAt = parseExportTime(index.last_export)
  const issues = []
  const sources = {}
  if (index.name !== 'default' || !/^[0-9]{14}-[a-z0-9]+$/.test(index.version ?? '')) issues.push('Invalid aggregate version')
  if (!Number.isFinite(exportedAt) || exportedAt > now + 300_000 || now - exportedAt > MAX_AGE_MS) issues.push('Aggregate export missing, future-dated or stale')
  if (previous?.version && index.version < previous.version) issues.push('Aggregate version moved backwards')
  if (previous?.source_exported_at && exportedAt < +previous.source_exported_at) issues.push('Aggregate export older than active snapshot')
  if (!Number.isSafeInteger(index.target_count) || index.target_count < 1) issues.push('Invalid aggregate target count')
  for (const [key, title] of Object.entries(REQUIRED_SOURCES)) {
    const entry = sourceIndexes[key]
    const sourceAt = parseExportTime(entry?.last_export)
    if (!index.datasets?.includes(key) || entry?.name !== key || entry?.title !== title ||
        !/^[0-9]{14}-[a-z0-9]+$/.test(entry?.version ?? '') || !Number.isSafeInteger(entry?.target_count) || entry.target_count < 1) {
      issues.push(`${key}: missing or invalid source metadata`)
      continue
    }
    if (!Number.isFinite(sourceAt) || sourceAt > now + 300_000 || now - sourceAt > MAX_AGE_MS || entry.issue_levels?.error > 0) {
      issues.push(`${key}: source export is stale, future-dated or failed`)
      continue
    }
    if (previous?.source_checks?.[key]?.version > entry.version) issues.push(`${key}: source version moved backwards`)
    sources[key] = { title, version: entry.version, exportedAt: new Date(Math.min(sourceAt, exportedAt || sourceAt)).toISOString(), targetCount: entry.target_count }
  }
  if (issues.length) throw new Error(issues.join('; '))
  return { version: index.version, exportedAt: new Date(exportedAt).toISOString(), targetCount: index.target_count, sources }
}

export async function validateSnapshotRows(client, stagingTable, snapshot, previous, controlImos) {
  const { rows: [counts] } = await client.query(`
    SELECT count(*)::int AS total, count(DISTINCT id)::int AS unique_ids,
           count(*) FILTER (WHERE nullif(trim(id), '') IS NULL OR nullif(trim(name), '') IS NULL)::int AS invalid
    FROM ${stagingTable}`)
  const issues = []
  if (counts.invalid || counts.unique_ids !== counts.total || counts.total === 0) issues.push('Candidate contains missing or duplicate identity records')
  if (Math.abs(counts.total - snapshot.targetCount) > Math.max(2, snapshot.targetCount * 0.01)) issues.push('Candidate count differs from manifest')

  const labels = Object.values(snapshot.sources).map(source => source.title)
  const { rows: [actual] } = await client.query(`
    WITH candidate AS (
      SELECT id, dataset FROM ${stagingTable}
    ), per_source AS (
      SELECT source, count(*)::int AS total FROM candidate
      CROSS JOIN LATERAL (SELECT DISTINCT trim(name) AS source FROM unnest(string_to_array(dataset, ';')) AS source_names(name)) names
      WHERE source = ANY($1) GROUP BY source
    ), removed AS (
      SELECT live.id, live.dataset FROM sanctions_entries live LEFT JOIN candidate USING (id)
      WHERE candidate.id IS NULL
    ), lost_sources AS (
      SELECT label, count(*)::int AS total FROM sanctions_entries live LEFT JOIN candidate USING (id)
      CROSS JOIN unnest($1::TEXT[]) AS labels(label)
      WHERE label = ANY(regexp_split_to_array(live.dataset, '\\s*;\\s*'))
        AND NOT coalesce(label = ANY(regexp_split_to_array(candidate.dataset, '\\s*;\\s*')), false)
      GROUP BY label
    )
    SELECT (SELECT jsonb_object_agg(source, total) FROM per_source) AS by_source,
           (SELECT jsonb_object_agg(label, total) FROM lost_sources) AS removals,
           (SELECT count(*)::int FROM removed) AS removed`, [labels])
  for (const [key, source] of Object.entries(snapshot.sources)) {
    const count = actual.by_source?.[source.title] ?? 0
    const previousCount = previous?.source_checks?.[key]?.count
    const removed = actual.removals?.[source.title] ?? 0
    if (count < Math.max(1, source.targetCount * 0.80)) issues.push(`${key}: required source coverage too low (${count}/${source.targetCount})`)
    if (previousCount && Math.abs(count - previousCount) > Math.max(5, previousCount * 0.10)) issues.push(`${key}: abnormal count change (${previousCount} to ${count})`)
    if (previousCount && removed > Math.max(2, previousCount * 0.05)) issues.push(`${key}: abnormal removals (${removed}/${previousCount})`)
    source.count = count
    source.removed = removed
  }
  if (previous?.record_count && actual.removed > Math.max(2, previous.record_count * 0.05)) issues.push(`Abnormal total removals (${actual.removed}/${previous.record_count})`)

  const { rows: [controls] } = await client.query(`
    SELECT array_agg(DISTINCT code) AS found FROM ${stagingTable}
    CROSS JOIN LATERAL unnest(opensanctions_imo_tokens(identifiers)) AS tags(code)
    WHERE schema = 'Vessel' AND nullif(trim(sanctions), '') IS NOT NULL AND code = ANY($1)
      AND $2 = ANY(regexp_split_to_array(dataset, '\\s*;\\s*'))`, [controlImos, REQUIRED_SOURCES.us_ofac_sdn])
  for (const imo of controlImos) {
    if (!controls.found?.includes(imo)) issues.push(`us_ofac_sdn: control ${imo} missing`)
  }
  if (issues.length) throw new Error(issues.join('; '))
  return counts.total
}

export const requiredSanctionsSourceKeys = Object.keys(REQUIRED_SOURCES)
