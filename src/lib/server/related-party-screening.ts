import type { RelatedPartyCheck } from '@/lib/trade-check-status'
import { db } from './db'
import { searchEntities, getEntityByKey } from './repository'
import { findLocalSanctions } from './sync/sanctions'
import type { Company, SearchResult } from '@/lib/types'
import type { TradeFlag } from './trade-rules'

export async function resolveScreeningCompany(seller: string, candidates: SearchResult[]): Promise<Company | null> {
  const exact = candidates.filter(candidate => candidate.name.trim().toLowerCase() === seller.trim().toLowerCase())
  if (new Set(exact.map(match => match.id)).size !== 1) return null
  const [match] = exact
  const entity = await getEntityByKey(match.id) || (match.registrationNumber && await getEntityByKey(match.registrationNumber))
  return entity && entity.type === 'company' ? entity : null
}

export async function refreshRelatedPartyScreening(seller: string) {
  const candidates = await searchEntities(seller, 'company').catch(() => [])
  const company = await resolveScreeningCompany(seller, candidates).catch(() => null)
  return screenRelatedParties(company)
}

export async function screenRelatedParties(company: Company | null): Promise<{ check: RelatedPartyCheck; flags: TradeFlag[] }> {
  const issues: string[] = []
  const potentialMatches: string[] = []
  const flags: TradeFlag[] = []
  if (!company) issues.push('Seller registry record could not be verified.')
  else {
    if (!company.directors) issues.push('Director information unavailable.')
    if (!company.beneficialOwners) issues.push('Beneficial-owner information unavailable.')
  }
  const people = [
    ...(company?.directors ?? []).map(person => ({ name: person.name, role: 'Director' })),
    ...(company?.beneficialOwners ?? []).map(person => ({ name: person.name, role: 'Beneficial owner' })),
  ]
  for (const person of people) {
    const name = person.name?.trim()
    if (!name || name.length < 2) {
      issues.push(`${person.role} has no usable name.`)
      continue
    }
    const [sanctions, warnings] = await Promise.allSettled([
      findLocalSanctions(name, { relatedParty: true }),
      db.query<{ entity_name: string; source_name: string; synced_at: Date | null }>(
        `SELECT entity_name, source_name, synced_at FROM regulatory_warnings
         WHERE similarity(normalized_name, $1) >= 0.60
         ORDER BY similarity(normalized_name, $1) DESC, id LIMIT 3`,
        [name.toLowerCase()],
      ),
    ])
    if (sanctions.status === 'rejected') issues.push(`Sanctions check unavailable for ${person.role.toLowerCase()} ${name}.`)
    if (warnings.status === 'rejected') issues.push(`Regulatory warning check unavailable for ${person.role.toLowerCase()} ${name}.`)
    const matches = [
      ...(sanctions.status === 'fulfilled' ? sanctions.value.slice(0, 3).flatMap(row => row.sources.map(source => ({
        entry: row.name, source, date: row.synced_at ? new Date(row.synced_at).toISOString() : null,
      }))) : []),
      ...(warnings.status === 'fulfilled' ? warnings.value.rows.map(row => ({
        entry: row.entity_name, source: row.source_name, date: row.synced_at ? new Date(row.synced_at).toISOString() : null,
      })) : []),
    ]
    if (matches.length === 0) continue
    const evidence = matches.map(match => `${person.role} ${name} resembles ${match.entry} (${match.source})`)
    potentialMatches.push(...evidence)
    flags.push({
      code: 'RELATED_PARTY_RISK', severity: 'high', target: 'seller',
      reason: 'A related party may match a list entry. Verify identity before relying on this finding.',
      evidence, dataSource: matches[0].source, dataSourceSyncedAt: matches[0].date,
    })
  }
  return {
    check: {
      status: issues.length ? 'incomplete' : potentialMatches.length ? 'potential_match' : 'clear',
      checkedAt: new Date().toISOString(), issues: [...new Set(issues)], potentialMatches: [...new Set(potentialMatches)],
    },
    flags,
  }
}
