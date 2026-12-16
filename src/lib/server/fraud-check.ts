import { createHash } from 'node:crypto'
import { bareHost, displayHost, inputHost, type FeedHealth, type IndustryResult, type NoticeRef } from '@/lib/verification'
import { db } from './db'
import { normalizeEntityName } from './normalize'

export interface FraudAlert {
  id: string
  source: string
  source_name: string
  source_url: string
  company_name: string
  list_type: 'blacklist' | 'whitelist'
  fraud_type: string | null
  description: string | null
  suspicious_domain: string | null
  official_url: string | null
  synced_at: Date | string
  first_observed_at?: Date | string | null
  published?: boolean
  basis?: NoticeRef['basis']
}

export interface FraudCheckResult {
  status: 'clear' | 'review' | 'domain_match' | 'incomplete'
  incomplete: boolean
  synced: Date | null
  flagged: boolean
  truncated?: boolean
  whitelisted: boolean
  conflict: boolean
  feeds: FeedHealth[]
  alerts: FraudAlert[]
}

// Public records must come from an accepted importer. Internal rows can still
// trigger private checks, but cannot be fetched through the public catalog.
export const publishedWhere = `(
  (source='storagespoofing' AND list_type='blacklist'
    AND source_url='https://storagespoofing.nl/en/blacklist/'
    AND id ~ '^storagespoofing:blacklist:[a-f0-9]{24}(:[a-z0-9.-]+)?$')
  OR (source='storagespoofing' AND list_type='whitelist'
    AND source_url='https://storagespoofing.nl/en/whitelist/'
    AND id ~ '^storagespoofing:whitelist:[a-f0-9]{24}(:[a-z0-9.-]+)?$'
    AND official_url IS NOT NULL AND length(company_name)<=140
    AND company_name !~* '^(our key objective|be advised|you can find|document[.]|©|[|]|and standic:|overgenomen door)')
  OR (source='fuelscamalert' AND list_type='blacklist'
    AND source_url ~ '^https://www[.]fuelscamalert[.]com/scam-tank-farms-terminals/[a-z0-9][a-z0-9_.-]*/?$'
    AND id ~ '^fuelscamalert:blacklist:[a-f0-9]{24}$')
)`

export const operatorHost = `nullif(regexp_replace(regexp_replace(lower(btrim(official_url)), '^https?://(www[.])?', ''), '[/#?].*$', ''),'')`
export const warningHost = `nullif(regexp_replace(lower(btrim(suspicious_domain)), '^www[.]', ''),'')`

export type NoticeRow = Pick<FraudAlert, 'id' | 'source' | 'list_type' | 'company_name' | 'suspicious_domain' | 'official_url' | 'synced_at' | 'basis'> & { published?: boolean }

export function noticeRef(row: NoticeRow): NoticeRef | null {
  if (!row.published || !row.id || !row.synced_at) return null
  const kind = row.source === 'fuelscamalert' ? 'fuel' : row.list_type === 'whitelist' ? 'directory' : 'storage'
  const host = kind === 'directory' ? inputHost(row.official_url ?? '') : bareHost(row.suspicious_domain)
  const label = row.company_name.replace(/\S+@\S+/g, '').replace(/https?:\/\/\S+/gi, '').trim().slice(0, 140)
  return {
    kind, key: createHash('sha256').update(row.id).digest('hex'),
    label: label.replace(/\.(?=[a-z]{2,24}\b)/gi, '[.]'),
    host: host && displayHost(host), basis: row.basis ?? 'name',
    synced: new Date(row.synced_at).toISOString(),
  }
}

export function noticeRefs(rows: NoticeRow[] = []) {
  return rows.map(noticeRef).filter((r): r is NoticeRef => r !== null)
}

// Daily import at 04:15, with half a day of grace for delayed jobs.
// A failed last attempt never erases evidence from the previous snapshot.
export async function industryCoverage(publicOnly = false) {
  const { rows: feeds } = await db.query<FeedHealth>(`
    WITH expected(kind, source, list_type) AS (VALUES
      ('storage','storagespoofing','blacklist'),('directory','storagespoofing','whitelist'),
      ('fuel','fuelscamalert','blacklist')),
    latest AS (
      SELECT e.kind,e.source,max(f.synced_at) AS synced
      FROM expected e LEFT JOIN (SELECT * FROM fraud_alerts WHERE ${publicOnly ? publishedWhere : 'true'}) f ON f.source=e.source AND f.list_type=e.list_type
        AND (e.kind='fuel' OR (e.kind='storage' AND nullif(f.suspicious_domain,'') IS NOT NULL)
          OR (e.kind='directory' AND nullif(f.official_url,'') IS NOT NULL))
      GROUP BY e.kind,e.source
    )
    SELECT kind,to_char(synced AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS synced,
      CASE WHEN synced IS NULL THEN 'missing'
           WHEN EXISTS (SELECT FROM fraud_sync_log l WHERE l.source=latest.source AND l.status='error' AND l.synced_at>latest.synced) THEN 'failed'
           WHEN synced < now()-interval '36 hours' THEN 'stale'
           ELSE 'current' END AS state
    FROM latest ORDER BY kind`)
  const times = feeds.flatMap(f => f.synced ? [Date.parse(f.synced)] : [])
  return { feeds, synced: times.length ? new Date(Math.min(...times)) : null,
    complete: feeds.length === 3 && feeds.every(f => f.state === 'current') }
}

export function checkPublicNotices(name: string, domain?: string) {
  return checkFraudAlerts(name,domain,true)
}

export async function checkFraudAlerts(name: string, sellerDomain?: string, publicOnly = false): Promise<FraudCheckResult> {
  const normalized = normalizeEntityName(name, true)
  const domain = bareHost(sellerDomain)
  const unavailable: FraudCheckResult = { status: 'incomplete', incomplete: true, synced: null,
    flagged: false, whitelisted: false, conflict: false, feeds: [], alerts: [] }
  if (normalized.length < 2 && !domain) return unavailable
  try {
    const [coverage, { rows }] = await Promise.all([
      industryCoverage(publicOnly).catch(() => ({ complete: false, synced: null, feeds: [] })),
      db.query<FraudAlert & { known_domain: boolean }>(`
        WITH evidence AS (
          SELECT id,source,source_name,source_url,company_name,list_type,fraud_type,description,
            suspicious_domain,official_url,synced_at,first_observed_at,${publishedWhere} AS published,
            CASE WHEN list_type='blacklist' AND ${warningHost}=$2 THEN 'host'
                 WHEN list_type='whitelist' AND ${operatorHost}=$2 THEN 'official' ELSE 'name' END AS basis,
            CASE WHEN length($1)>=2 THEN greatest(similarity(normalized_name,$1),word_similarity($1,normalized_name)) ELSE 0 END AS sim
          FROM fraud_alerts
          WHERE ${publishedWhere}
            OR (NOT $3::boolean AND (list_type<>'whitelist' OR source<>'storagespoofing'
              OR source_url<>'https://storagespoofing.nl/en/whitelist/'))
        ), candidates AS (
          SELECT * FROM evidence WHERE basis<>'name'
          UNION ALL
          (SELECT * FROM evidence WHERE basis='name' AND sim>=0.45 ORDER BY sim DESC,id LIMIT 101)
        )
        SELECT *, EXISTS (SELECT FROM legitimate_domains WHERE domain=$2 AND source<>'whitelist') AS known_domain
        FROM candidates ORDER BY (basis='host') DESC,(basis='official') DESC,sim DESC,id`, [normalized,domain,publicOnly]),
    ])
    const truncated = rows.filter(r => r.basis === 'name').length > 100
    if (truncated) rows.pop() // All exact domain and directory hits sort ahead of name leads.
    const exact = rows.some(r => r.basis === 'host')
    const flagged = rows.some(r => r.list_type === 'blacklist')
    const whitelisted = rows.some(r => r.basis === 'official')
    const conflict = exact && (whitelisted || rows.some(r => r.known_domain))
    const incomplete = !coverage.complete || (!!sellerDomain && !domain)
    const status = exact && !conflict ? 'domain_match' : flagged ? 'review' : incomplete ? 'incomplete' : 'clear'
    return { status, incomplete, truncated, synced: coverage.synced, feeds: coverage.feeds, flagged, whitelisted, conflict, alerts: rows }
  } catch {
    return unavailable
  }
}

export function publicResult(result: FraudCheckResult): IndustryResult {
  return {
    status: result.status, incomplete: result.incomplete, directory: result.whitelisted, conflict: result.conflict,
    truncated: result.truncated, feeds: result.feeds, synced: result.synced?.toISOString() ?? null, records: noticeRefs(result.alerts),
  }
}
