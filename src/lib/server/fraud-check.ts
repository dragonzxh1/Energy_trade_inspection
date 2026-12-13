/**
 * Fraud alert lookup.
 *
 * Queries fraud_alerts using pg_trgm fuzzy matching — same approach as
 * sanctions.ts but separate because fraud != sanctions:
 *
 *   Sanctions: government-imposed restrictions — affects trade legality.
 *   Fraud:     industry-reported scam/impersonation — affects counterparty trust.
 *
 * The source_name and source_url fields are always returned so the caller can
 * present verifiable references to the user (traceability requirement).
 */

import { db } from '@/lib/server/db'
import { normalizeEntityName } from '@/lib/server/normalize'

export interface FraudAlert {
  source: string
  source_name: string
  source_url: string
  company_name: string
  list_type: 'blacklist' | 'whitelist'
  fraud_type: string | null
  description: string | null
  suspicious_domain: string | null
  official_url: string | null
}

export interface FraudCheckResult {
  status: 'clear' | 'review' | 'domain_match' | 'incomplete'
  incomplete: boolean
  synced: Date | null
  flagged: boolean
  whitelisted: boolean
  alerts: FraudAlert[]
}

export async function industryCoverage() {
  const { rows: [row] } = await db.query<{ synced: Date | null, complete: boolean }>(`
    SELECT min(latest) AS synced, count(latest) = 3 AS complete
    FROM (
      SELECT max(synced_at) AS latest FROM fraud_alerts
      WHERE (source='storagespoofing' AND list_type='blacklist' AND suspicious_domain IS NOT NULL)
        OR (source='storagespoofing' AND list_type='whitelist' AND official_url IS NOT NULL)
        OR (source='fuelscamalert' AND list_type='blacklist')
      GROUP BY source, list_type
    ) sources`)
  return row
}

export async function checkFraudAlerts(name: string, sellerDomain?: string): Promise<FraudCheckResult> {
  const normalized = normalizeEntityName(name, true)
  const domain = sellerDomain?.trim().toLowerCase().replace(/^www\./, '') || null
  const incomplete: FraudCheckResult = { status: 'incomplete', incomplete: true, synced: null, flagged: false, whitelisted: false, alerts: [] }
  if (normalized.length < 2 && !domain) return incomplete
  try {
    // Include exact domain evidence independently of the spelling of the seller's name.
    const { complete, synced } = await industryCoverage()
    const { rows } = await db.query<FraudAlert & { official_match: boolean }>(
      `WITH evidence AS (
         SELECT source, source_name, source_url, company_name, list_type, fraud_type, description,
                suspicious_domain, official_url,
                coalesce(regexp_replace(lower(split_part(official_url, '/', 3)), '^www[.]', '') = $2, false)
                  OR EXISTS (SELECT FROM legitimate_domains WHERE domain = $2 AND $2 = suspicious_domain)
                  AS official_match,
                greatest(similarity(normalized_name,$1), word_similarity($1,normalized_name)) AS sim
         FROM fraud_alerts
       )
       SELECT * FROM evidence
       WHERE suspicious_domain=$2 OR official_match OR (length($1)>=2 AND sim>=0.45)
       ORDER BY official_match DESC, (suspicious_domain=$2) DESC NULLS LAST, sim DESC, source
       LIMIT 100`, [normalized, domain])
    const exact = domain && rows.some(r => r.list_type === 'blacklist' && r.suspicious_domain === domain)
    const flagged = rows.some(r => r.list_type === 'blacklist')
    const whitelisted = rows.some(r => r.official_match)
    const status = exact && !whitelisted ? 'domain_match' : flagged ? 'review' : complete ? 'clear' : 'incomplete'
    return { status, incomplete: !complete, synced, flagged, whitelisted, alerts: rows }
  } catch {
    return incomplete
  }
}
