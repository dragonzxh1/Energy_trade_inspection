import { MAX_SOURCE_AGE_MS, REQUIRED_SOURCES, SCREENING_SUBJECT_SCHEMAS, SOURCE_CONTROL_IDS, SOURCE_LIMITS } from './sanctions-source-policy.mjs'

function parseExportTime(value) {
  if (typeof value !== 'string') return NaN
  return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`)
}

export function readSnapshotMetadata(index, sourceIndexes, previous, now = Date.now()) {
  const declaredExport = parseExportTime(index.last_export)
  const repeat = Boolean(previous?.source_exported_at && previous.version === index.version)
  const exportedAt = repeat ? Math.min(declaredExport, +previous.source_exported_at) : declaredExport
  const issues = []
  const sources = {}
  if (index.name !== 'default' || !/^[0-9]{14}-[a-z0-9]+$/.test(index.version ?? '')) issues.push('Invalid aggregate version')
  if ((index.result != null && index.result !== 'success') || index.issue_levels?.error > 0) issues.push('Aggregate export reported failure')
  if (!Number.isFinite(exportedAt) || declaredExport > now + 300_000 || now - exportedAt > MAX_SOURCE_AGE_MS) issues.push('Aggregate export missing, future-dated or stale')
  if (/^[0-9]{14}-[a-z0-9]+$/.test(previous?.version ?? '') && index.version < previous.version) issues.push('Aggregate version moved backwards')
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
    const prior = previous?.source_checks?.[key]
    const priorObservation = prior?.observedVersion ?? prior?.version
    const priorTime = parseExportTime(prior?.exportedAt)
    const effectiveAt = Math.min(sourceAt, exportedAt,
      (repeat || priorObservation === entry.version) && Number.isFinite(priorTime) ? priorTime : Infinity)
    if (!Number.isFinite(effectiveAt) || sourceAt > now + 300_000 || now - effectiveAt > MAX_SOURCE_AGE_MS ||
        entry.issue_levels?.error > 0 || (entry.result != null && entry.result !== 'success')) {
      issues.push(`${key}: source export is stale, future-dated or failed`)
      continue
    }
    if (priorObservation && entry.version < priorObservation) issues.push(`${key}: source version moved backwards`)
    sources[key] = {
      title, version: null, observedVersion: entry.version, observedExportedAt: new Date(sourceAt).toISOString(),
      exportedAt: new Date(effectiveAt).toISOString(), targetCount: entry.target_count,
    }
  }
  if (issues.length) throw new Error(issues.join('; '))
  return { version: index.version, exportedAt: new Date(exportedAt).toISOString(), targetCount: index.target_count, sources }
}

// Both callers supply internal PostgreSQL table names. Bind source titles as $1 and supported schemas as $2.
export function sourceMembersSql(table) {
  return `
    SELECT id, labels.source, schema = ANY($2::text[]) AND name ~ '[^[:space:]]'
      AND sanctions ~ '[^[:space:]]' AS screenable
    FROM ${table} CROSS JOIN LATERAL (
      SELECT DISTINCT trim(part) AS source FROM unnest(string_to_array(dataset, ';')) AS parts(part)
    ) labels WHERE labels.source = ANY($1::text[])`
}

export async function validateSnapshotRows(client, stagingTable, snapshot, previous, controlImos) {
  const { rows: [counts] } = await client.query(`
    SELECT count(*)::int AS total, count(DISTINCT id)::int AS unique_ids,
           count(*) FILTER (WHERE (id ~ '[^[:space:]]') IS NOT TRUE OR (name ~ '[^[:space:]]') IS NOT TRUE)::int AS invalid
    FROM ${stagingTable}`)
  const issues = []
  if (counts.invalid || counts.unique_ids !== counts.total || counts.total === 0) issues.push('Candidate contains missing or duplicate identity records')
  if (Math.abs(counts.total - snapshot.targetCount) > Math.max(2, snapshot.targetCount * 0.01)) issues.push('Candidate count differs from manifest')

  const labels = Object.values(snapshot.sources).map(source => source.title)
  const schemas = Object.values(SCREENING_SUBJECT_SCHEMAS).flat()
  const { rows: members } = await client.query(`
    WITH candidate AS (${sourceMembersSql(stagingTable)}), live AS (${sourceMembersSql('sanctions_entries')})
    SELECT source, count(candidate.id)::int AS count, count(live.id)::int AS live_count,
           count(live.id) FILTER (WHERE candidate.id IS NULL)::int AS removed,
           count(*) FILTER (WHERE candidate.screenable)::int AS screenable_count,
           count(*) FILTER (WHERE live.screenable)::int AS live_screenable_count,
           count(*) FILTER (WHERE live.screenable AND candidate.screenable IS NOT TRUE)::int AS screenable_removed
    FROM candidate FULL JOIN live USING (id, source) GROUP BY source`, [labels, schemas])
  const { rows: [actual] } = await client.query(`
    SELECT count(*)::int AS live_count, count(*) FILTER (WHERE candidate.id IS NULL)::int AS removed
    FROM sanctions_entries live LEFT JOIN ${stagingTable} candidate USING (id)`)
  for (const [key, source] of Object.entries(snapshot.sources)) {
    const membership = members.find(row => row.source === source.title)
    const count = membership?.count ?? 0
    const prior = previous?.source_checks?.[key]
    const previousCount = prior?.count ?? membership?.live_count ?? 0
    const removed = membership?.removed ?? 0
    const screenable = membership?.screenable_count ?? 0
    const previousScreenable = prior?.screenableCount ?? membership?.live_screenable_count ?? 0
    const lost = membership?.screenable_removed ?? 0
    const limits = SOURCE_LIMITS[key]
    if (count < Math.max(1, source.targetCount * 0.80)) issues.push(`${key}: required source coverage too low (${count}/${source.targetCount})`)
    if (previousCount && Math.abs(count - previousCount) > Math.max(5, previousCount * limits.countChange)) issues.push(`${key}: abnormal count change (${previousCount} to ${count})`)
    if (previousCount && removed > Math.max(2, previousCount * limits.removals)) issues.push(`${key}: abnormal removals (${removed}/${previousCount})`)
    if (screenable < Math.max(1, source.targetCount * limits.screenableShare * 0.80)) issues.push(`${key}: screenable source coverage too low (${screenable}/${source.targetCount})`)
    if (previousScreenable && Math.abs(screenable - previousScreenable) > Math.max(5, previousScreenable * limits.countChange)) issues.push(`${key}: abnormal screenable count change (${previousScreenable} to ${screenable})`)
    if (previousScreenable && lost > Math.max(2, previousScreenable * limits.removals)) issues.push(`${key}: abnormal screenable removals (${lost}/${previousScreenable})`)
    source.count = count
    source.removed = removed
    source.screenableCount = screenable
    source.screenableRemoved = lost
  }
  if (actual.live_count && actual.removed > Math.max(2, actual.live_count * 0.05)) issues.push(`Abnormal total removals (${actual.removed}/${actual.live_count})`)
  issues.push(...await missingSourceControls(client, stagingTable, controlImos))
  if (issues.length) throw new Error(issues.join('; '))
  return counts.total
}

export async function missingSourceControls(client, table, controlImos) {
  const issues = []
  const { rows: [controls] } = await client.query(`
    SELECT array_agg(DISTINCT code) AS found FROM ${table}
    CROSS JOIN LATERAL unnest(opensanctions_imo_tokens(identifiers)) AS tags(code)
    WHERE schema = 'Vessel' AND name ~ '[^[:space:]]' AND sanctions ~ '[^[:space:]]' AND code = ANY($1)
      AND $2 = ANY(regexp_split_to_array(dataset, '\\s*;\\s*'))`, [controlImos, REQUIRED_SOURCES.us_ofac_sdn])
  for (const imo of controlImos) {
    if (!controls.found?.includes(imo)) issues.push(`us_ofac_sdn: control ${imo} missing`)
  }
  const { rows: idControls } = await client.query(`
    SELECT id, regexp_split_to_array(dataset, '\\s*;\\s*') AS sources FROM ${table}
    WHERE id = ANY($1) AND schema = ANY($2::text[]) AND name ~ '[^[:space:]]' AND sanctions ~ '[^[:space:]]'`,
    [Object.values(SOURCE_CONTROL_IDS), Object.values(SCREENING_SUBJECT_SCHEMAS).flat()])
  for (const [source, id] of Object.entries(SOURCE_CONTROL_IDS)) {
    if (!idControls.some(row => row.id === id && row.sources.includes(REQUIRED_SOURCES[source]))) {
      issues.push(`${source}: control ${id} missing`)
    }
  }
  return issues
}

export const requiredSanctionsSourceKeys = Object.keys(REQUIRED_SOURCES)
