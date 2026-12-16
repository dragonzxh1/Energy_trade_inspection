import { db } from './db'
import { checkPublicNotices, publicResult, industryCoverage, noticeRef, operatorHost, publishedWhere, warningHost, type NoticeRow } from './fraud-check'
import { bareHost, inputHost, type CatalogPage, type NoticeKind, type NoticeFilter } from '@/lib/verification'
import { normalizeEntityName } from './normalize'

// Both paths use the same public projection. No free-text source notes,
// personal contacts, customer queries or private entity links are published.
const projection = `SELECT id,source,list_type,company_name,normalized_name,suspicious_domain,official_url,
    synced_at,first_observed_at,source_url,true AS published,
    CASE WHEN source='fuelscamalert' THEN 'fuel' WHEN list_type='whitelist' THEN 'directory' ELSE 'storage' END AS kind,
    CASE WHEN list_type='whitelist' THEN ${operatorHost} ELSE ${warningHost} END AS host
  FROM fraud_alerts WHERE ${publishedWhere}`

type PublishedRow = NoticeRow & {
  kind: NoticeKind
  first_observed_at: Date | null
  source_url: string
  host: string | null
}

export async function listNotices(kind: NoticeKind, filter: NoticeFilter, value: string, page: number): Promise<CatalogPage> {
  const host = inputHost(value)
  const query = host || value.trim().toLowerCase()
  const normalized = host ? '' : normalizeEntityName(query, true)
  const limit = 20
  const [coverage, { rows: [result] }] = await Promise.all([
    industryCoverage(true).catch(() => ({ feeds: [] })),
    db.query<{ total: number, available: number, hosts: number, rows: (PublishedRow & { conflict: boolean })[] | null }>(`
      WITH catalog AS (${projection}), overlap AS (
        SELECT host FROM catalog WHERE host IS NOT NULL AND kind IN ('storage','directory')
        GROUP BY host HAVING count(DISTINCT kind)=2
      ), base AS (
        SELECT c.*,o.host IS NOT NULL AS conflict FROM catalog c LEFT JOIN overlap o USING(host) WHERE kind=$1
      ), matches AS (
        SELECT * FROM base WHERE
          ($2='all' OR ($2='host' AND host IS NOT NULL) OR ($2='name' AND host IS NULL) OR ($2='conflict' AND conflict))
          AND ($3='' OR (CASE WHEN $4 THEN host=$3 ELSE
            strpos(lower(company_name),$3)>0 OR strpos(host,$3)>0 OR (length($5)>=2 AND strpos(normalized_name,$5)>0) END))
      ), page_rows AS (
        SELECT * FROM matches ORDER BY lower(company_name),id LIMIT $6 OFFSET $7
      )
      SELECT (SELECT count(*)::int FROM matches) AS total, (SELECT count(*)::int FROM base) AS available,
        (SELECT count(DISTINCT host)::int FROM base) AS hosts,
        (SELECT json_agg(p ORDER BY lower(p.company_name),p.id) FROM page_rows p) AS rows`,
    [kind,filter,query,!!host,normalized,limit,(page-1)*limit]),
  ])
  return {
    lookup: host && kind!=='fuel' ? publicResult(await checkPublicNotices('',host)) : undefined,
    kind, filter, page, limit, total: result.total, available: result.available, hosts: result.hosts,
    feeds: coverage.feeds.filter(f => kind==='fuel' ? f.kind==='fuel' : f.kind!=='fuel'),
    rows: (result.rows ?? []).map(row => ({ ...noticeRef(row)!, conflict: row.conflict })),
  }
}

export async function noticeDetail(kind: NoticeKind, key: string, byHost: boolean) {
  if (byHost ? kind === 'fuel' || !bareHost(key) || key !== bareHost(key) : !/^[a-f0-9]{64}$/.test(key)) return null
  const where = byHost ? "host=$2 AND kind IN ('storage','directory')" :
    "kind=$1 AND encode(sha256(convert_to(id,'UTF8')),'hex')=$2"
  const { rows } = await db.query<PublishedRow & { known: boolean }>(`
    WITH catalog AS (${projection})
    SELECT *, EXISTS (SELECT FROM legitimate_domains l WHERE l.domain=catalog.host AND l.source<>'whitelist') AS known
    FROM catalog WHERE ${where}
    ORDER BY (kind=$1) DESC,company_name,id`,[kind,key])
  const active = rows.filter(row => row.kind===kind)
  if (!active.length) {
    // Check history only for previously publishable records. A missing record
    // is not proof of a retraction. Never return the archived payload.
    const { rows: [archive] } = await db.query<{ removed: Date | null }>(`
      WITH prior AS (
        SELECT r.*,w.removed_at FROM fraud_alert_withdrawals w
        CROSS JOIN LATERAL jsonb_populate_record(NULL::fraud_alerts,w.previous_record) r
        WHERE w.source=$3 AND r.source=w.source
      ), catalog AS (${projection.replace('FROM fraud_alerts', ',removed_at FROM prior')})
      SELECT max(removed_at) AS removed FROM catalog WHERE kind=$1 AND ${where}`,
    [kind,key,kind==='fuel'?'fuelscamalert':'storagespoofing'])
    if (!archive.removed) return null
    return { active: false as const, removed: archive.removed }
  }
  const { feeds } = await industryCoverage(true).catch(() => ({ feeds: [] }))
  const conflict = rows.some(r => r.kind==='storage') && rows.some(r => r.kind==='directory'||r.known)
  return {
    active: true as const, conflict, sourceUrl: active[0].source_url,
    feeds: feeds.filter(f => kind==='fuel' ? f.kind==='fuel' : f.kind!=='fuel'),
    rows: rows.map(row => ({ ...noticeRef(row)!, first: row.first_observed_at })),
  }
}
