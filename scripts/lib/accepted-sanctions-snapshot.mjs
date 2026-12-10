import { MAX_SOURCE_AGE_MS, REQUIRED_SOURCES } from './sanctions-source-policy.mjs'

/** @returns {Promise<import('../../src/lib/trade-check-status').SanctionsSnapshot>} */
export async function readAcceptedSnapshot(client, now = Date.now()) {
  const { rows: [row] } = await client.query(`
    SELECT version, record_count, source_exported_at, synced_at, source_checks, export_checksum
    FROM sanctions_sync_log
    WHERE source = 'opensanctions' AND status = 'success'
    ORDER BY synced_at DESC LIMIT 1`)
  if (!row) return { status: 'unverified' }
  const details = {
    version: row.version ?? undefined,
    exportedAt: row.source_exported_at?.toISOString(),
    acceptedAt: row.synced_at.toISOString(),
  }
  // A pre-069 success must complete a full verified import before it can serve as current.
  if (!row.version || !row.source_exported_at || !(row.record_count > 0) || !/^[a-f0-9]{40}$/i.test(row.export_checksum ?? '')) {
    return { ...details, status: 'unverified' }
  }
  const times = []
  for (const key of Object.keys(REQUIRED_SOURCES)) {
    const source = row.source_checks?.[key]
    const time = Date.parse(source?.exportedAt)
    if (!Number.isSafeInteger(source?.screenableCount) || source.screenableCount < 1 ||
        !Number.isSafeInteger(source.count) || source.screenableCount > source.count ||
        !Number.isFinite(time) || time > now + 300_000) {
      return { ...details, status: 'unverified' }
    }
    times.push(time)
  }
  if (+row.source_exported_at > now + 300_000) return { ...details, status: 'unverified' }
  const oldest = Math.min(...times)
  return {
    ...details,
    status: now - Math.min(oldest, +row.source_exported_at) > MAX_SOURCE_AGE_MS ? 'stale' : 'current',
    oldestSourceAt: new Date(oldest).toISOString(),
  }
}
