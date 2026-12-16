import type { IndustryResult, NoticeRef } from './verification'

export interface RelatedPartyCheck {
  status: 'clear' | 'potential_match' | 'incomplete'
  checkedAt: string
  issues: string[]
  potentialMatches: string[]
}

export interface TradeScreeningAttempt {
  checkedAt: string
  relatedPartyCheck: RelatedPartyCheck
  issues: string[]
  verdict: 'safe' | 'review' | 'block'
  sanctionsSnapshot?: SanctionsSnapshot
  retainedAssessment?: { verdict: 'safe' | 'review' | 'block'; reasons: string[] }
  sellerDomain?: string
  nameMatchSources?: string[]
  industry?: IndustryResult
  industryChange?: { checkedAt: string; detail: string; previous: NoticeRef[] }
  observedRisk?: string
  observedSellerListed?: boolean
  observedVesselListed?: boolean
  observedDetentions?: number
}

export interface SanctionsSnapshot {
  status: 'current' | 'stale' | 'unverified' | 'unavailable'
  version?: string
  exportedAt?: string
  acceptedAt?: string
  oldestSourceAt?: string
}

export function sanctionsSnapshotLabel(snapshot?: SanctionsSnapshot): string {
  if (!snapshot?.status) return 'Not recorded'
  return [snapshot.status, snapshot.version, snapshot.exportedAt, snapshot.oldestSourceAt && `oldest source ${snapshot.oldestSourceAt}`]
    .filter(Boolean).join(' · ')
}

export function relatedPartyStatusLabel(check?: RelatedPartyCheck | null): string {
  if (!check?.status) return 'Not recorded'
  if (check.status === 'incomplete') {
    return check.potentialMatches?.length ? 'Check incomplete · potential match found' : 'Check incomplete'
  }
  return check.status === 'potential_match' ? 'Potential match · manual review' : 'Checked · no match found'
}
