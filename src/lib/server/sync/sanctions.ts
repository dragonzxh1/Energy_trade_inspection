/**
 * 统一制裁筛查
 *
 * 优先查询本地 sanctions_entries 表（由 sync-opensanctions.mjs 从 OpenSanctions 导入）。
 * 如果本地表为空（首次部署前），回退到 sanctions.network 外部 API。
 *
 * OpenSanctions 数据覆盖：OFAC SDN、EU FSF、UN、SECO、OFSI 等 100+ 来源。
 */

import { db } from '../db'
import type { SanctionStatus } from '@/lib/types'

import { SCREENING_SUBJECT_SCHEMAS as subjectSchemas } from '../../../../scripts/lib/sanctions-source-policy.mjs'

type Subject = keyof typeof subjectSchemas

interface SanctionsCheck {
  status: 'ok' | 'degraded'
  listed: boolean
  potentialMatch?: boolean
  sources: string[]
  reason?: string
}

export function sanctionStatusFor(result: SanctionsCheck, current: boolean): SanctionStatus {
  if (result.listed) return 'listed'
  return current && result.status === 'ok' && !result.potentialMatch ? 'not_listed' : 'unknown'
}

// ─── 本地 DB 查询 ────────────────────────────────────────────────────────────────

interface LocalHit {
  id: string
  name: string
  schema: string
  dataset: string | null
  sanctions: string | null
  synced_at: Date | string | null
}

/**
 * 规范化查询词：去掉公司后缀、标点、多余空格，转小写
 */
function normalizeQuery(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[.,;'"()\-]/g, ' ')
    .replace(/\b(ltd|llc|co|corp|inc|gmbh|plc|pvt|sdn|bhd|fze|fzco|jsc|ojsc|ooo|llp|lp|as|oy|ab|nv|bv|sa|ag|kg)\b\.?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function findLocalSanctions(name: string, options: { imo?: string | null; relatedParty?: boolean; subject?: Subject; entryId?: string } = {}) {
  const query = options.relatedParty ? name.trim().toLowerCase() : normalizeQuery(name)
  const imo = /^\d{7}$/.test(options.imo ?? '') ? options.imo : null
  if (!imo && !options.entryId && query.length < 2) return []

  const subject = imo ? 'vessel' : options.subject
  const schemas = subject ? subjectSchemas[subject] : [...subjectSchemas.person, ...subjectSchemas.company]
  const identity = options.entryId || imo
  const { rows } = await db.query<LocalHit>(
    `SELECT id, name, schema, dataset, sanctions, synced_at
     FROM sanctions_entries
     WHERE sanctions ~ '[^[:space:]]'
       AND NOT opensanctions_is_psc_only(dataset)
       AND schema = ANY($2::text[])
       AND ${options.entryId ? `id = $1` : imo
         ? `opensanctions_imo_tokens(identifiers) @> ARRAY[$1::TEXT]`
         : `$1 <% search_text AND word_similarity($1, search_text) >= $3`}
     ORDER BY ${identity ? 'id' : 'word_similarity($1, search_text) DESC, id'}`,
    identity ? [options.entryId ?? `IMO${imo}`, schemas] : [query, schemas, options.relatedParty ? 0.60 : 0.72]
  )

  return filterTradeSanctions(rows,options.relatedParty)
}

export function filterTradeSanctions<T extends { dataset: string | null; sanctions: string | null }>(
  rows: T[], relatedParty = false,
): Array<T & {sources: string[]}> {
  // Exclude regulatory enforcement datasets such as banking orders and procurement blacklists.
  // These rows may have non-null `sanctions` fields but are not trade sanctions in our model.
  const EXCLUDED_REGULATORY_DATASETS = [
    'US OCC Enforcement Actions',
    'US CFTC Enforcement Actions',
    'US FDIC Enforcement Actions',
    'US FRB Enforcement Actions',
    'US SEC Enforcement Actions',
    'US FHFA Enforcement Actions',
    'US NCUA Enforcement Actions',
    'US BIS Alleged Antiboycott Violations',
    'US SAM Procurement Exclusions',   // 政府采购排除名单，非贸易制裁
  ]

  // Keywords that strongly suggest a trade-relevant sanctions listing.
  // A plain "OFAC" mention is too broad, so this list stays narrower.
  const TRADE_SANCTION_KEYWORDS = [
    'SDN', 'SDGT', 'SDNTK', 'Entity List', 'EL)', 'Unverified List',
    'Executive Order', 'EU FSF', 'OFSI', 'Consolidated List',
    'GLOMAG', 'RUSSIA', 'IRAN', 'DPRK', 'CUBA', 'SYRIA',
    'VENEZUELA', 'MYANMAR', 'BELARUS', 'UKRAINE', 'Terrorism',
    'debarred',
  ]

  // Authoritative dataset names. A hit here is enough even if the textual sanctions
  // field uses regulation numbers instead of readable labels.
  const TRADE_SANCTION_DATASET_KEYWORDS = [
    'OFAC Specially Designated',   // US OFAC SDN List
    'OFAC Consolidated',           // US OFAC Non-SDN Consolidated
    'EU Council Official Journal', // EU 理事会制裁令
    'EU FSF', 'EU Financial Sanctions Files',
    'UN Security Council',         // 联合国安理会制裁
    'UK FCDO Sanctions',
    'UK HMT/OFSI',
    'SECO Sanctions',              // 瑞士 SECO
    'Australian Sanctions',        // 澳大利亚
    'Canadian Consolidated Autonomous Sanctions',
    'Ukraine War and Sanctions', 'Ukraine NSDC State Register of Sanctions',
    'US Trade Consolidated Screening List',
  ]

  return rows.flatMap((r) => {
    const datasets = (r.dataset ?? '').split(';').map((d) => d.trim()).filter(Boolean)
    const tradeSources = datasets.filter((ds) => TRADE_SANCTION_DATASET_KEYWORDS.some((kw) => ds.includes(kw)))
    if (tradeSources.length > 0) return [{ ...r, sources: tradeSources }]
    // Exclude regulatory enforcement datasets first.
    if (datasets.some((ds) => EXCLUDED_REGULATORY_DATASETS.some((name) => ds.includes(name)))) return []
    if (relatedParty || !TRADE_SANCTION_KEYWORDS.some((kw) => r.sanctions?.includes(kw))) return []
    return [{ ...r, sources: datasets.length ? datasets : ['OpenSanctions'] }]
  })
}

// ─── 外部 API 回退 ────────────────────────────────────────────────────────────────

const SANCTIONS_API = 'https://api.sanctions.network'

// ─── Circuit Breaker State ─────────────────────────────────────────────────────
// Wraps checkApiSanctions() — the external sanctions.network API fallback.
// Local DB path is unaffected.

let circuitOpen = false
let circuitOpenedAt = 0
let failureCount = 0

const CIRCUIT_FAILURE_THRESHOLD = 3   // consecutive failures to trip
const CIRCUIT_COOLDOWN_MS       = 60_000  // 60 s before half-open attempt

interface SanctionsEntry {
  id: string
  target_type: string
  source: string
  source_id: string
  names: string[]
  listed_on?: string
}

async function checkApiSanctions(
  name: string
): Promise<{ listed: boolean; sources: string[] }> {
  const url = new URL('/rpc/search_sanctions', SANCTIONS_API)
  url.searchParams.set('name', name.trim())

  const response = await fetch(url.toString(), {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'EnergyTradeInspection/1.0',
    },
    signal: AbortSignal.timeout(4000),
  })

  if (!response.ok) throw new Error(`sanctions.network API error: ${response.status}`)

  const results: SanctionsEntry[] = await response.json()
  if (!Array.isArray(results) || results.length === 0) {
    return { listed: false, sources: [] }
  }

  const normalizedQuery = name.toLowerCase().trim()
  const hits = results.filter((entry) =>
    entry.names.some((n) => {
      const dist = normalizedQuery.length - n.toLowerCase().trim().length
      return Math.abs(dist) <= 5 && n.toLowerCase().includes(normalizedQuery.slice(0, 6))
    })
  )

  if (hits.length === 0) return { listed: false, sources: [] }

  const sources = [...new Set(hits.map((h) => h.source))]
  return { listed: true, sources }
}

async function callApiSanctionsWithBreaker(
  name: string
): Promise<{ listed: boolean; sources: string[]; degraded?: true }> {
  const now = Date.now()

  // Circuit is open — check if cooldown has elapsed (half-open)
  if (circuitOpen) {
    if (now - circuitOpenedAt < CIRCUIT_COOLDOWN_MS) {
      // Still in cooldown — return degraded without calling API
      return { listed: false, sources: [], degraded: true }
    }
    // Half-open: allow one attempt
    // (circuitOpen remains true until we know the outcome)
  }

  try {
    const result = await checkApiSanctions(name)
    // Success — reset circuit
    circuitOpen = false
    failureCount = 0
    return result
  } catch {
    failureCount += 1
    if (failureCount >= CIRCUIT_FAILURE_THRESHOLD) {
      circuitOpen = true
      circuitOpenedAt = Date.now()
    } else if (circuitOpen) {
      // Half-open attempt failed — extend cooldown
      circuitOpenedAt = Date.now()
    }
    return { listed: false, sources: [], degraded: true }
  }
}

// ─── 公开接口 ────────────────────────────────────────────────────────────────────

/**
 * 检查实体名称是否命中制裁名单。
  * Prefer the local OpenSanctions mirror first.
  * Fall back to the external `sanctions.network` API when local data is empty.
  */
export async function checkSanctions(
  name: string,
  imo?: string | null,
  subject: Subject = 'company',
  entryId?: string,
): Promise<SanctionsCheck> {
  if ((!name || name.trim().length < 2) && !imo && !entryId) return { status: 'ok', listed: false, sources: [] }

  try {
    // Check whether the local mirror has any data.
    const { rows: [mirror] } = await db.query<{ available: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM sanctions_entries) AS available`
    )

    if (mirror.available) {
      const matches = await findLocalSanctions(name, { imo, subject, entryId })
      const confirmedIdentity = !!entryId || /^\d{7}$/.test(imo ?? '')
      return { status: 'ok', listed: confirmedIdentity && matches.length > 0,
        potentialMatch: !confirmedIdentity && matches.length > 0, sources: [...new Set(matches.flatMap((match) => match.sources))] }
    }

    if (imo || entryId) return { status: 'degraded', listed: false, sources: [], reason: 'imo_lookup_unavailable' }

    // Fall back to the external API via circuit breaker
    const apiResult = await callApiSanctionsWithBreaker(name)
    if (apiResult.degraded) {
      return {
        status: 'degraded',
        listed: false,
        sources: [],
        reason: 'opensanctions_api_unavailable',
      }
    }
    return { status: 'degraded', listed: false, potentialMatch: apiResult.listed, sources: apiResult.sources, reason: 'local_mirror_unavailable' }
  } catch {
    // Never block the main flow on sanctions lookup failures.
    return { status: 'degraded', listed: false, sources: [], reason: 'opensanctions_api_unavailable' }
  }
}
