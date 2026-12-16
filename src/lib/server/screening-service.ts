import { randomUUID } from 'node:crypto'
import { db } from './db'
import { parseDocument } from './document-parser'
import {
  extractEntities,
  extractTradeParams,
  EntityExtractionError,
  type ExtractedTradeParams,
  type ExtractedEntity,
} from './entity-extractor'
import {
  searchEntities,
  getEntityByKey,
  getPscSummary,
  getIcijOfficerNetwork,
  searchIcijByPersonName,
  getIcijPersonEntities,
  type IcijOfficerLink,
} from './repository'
import { finishSanctionsSnapshot, getSanctionsSnapshot } from './sanctions-snapshot'
import type { SanctionsSnapshot } from '@/lib/trade-check-status'
import { checkSanctions, sanctionStatusFor } from './sync/sanctions'
import { checkFraudAlerts, publicResult, type FraudAlert } from './fraud-check'
import { bareHost, displayHost, type IndustryResult } from '@/lib/verification'
import { checkDomain } from './domain-check'
import {
  runTradeRules,
  overallRiskFromFlags,
  generateSummary,
  type TradeFlag,
} from './trade-rules'
import type { SanctionStatus, RiskLevel, SearchResult } from '@/lib/types'

export interface EntityScreeningResult {
  extracted: ExtractedEntity
  sanctionStatus: SanctionStatus
  dbEntity?: SearchResult
  icijConnections?: IcijOfficerLink[]
  pscDeficiencyRate?: number
  riskLevel: RiskLevel
  needsManualReview?: boolean
  industry?: IndustryResult
  fraudIncomplete?: boolean
  /** Non-empty when the entity appears on an industry fraud blacklist. */
  fraudAlerts?: Pick<FraudAlert, 'source_name'>[]
  /** True when on a verified industry whitelist (e.g. Rotterdam Port). */
  whitelisted?: boolean
  /** True when the sanctions check returned degraded status (API unavailable). */
  sanctionCheckDegraded?: boolean
  sanctionNameMatch?: boolean
  sanctionSources?: string[]
}

export interface TradeAssessmentResult {
  params: ExtractedTradeParams
  flags: TradeFlag[]
  overallRisk: RiskLevel
  summary: string
}

export interface ScreeningReport {
  id: string
  filename: string
  screenedAt: string
  overallRisk: RiskLevel
  domains?: DocumentDomains
  entities: EntityScreeningResult[]
  tradeAssessment: TradeAssessmentResult | null
  /** Entity names whose sanctions check was degraded (API unavailable during screening). */
  degraded_sources?: string[]
  sanctionsSnapshot?: SanctionsSnapshot
}

export const ALLOWED_SCREENING_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
])

// Domain evidence belongs to the document. A mailbox can be a broker's,
// carrier's or buyer's. Without a verified role it cannot be assigned to a seller.
export interface DocumentDomains {
  total: number
  skipped: number
  invalid: number
  extraction: 'complete' | 'none' | 'failed'
  review: boolean
  checks: {
    host: string
    industry: IndustryResult
    technical: 'unavailable' | 'not checked' | 'no additional signal' | 'review'
    reasons: string[]
  }[]
}

function emailHosts(text: string) {
  const hosts = new Set<string>()
  let invalid = 0
  for (const match of text.replaceAll('[.]','.').matchAll(/[^\s@]+@([^\s<>,;:"'()\[\]{}]+)/g)) {
    const host = bareHost(match[1])
    if (host) hosts.add(host)
    else invalid++
  }
  return { hosts: [...hosts], invalid }
}

async function screenDocumentDomains(input: ReturnType<typeof emailHosts>, extraction: DocumentDomains['extraction']): Promise<DocumentDomains> {
  const { hosts, invalid } = input
  const checks: DocumentDomains['checks'] = []
  // Cap external RDAP requests separately from local industry records.
  const selected = hosts.slice(0,20)
  for (let start=0; start<selected.length; start+=5) {
    const batch = await Promise.all(selected.slice(start,start+5).map(async (host,i): Promise<DocumentDomains['checks'][number]> => {
      const [industry, technical] = await Promise.all([
        checkFraudAlerts('',host),
        start+i<5 ? checkDomain(host).catch(()=>null) : null,
      ])
      return {
        host: displayHost(host), industry: publicResult(industry),
        technical: start+i>=5 ? 'not checked' : technical?.flagged ? 'review' :
          technical?.whois?.ageDays == null ? 'unavailable' : 'no additional signal',
        reasons: technical?.evidence ?? [],
      }
    }))
    checks.push(...batch)
  }
  const skipped = hosts.length - checks.length
  return {
    total: hosts.length, skipped, invalid, extraction, checks,
    review: skipped>0 || invalid>0 || extraction!=='complete' ||
      checks.some(c=>c.industry.status!=='clear' || c.industry.incomplete || c.technical!=='no additional signal'),
  }
}

function maskPassport(raw: string): string {
  const s = raw.trim()
  if (s.length <= 6) return '*'.repeat(s.length)
  const prefix = s.slice(0, 2)
  const suffix = s.slice(-4)
  const stars = '*'.repeat(s.length - 6)
  return `${prefix}${stars}${suffix}`
}

function entityRiskLevel(
  sanctionStatus: SanctionStatus,
  icijConnections: IcijOfficerLink[] | undefined,
  dbRiskLevel: RiskLevel | undefined,
  pscDeficiencyRate: number | undefined,
  fraudFlagged?: boolean,
): RiskLevel {
  if (sanctionStatus === 'listed') return 'critical'
  if (fraudFlagged) return 'high'
  if (dbRiskLevel === 'critical' || dbRiskLevel === 'high') return 'high'
  if ((icijConnections?.length ?? 0) > 0) return 'medium'
  if (dbRiskLevel === 'medium' || (pscDeficiencyRate ?? 0) > 0.2) return 'medium'
  return sanctionStatus === 'unknown' ? 'medium' : 'low'
}

function overallRisk(entities: EntityScreeningResult[]): RiskLevel {
  if (entities.some((e) => e.riskLevel === 'critical')) return 'critical'
  if (entities.some((e) => e.riskLevel === 'high')) return 'high'
  if (entities.some((e) => e.riskLevel === 'medium')) return 'medium'
  return 'low'
}

const RISK_ORDER: Record<RiskLevel, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
}

async function screenEntity(entity: ExtractedEntity, snapshot: SanctionsSnapshot): Promise<EntityScreeningResult> {
  const sanctionResult = await checkSanctions(entity.name, entity.type === 'vessel' ? entity.imo : null, entity.type)
  const sanctionStatus = sanctionStatusFor(sanctionResult, snapshot.status === 'current')
  const sanctionCheckDegraded = sanctionResult.status === 'degraded' || snapshot.status !== 'current'

  let dbEntity: SearchResult | undefined
  let icijConnections: IcijOfficerLink[] | undefined
  let pscDeficiencyRate: number | undefined
  let fraudAlerts: FraudAlert[] | undefined
  let industry: IndustryResult | undefined
  let fraudIncomplete = false
  let whitelisted: boolean | undefined

  if (entity.type === 'company') {
    const [results, fraudCheck] = await Promise.all([
      searchEntities(entity.name, 'company').catch(() => []),
      checkFraudAlerts(entity.name),
    ])
    dbEntity = results[0]

    industry = publicResult(fraudCheck)
    fraudIncomplete = fraudCheck.incomplete
    if (fraudCheck.flagged) {
      fraudAlerts = fraudCheck.alerts.filter((a) => a.list_type === 'blacklist')
    }
    if (fraudCheck.whitelisted) {
      whitelisted = true
    }

    if (dbEntity?.id) {
      icijConnections = await getIcijOfficerNetwork(dbEntity.id).catch(() => [])
      if (!icijConnections?.length) icijConnections = undefined
    }
  } else if (entity.type === 'person') {
    const icijPersons = await searchIcijByPersonName(entity.name).catch(() => [])
    if (icijPersons.length > 0) {
      const links = await getIcijPersonEntities(icijPersons[0].nodeId).catch(() => [])
      icijConnections = links.length > 0 ? links : undefined
    }
  } else if (entity.type === 'vessel') {
    const byImo = entity.imo ? await getEntityByKey(entity.imo).catch(() => null) : null

    if (byImo && byImo.type === 'vessel') {
      dbEntity = {
        id: byImo.id,
        name: byImo.name,
        type: byImo.type,
        country: byImo.country,
        jurisdictionFlag: byImo.jurisdictionFlag,
        sanctionStatus: byImo.sanctionStatus,
        authenticityScore: byImo.authenticityScore,
        riskLevel: byImo.riskLevel,
        imo: byImo.imo,
      }
      const psc = await getPscSummary(byImo.imo).catch(() => null)
      pscDeficiencyRate = psc?.deficiencyRate
    } else if (!entity.imo) {
      const results = await searchEntities(entity.name, 'vessel').catch(() => [])
      dbEntity = results[0]
      if (dbEntity?.imo) {
        const psc = await getPscSummary(dbEntity.imo).catch(() => null)
        pscDeficiencyRate = psc?.deficiencyRate
      }
    }
  }

  return {
    extracted: entity.passport ? { ...entity, passport: maskPassport(entity.passport) } : entity,
    sanctionStatus,
    sanctionCheckDegraded: sanctionCheckDegraded || undefined,
    sanctionNameMatch: sanctionResult.potentialMatch || undefined,
    sanctionSources: sanctionResult.sources,
    dbEntity,
    icijConnections,
    pscDeficiencyRate,
    riskLevel: entityRiskLevel(sanctionStatus, icijConnections, dbEntity?.riskLevel, pscDeficiencyRate, fraudIncomplete || !!fraudAlerts?.length),
    industry,
    fraudIncomplete,
    needsManualReview: fraudIncomplete || !!fraudAlerts?.length || sanctionStatus === 'unknown' || (icijConnections?.length ?? 0) > 0,
    fraudAlerts: fraudAlerts?.length ? fraudAlerts.map(({ source_name }) => ({ source_name })) : undefined,
    whitelisted,
  }
}

export async function runDocumentScreening(userId: string, file: File): Promise<ScreeningReport> {
  const buffer = Buffer.from(await file.arrayBuffer())
  const text = await parseDocument(buffer, file.type)

  const addresses = emailHosts(text || '')
  if (!text || (text.trim().length < 50 && !addresses.hosts.length)) throw new Error('DOCUMENT_EMPTY')
  let entities: Awaited<ReturnType<typeof extractEntities>> = []
  let extraction: DocumentDomains['extraction'] = 'complete'
  try {
    entities = await extractEntities(text)
    if (!entities.length) extraction = 'none'
  } catch (error) {
    if (!addresses.hosts.length || !(error instanceof EntityExtractionError)) throw error
    extraction = 'failed'
  }
  if (!entities.length && !addresses.hosts.length) throw new Error('NO_ENTITIES_FOUND')
  const domains = await screenDocumentDomains(addresses,extraction)

  const before = await getSanctionsSnapshot()
  const results: EntityScreeningResult[] = []
  const batchSize = 4
  for (let i = 0; i < entities.length; i += batchSize) {
    const batch = entities.slice(i, i + batchSize)
    const batchResults = await Promise.all(batch.map(entity => screenEntity(entity, before)))
    results.push(...batchResults)
  }

  const sanctionsSnapshot = await finishSanctionsSnapshot(before)
  if (sanctionsSnapshot.status !== 'current') {
    for (const result of results) {
      result.sanctionCheckDegraded = true
      if (result.sanctionStatus === 'listed') continue
      result.sanctionStatus = 'unknown'
      result.needsManualReview = true
      if (result.riskLevel === 'low') result.riskLevel = 'medium'
    }
  }
  results.sort((a, b) => RISK_ORDER[a.riskLevel] - RISK_ORDER[b.riskLevel])

  let tradeAssessment: TradeAssessmentResult | null = null
  try {
    const params = extraction === 'complete' && results.some(r=>r.extracted.type==='company') &&
      results.some(r=>r.extracted.type==='vessel') ? await extractTradeParams(text) : null
    if (params && params.seller && params.vessel) {
      const sellerMatch = results.find(
        (r) => r.extracted.type === 'company' && r.extracted.name.toLowerCase() === params.seller!.toLowerCase()
      )
      const vesselMatch = results.find(
        (r) =>
          r.extracted.type === 'vessel' &&
          (params.imo ? r.extracted.imo === params.imo : r.extracted.name.toLowerCase() === params.vessel!.toLowerCase())
      )

      // A separate extractor may return different parties. Only assess the
      // trade if both parties actually went through the checks above.
      if (sellerMatch && vesselMatch) {
        const loadingPortCC =
          params.loadingPort && /^[A-Z]{2}[A-Z0-9]{3}$/i.test(params.loadingPort)
            ? params.loadingPort.slice(0, 2).toLowerCase()
            : null

        const flags = runTradeRules({
          sellerName: params.seller,
          sellerDbMatch: sellerMatch?.dbEntity ?? null,
          sellerSanctioned: sellerMatch?.sanctionStatus === 'listed',
          sellerSanctionSources: sellerMatch?.sanctionSources ?? [],
          sellerNameMatch: sellerMatch?.sanctionNameMatch,
          vesselName: params.vessel,
          vesselImo: params.imo ?? vesselMatch?.extracted.imo ?? null,
          vesselDbMatch: vesselMatch?.dbEntity ?? null,
          vesselSanctioned: vesselMatch?.sanctionStatus === 'listed',
          vesselSanctionSources: vesselMatch?.sanctionSources ?? [],
          vesselNameMatch: vesselMatch?.sanctionNameMatch,
          vesselAis: null,
          loadingPortLocode: params.loadingPort ?? null,
          loadingPortCountry: loadingPortCC,
          loadingPortName: params.loadingPort ?? null,
          draftRisk: null,
          tradeDate: params.tradeDate ?? null,
          commodity: params.commodity ?? null,
          skipAisRules: true,
          fraudStatus: sellerMatch?.fraudIncomplete ? 'incomplete' : undefined,
          sellerFraudAlerts: sellerMatch?.fraudAlerts,
          sellerDomainCheck: null, // Unassigned document hosts are reported separately.
        })

        const risk = overallRiskFromFlags(flags)
        tradeAssessment = {
          params,
          flags,
          overallRisk: risk,
          summary: generateSummary(flags, risk, params.seller, params.vessel),
        }
      }
    }
  } catch (error) {
    console.error('[screen] Trade assessment failed (non-fatal):', error)
  }

  // Collect entity names whose sanctions check was degraded
  const degradedEntities = results
    .filter((r) => r.sanctionCheckDegraded)
    .map((r) => r.extracted.name)

  const sessionId = randomUUID()
  const screenedAt = new Date().toISOString()
  const report: ScreeningReport = {
    id: sessionId,
    filename: file.name,
    screenedAt,
    sanctionsSnapshot,
    domains,
    overallRisk: overallRisk(results)==='critical' ? 'critical' : domains.review ? 'high' : overallRisk(results),
    entities: results,
    tradeAssessment,
    ...(degradedEntities.length > 0 && { degraded_sources: degradedEntities }),
  }

  await db.query(
    `INSERT INTO screening_sessions (id, user_id, filename, result_json)
     VALUES ($1, $2, $3, $4)`,
    [sessionId, userId, file.name, JSON.stringify(report)]
  )

  db.query(`DELETE FROM screening_sessions WHERE created_at < NOW() - INTERVAL '90 days'`)
    .catch((err) => console.error('[screen] TTL cleanup error:', err))

  return report
}

