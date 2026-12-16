/**
 * POST /api/watchlist/trades/refresh
 *
 * For each watched trade:
 *   1. Re-run sanctions check on seller and vessel names.
 *   2. If vessel has IMO, compare live PSC detention count against stored baseline.
 *   3. Create an alert for each change detected.
 *   4. Update stored risk snapshot.
 *
 * Returns: { checked: number, alertsCreated: number }
 */

import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { db } from '@/lib/server/db'
import { industryChange } from '@/lib/server/industry-change'
import { displayHost } from '@/lib/verification'
import { checkFraudAlerts, publicResult } from '@/lib/server/fraud-check'
import { checkSanctions } from '@/lib/server/sync/sanctions'
import { getPscSummary } from '@/lib/server/repository'
import { refreshRelatedPartyScreening } from '@/lib/server/related-party-screening'
import type { TradeScreeningAttempt } from '@/lib/trade-check-status'
import { finishSanctionsSnapshot, getSanctionsSnapshot } from '@/lib/server/sanctions-snapshot'

export const runtime = 'nodejs'

export async function POST() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  const plan = session.user.plan ?? 'free'
  if (plan === 'free') {
    return NextResponse.json({ error: 'Starter plan required.' }, { status: 403 })
  }

  const { rows: trades } = await db.query<{
    id: string
    seller_name: string
    vessel_name: string
    vessel_imo: string | null
    last_seller_sanctioned: boolean
    last_vessel_sanctioned: boolean
    last_psc_detentions: number | null
    last_overall_risk: string
    last_complete_screening: TradeScreeningAttempt | null
    last_screening_attempt: TradeScreeningAttempt | null
  }>(
    `SELECT id, seller_name, vessel_name, vessel_imo,
            last_seller_sanctioned, last_vessel_sanctioned, last_psc_detentions,
            last_overall_risk, last_screening_attempt, last_complete_screening
     FROM watched_trades
     WHERE user_id = $1`,
    [session.user.id]
  )

  let alertsCreated = 0

  for (const trade of trades) {
    const alerts: Array<{ alert_type: string; detail: string }> = []
    const initialSnapshot = await getSanctionsSnapshot()

    // 鈹€鈹€ Sanctions re-check 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
    const sellerDomain = trade.last_screening_attempt?.sellerDomain ?? trade.last_complete_screening?.sellerDomain
    const [sellerSanction, vesselSanction, related, industry] = await Promise.all([
      checkSanctions(trade.seller_name),
      checkSanctions(trade.vessel_name, trade.vessel_imo, 'vessel'),
      refreshRelatedPartyScreening(trade.seller_name),
      checkFraudAlerts(trade.seller_name, sellerDomain),
    ])
    const sanctionsSnapshot = await finishSanctionsSnapshot(initialSnapshot)
    if (sanctionsSnapshot.status !== 'current') {
      related.check.status = 'incomplete'
      related.check.issues.push(`Required sanctions snapshot is ${sanctionsSnapshot.status}.`)
    }
    const issues = [...related.check.issues]
    if (industry.incomplete) issues.push('Industry check incomplete.')
    if (industry.truncated) issues.push('Industry name matches truncated. Narrow the seller name.')
    const prior = trade.last_screening_attempt
    const snapshot = publicResult(industry)
    const change = industryChange(snapshot, prior, trade.last_complete_screening)
    if (change) alerts.push({ alert_type: 'industry_notice', detail: change.detail })
    const reportedDomain = industry.status === 'domain_match'
    if (sellerSanction.status === 'degraded') issues.push('Seller sanctions check incomplete.')
    if (vesselSanction.status === 'degraded') issues.push('Vessel sanctions check incomplete.')
    const priorMatches = trade.last_screening_attempt?.relatedPartyCheck?.potentialMatches ?? []
    for (const detail of related.check.potentialMatches.filter(match => !priorMatches.includes(match))) {
      alerts.push({ alert_type: 'related_party_risk', detail })
    }

    if (sellerSanction.listed && !(prior?.observedSellerListed ?? trade.last_seller_sanctioned)) {
      alerts.push({
        alert_type: 'sanction_exposure',
        detail: `Seller "${trade.seller_name}" is now listed on sanctions - status has changed since this trade was saved.`,
      })
    }

    if (vesselSanction.listed && !(prior?.observedVesselListed ?? trade.last_vessel_sanctioned)) {
      alerts.push({
        alert_type: 'sanction_exposure',
        detail: `Vessel "${trade.vessel_name}" is now listed on sanctions - status has changed since this trade was saved.`,
      })
    }

    // 鈹€鈹€ PSC detention re-check (vessels with IMO only) 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
    let livePscDetentions: number | null = null
    if (trade.vessel_imo) {
      const psc = await getPscSummary(trade.vessel_imo).catch(() => null)
      livePscDetentions = psc?.detentions ?? null
      if (livePscDetentions == null) issues.push('PSC detention check incomplete.')

      if (
        livePscDetentions != null &&
        trade.last_psc_detentions != null &&
        livePscDetentions > (prior?.observedDetentions ?? trade.last_psc_detentions)
      ) {
        const newDetentions = livePscDetentions - (prior?.observedDetentions ?? trade.last_psc_detentions)
        alerts.push({
          alert_type: 'psc_detention',
          detail: `Vessel "${trade.vessel_name}" (IMO ${trade.vessel_imo}) has ${newDetentions} new PSC detention(s) since this trade was saved. Total: ${livePscDetentions}.`,
        })
      }
    }

    // 鈹€鈹€ Derive new overall risk (simplified: sanctions-only escalation) 鈹€鈹€鈹€鈹€鈹€
    const RISK_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 }
    let newRisk = trade.last_overall_risk
    if (reportedDomain || sellerSanction.listed || vesselSanction.listed) {
      newRisk = 'critical'
    } else if (industry.flagged || sellerSanction.potentialMatch || vesselSanction.potentialMatch || related.flags.length || (livePscDetentions != null && livePscDetentions > (trade.last_psc_detentions ?? 0))) {
      // PSC detention escalates to at least high
      if ((RISK_ORDER[newRisk] ?? 3) > RISK_ORDER['high']) newRisk = 'high'
    }

    if (
      newRisk !== prior?.observedRisk && newRisk !== trade.last_overall_risk &&
      (RISK_ORDER[newRisk] ?? 3) < (RISK_ORDER[trade.last_overall_risk] ?? 3)
    ) {
      alerts.push({
        alert_type: 'risk_escalation',
        detail: `Overall risk for trade "${trade.seller_name} / ${trade.vessel_name}" escalated from ${trade.last_overall_risk.toUpperCase()} to ${newRisk.toUpperCase()}.`,
      })
    }

    const hasSanctionMatch = sellerSanction.listed || vesselSanction.listed
    // A refresh only reassesses industry notices, sanctions, related parties and PSC.
    const previous = trade.last_complete_screening ?? trade.last_screening_attempt
    const retainedAssessment = previous?.retainedAssessment ?? {
      verdict: previous?.verdict === 'block' ? 'block' as const : 'review' as const,
      reasons: ['Original risk evidence is not recorded. Run a full trade check to reassess.'],
    }
    const nameMatchSources = [
      ...(reportedDomain ? [`Submitted domain ${displayHost(sellerDomain ?? "")} matches a reported website.`]
        : industry.flagged ? ['Industry notice name match or conflicting evidence. Verify identity.'] : []),
      ...(sellerSanction.potentialMatch ? sellerSanction.sources.map(source => `Seller name resembles an entry in ${source}.`) : []),
      ...(vesselSanction.potentialMatch ? vesselSanction.sources.map(source => `Vessel name resembles an entry in ${source}.`) : []),
    ]
    const review = issues.length > 0 || related.flags.length > 0 || nameMatchSources.length > 0
      || retainedAssessment.verdict === 'review' || (livePscDetentions ?? 0) > 0
    const attempt: TradeScreeningAttempt = {
      checkedAt: new Date().toISOString(), relatedPartyCheck: related.check, issues, sanctionsSnapshot,
      retainedAssessment, nameMatchSources, sellerDomain,
      industry: snapshot, industryChange: change ?? prior?.industryChange,
      observedRisk: newRisk, observedDetentions: livePscDetentions ?? prior?.observedDetentions,
      observedSellerListed: sellerSanction.status === 'degraded' ? prior?.observedSellerListed : sellerSanction.listed,
      observedVesselListed: vesselSanction.status === 'degraded' ? prior?.observedVesselListed : vesselSanction.listed,
      verdict: reportedDomain || hasSanctionMatch || retainedAssessment.verdict === 'block' ? 'block' : review ? 'review' : 'safe',
    }
    const { rowCount } = await db.query(
      `WITH updated AS (
         UPDATE watched_trades SET
           last_seller_sanctioned = CASE WHEN $1 THEN $2 ELSE last_seller_sanctioned END,
           last_vessel_sanctioned = CASE WHEN $1 THEN $3 ELSE last_vessel_sanctioned END,
           last_psc_detentions = CASE WHEN $1 THEN COALESCE($4, last_psc_detentions) ELSE last_psc_detentions END,
           last_overall_risk = CASE WHEN $1 THEN $5 ELSE last_overall_risk END,
           last_checked_at = CASE WHEN $1 THEN NOW() ELSE last_checked_at END,
           last_screening_attempt = $6,
           last_complete_screening = CASE WHEN $1 THEN $6 ELSE last_complete_screening END
         WHERE id = $7 AND user_id = $8 AND last_screening_attempt IS NOT DISTINCT FROM $9::JSONB
         RETURNING id
       )
       INSERT INTO watched_trade_alerts (user_id, watched_trade_id, alert_type, detail)
       SELECT $8, updated.id, alert.alert_type, alert.detail
       FROM updated CROSS JOIN jsonb_to_recordset($10::JSONB) AS alert(alert_type TEXT, detail TEXT)`,
      [issues.length === 0, sellerSanction.listed, vesselSanction.listed, livePscDetentions,
        newRisk, attempt, trade.id, session.user.id, trade.last_screening_attempt, JSON.stringify(alerts)],
    )
    alertsCreated += rowCount ?? 0
  }

  return NextResponse.json({ checked: trades.length, alertsCreated })
}


