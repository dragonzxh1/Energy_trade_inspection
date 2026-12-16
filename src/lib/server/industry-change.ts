import type { TradeScreeningAttempt } from '@/lib/trade-check-status'
import type { IndustryResult, NoticeRef } from '@/lib/verification'

/** Compare evidence identities, never retrieval timestamps or the order of rows. */
export function industryChange(
  current: IndustryResult,
  attempt?: TradeScreeningAttempt | null,
  complete?: TradeScreeningAttempt | null,
): TradeScreeningAttempt['industryChange'] {
  const last = attempt?.industry ?? complete?.industry
  const limited = (result?: IndustryResult) => !!(result?.incomplete || result?.truncated)
  const partial = limited(current)
  const baseline = limited(last) ? complete?.industry : last
  const reliable = !limited(baseline) ? baseline : undefined
  // Positive evidence remains useful during an outage. Recovery must not
  // announce that same evidence a second time, or treat a capped page as a removal.
  const observed = limited(last) ? [last, reliable] : [last]
  const identity = (r: NoticeRef) => [r.key,r.host,r.basis].join('|')
  const seen = new Set(observed.flatMap(r=>r?.records?.map(identity) ?? []))
  const records = current.records ?? []
  const active = new Set(records.map(identity))
  const added = records.filter(row => !seen.has(identity(row)))
  const removed = partial ? [] : (reliable?.records ?? []).filter(row => !active.has(identity(row)))
  const changes: string[] = []
  if (partial && !limited(last)) changes.push('Industry refresh incomplete. Retain the last complete assessment.')
  if (!partial && limited(last)) changes.push('Industry coverage restored.')
  if (current.conflict && !observed.some(r=>r?.conflict)) changes.push('Conflicting domain evidence. Review both sources.')
  if (!partial && reliable?.conflict && !current.conflict) changes.push('Previous conflict no longer observed.')
  const newStatus = !observed.some(r=>r?.status===current.status)
  if (current.status === 'domain_match' && newStatus) changes.push('Exact reported seller domain.')
  if (current.status === 'review' && !current.conflict && newStatus) changes.push('Possible industry name match.')
  if (added.length) changes.push(`${added.length} new matching record(s).`)
  if (removed.length) changes.push(`${removed.length} record(s) no longer match. Check the source for withdrawals or corrections.`)
  if (!partial && !removed.length && current.status === 'clear' &&
      (reliable?.status === 'review' || reliable?.status === 'domain_match')) changes.push('Industry warning no longer matched.')
  if (!changes.length) return undefined
  return { checkedAt: new Date().toISOString(), detail: changes.join(' '), previous: removed }
}
