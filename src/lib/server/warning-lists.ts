import { db } from '@/lib/server/db'
import { normalizeEntityName } from '@/lib/server/normalize'
import type { WarningHit } from '@/lib/types'

export type WarningResult = {
  state: 'available' | 'empty' | 'unavailable'
  hits: WarningHit[]
  truncated: boolean
}

// The imported lists do not consistently identify the entity type.
// Rank within each source, so that a large list cannot hide another regulator.
export async function getWarningHits(entityName: string, _entityType: 'company' | 'vessel' | 'terminal'): Promise<WarningResult> {
  const name = normalizeEntityName(entityName, false)
  const unavailable = { state: 'unavailable' as const, hits: [], truncated: false }
  if (name.length < 2) return unavailable
  try {
    const { rows } = await db.query<WarningHit & { rn: number }>(
      `WITH matches AS (
        SELECT source, source_name, jurisdiction, entity_name, list_url, warning_type,
               row_number() OVER (PARTITION BY source ORDER BY word_similarity($1, normalized_name) DESC, id)::int AS rn
        FROM regulatory_warnings WHERE word_similarity($1, normalized_name) >= 0.72
      ) SELECT * FROM matches WHERE rn<=21 ORDER BY source,rn`, [name])
    if (!rows.length && !(await db.query('SELECT 1 FROM regulatory_warnings LIMIT 1')).rowCount) {
      return { state: 'empty', hits: [], truncated: false }
    }
    return { state: 'available', hits: rows.filter(r => r.rn <= 20), truncated: rows.some(r => r.rn > 20) }
  } catch {
    return unavailable
  }
}
