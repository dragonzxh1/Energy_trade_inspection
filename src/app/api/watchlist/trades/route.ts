/**
 * GET  /api/watchlist/trades lists watched trade patterns for the current user.
 * POST /api/watchlist/trades saves or toggles off a trade pattern watch.
 *
 * Access: Starter+ plan users only (Professional plan required for entity watchlist,
 * but trade watches are available from Starter since they're tied to the trade check).
 */

import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { db } from '@/lib/server/db'
import type { TradeScreeningAttempt } from '@/lib/trade-check-status'
import { deriveVerdict } from '@/lib/server/trade-rules'
import type { TradeCheckResult } from '@/lib/server/trade-service'

export const runtime = 'nodejs'

// 鈹€鈹€ GET 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

export async function GET() {
  const session = (await auth())!

  const plan = session.user.plan ?? 'free'
  if (plan === 'free') {
    return NextResponse.json({ error: 'Starter plan required.' }, { status: 403 })
  }

  const [{ rows: trades }, { rows: alerts }] = await Promise.all([
    db.query(
      `SELECT id, seller_name, vessel_name, vessel_imo, loading_port, trade_date,
              last_overall_risk, last_flag_count,
              last_seller_sanctioned, last_vessel_sanctioned, last_psc_detentions,
              last_checked_at, last_screening_attempt, last_complete_screening, created_at
       FROM watched_trades
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [session.user.id]
    ),
    db.query<{ watched_trade_id: string; count: string }>(
      `SELECT watched_trade_id, COUNT(*) AS count
       FROM watched_trade_alerts
       WHERE user_id = $1 AND read_at IS NULL
       GROUP BY watched_trade_id`,
      [session.user.id]
    ),
  ])

  const alertCountById = Object.fromEntries(
    alerts.map(r => [r.watched_trade_id, parseInt(r.count, 10)])
  )

  const items = trades.map(t => ({
    ...t,
    unreadAlerts: alertCountById[t.id] ?? 0,
  }))

  return NextResponse.json({ items })
}

// 鈹€鈹€ POST 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

export async function POST(req: NextRequest) {
  const session = (await auth())!

  const plan = session.user.plan ?? 'free'
  if (plan === 'free') {
    return NextResponse.json({ error: 'Starter plan required.' }, { status: 403 })
  }

  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const sellerName  = String(body.sellerName  ?? '').trim()
  const vesselName  = String(body.vesselName  ?? '').trim()
  const vesselImo   = body.vesselImo   ? String(body.vesselImo).trim()   : null
  const loadingPort = body.loadingPort ? String(body.loadingPort).trim() : null
  const tradeDate   = body.tradeDate   ? String(body.tradeDate).trim()   : null
  const lastOverallRisk      = String(body.lastOverallRisk ?? 'low')
  const lastFlagCount        = Number(body.lastFlagCount ?? 0)
  const lastSellerSanctioned = Boolean(body.lastSellerSanctioned)
  const lastVesselSanctioned = Boolean(body.lastVesselSanctioned)
  const lastPscDetentions    = body.lastPscDetentions != null ? Number(body.lastPscDetentions) : null

  if (!sellerName || sellerName.length < 2) {
    return NextResponse.json({ error: 'sellerName is required.' }, { status: 400 })
  }
  if (!vesselName || vesselName.length < 2) {
    return NextResponse.json({ error: 'vesselName is required.' }, { status: 400 })
  }

  // Toggle: if already watching, remove it
  const { rows: existing } = await db.query<{ id: string }>(
    `SELECT id FROM watched_trades WHERE user_id = $1 AND seller_name = $2 AND vessel_name = $3`,
    [session.user.id, sellerName, vesselName]
  )

  if (existing.length > 0) {
    await db.query(
      `DELETE FROM watched_trades WHERE id = $1`,
      [existing[0].id]
    )
    return NextResponse.json({ watching: false })
  }

  let attempt: TradeScreeningAttempt | null = null
  if (typeof body.tradeSessionId === 'string') {
    const { rows: [row] } = await db.query<{ result_json: TradeCheckResult }>(
      `SELECT result_json FROM trade_sessions WHERE id = $1 AND user_id = $2`, [body.tradeSessionId, session.user.id],
    )
    const result = row?.result_json
    if (result?.relatedPartyCheck?.status && result.input.seller === sellerName && result.input.vessel === vesselName && (result.vessel.imo ?? null) === vesselImo) {
      const issues = [...(result.relatedPartyCheck.issues ?? [])]
      if (result.sanctionDegraded && issues.length === 0) issues.push('Sanctions check incomplete.')
      if (result.flags.some(f => f.code === 'FRAUD_CHECK_INCOMPLETE')) issues.push('Industry check incomplete.')
      if (result.industry?.truncated) issues.push('Industry name matches truncated. Narrow the seller name.')
      const industry = result.flags.filter(f => ['FRAUD_REVIEW', 'KNOWN_FRAUD_ALERT'].includes(f.code))
      const retained = result.flags.filter(flag => !['SANCTION_EXPOSURE', 'SANCTION_NAME_MATCH', 'RELATED_PARTY_RISK',
        'FRAUD_REVIEW', 'FRAUD_CHECK_INCOMPLETE', ...(result.input.sellerDomain ? ['KNOWN_FRAUD_ALERT'] : [])].includes(flag.code))
      attempt = { industry: result.industry, sellerDomain: result.input.sellerDomain, nameMatchSources: industry.map(f => f.reason),
        retainedAssessment: { verdict: deriveVerdict(retained), reasons: retained.filter(flag => ['critical', 'high'].includes(flag.severity)).map(flag => flag.reason) },
        checkedAt: result.checkedAt, relatedPartyCheck: result.relatedPartyCheck, issues,
        verdict: result.verdict, sanctionsSnapshot: result.sanctionsSnapshot }
    }
  }
  const complete = attempt && attempt.issues.length === 0 ? attempt : null
  await db.query(
    `INSERT INTO watched_trades
       (user_id, seller_name, vessel_name, vessel_imo, loading_port, trade_date,
        last_overall_risk, last_flag_count, last_seller_sanctioned, last_vessel_sanctioned,
        last_psc_detentions, last_screening_attempt, last_complete_screening, last_checked_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      session.user.id, sellerName, vesselName, vesselImo, loadingPort, tradeDate,
      lastOverallRisk, lastFlagCount, lastSellerSanctioned, lastVesselSanctioned,
      lastPscDetentions,
      attempt, complete, complete?.checkedAt ?? null,
    ]
  )

  return NextResponse.json({ watching: true })
}


