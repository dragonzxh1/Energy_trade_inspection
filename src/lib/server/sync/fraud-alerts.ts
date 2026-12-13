import { db } from '@/lib/server/db'
import { fraudScrapers as SCRAPERS, syncSource } from '../../../../scripts/lib/fraud-sources.mjs'

export interface FraudSyncResult {
  source: string
  count: number
  error?: string
  durationMs: number
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Sync all fraud alert sources. Returns per-source results. */
export async function syncFraudAlerts(): Promise<FraudSyncResult[]> {
  // Run sources sequentially to avoid hammering external sites
  const results: FraudSyncResult[] = []
  for (const { source, fn } of SCRAPERS) {
    results.push(await syncSource(db, source, fn))
  }
  return results
}

/** Sync a single fraud alert source by key. */
export async function syncFraudSource(source: string): Promise<FraudSyncResult> {
  const scraper = SCRAPERS.find((s) => s.source === source)
  if (!scraper) throw new Error(`Unknown fraud source: ${source}`)
  return syncSource(db, scraper.source, scraper.fn)
}

/** Return last sync status per source from fraud_sync_log. */
export async function getFraudSyncStatus() {
  const { rows } = await db.query(`
    SELECT DISTINCT ON (source)
      source, status, record_count, error_message, duration_ms, synced_at
    FROM fraud_sync_log
    ORDER BY source, synced_at DESC
  `)
  return rows
}
