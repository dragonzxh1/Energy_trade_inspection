import type { SanctionsSnapshot } from '@/lib/trade-check-status'
import { db } from './db'

export async function getSanctionsSnapshot(): Promise<SanctionsSnapshot> {
  try {
    const { rows: [row] } = await db.query<{
      version: string; source_exported_at: Date; synced_at: Date; oldest_source_at: Date | null; required_sources: boolean
    }>(`
      SELECT version, source_exported_at, synced_at,
             (SELECT min((value->>'exportedAt')::timestamptz) FROM jsonb_each(source_checks)) AS oldest_source_at,
             source_checks ?& ARRAY['us_ofac_sdn','us_ofac_cons','eu_fsf','un_sc_sanctions'] AS required_sources
      FROM sanctions_sync_log
      WHERE source='opensanctions' AND status='success' AND source_exported_at IS NOT NULL
      ORDER BY synced_at DESC LIMIT 1`)
    if (!row?.required_sources || !row.oldest_source_at) return { status: 'unverified' }
    const earliest = Math.min(+row.source_exported_at, +row.oldest_source_at)
    return {
      status: Date.now() - earliest > 36 * 60 * 60 * 1000 ? 'stale' : 'current',
      version: row.version, exportedAt: row.source_exported_at.toISOString(),
      acceptedAt: row.synced_at.toISOString(), oldestSourceAt: row.oldest_source_at.toISOString(),
    }
  } catch {
    return { status: 'unavailable' }
  }
}

export async function finishSanctionsSnapshot(before: SanctionsSnapshot): Promise<SanctionsSnapshot> {
  const after = await getSanctionsSnapshot()
  return before.acceptedAt === after.acceptedAt && before.status === after.status ? after : { status: 'unavailable' }
}
