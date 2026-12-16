/**
 * GET  /api/watchlist/trades lists watched trade patterns for the current user.
 * POST /api/watchlist/trades saves a watch once. Only explicit removal can clear its history.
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
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }
  const sellerName  = String(body.sellerName  ?? '').trim()
  const vesselName  = String(body.vesselName  ?? '').trim()
  const vesselImo   = body.vesselImo   ? String(body.vesselImo).trim()   : null
  const loadingPort = body.loadingPort ? String(body.loadingPort).trim() : null
  const tradeDate   = body.tradeDate   ? String(body.tradeDate).trim()   : null
  if (!sellerName || sellerName.length < 2) {
    return NextResponse.json({ error: 'sellerName is required.' }, { status: 400 })
  }
  if (!vesselName || vesselName.length < 2) {
    return NextResponse.json({ error: 'vesselName is required.' }, { status: 400 })
  }

  let attempt: TradeScreeningAttempt | null = null
  let result: TradeCheckResult | undefined
  if ('tradeSessionId' in body) {
    if (typeof body.tradeSessionId !== 'string' || !/^[a-z0-9-]{1,100}$/i.test(body.tradeSessionId)) {
      return NextResponse.json({ error: 'Invalid report reference.' }, { status:400 })
    }
    const { rows:[row] } = await db.query<{result_json: TradeCheckResult}>(
      'SELECT result_json FROM trade_sessions WHERE id::text = $1 AND user_id = $2', [body.tradeSessionId,session.user.id])
    result = row?.result_json
    if (!result) return NextResponse.json({ error:'Report not found.' }, { status:404 })
    if (!result.relatedPartyCheck?.status || result.input?.seller !== sellerName ||
        result.input?.vessel !== vesselName || (result.vessel?.imo ?? null) !== vesselImo) {
      return NextResponse.json({ error:'Run the trade check again before monitoring this pair.' }, { status:400 })
    }
    const issues = [...(result.relatedPartyCheck.issues ?? [])]
    if (result.sanctionDegraded && issues.length === 0) issues.push('Sanctions check incomplete.')
    if (result.flags.some(f => f.code === 'FRAUD_CHECK_INCOMPLETE')) issues.push('Industry check incomplete.')
    if (result.industry?.truncated) issues.push('Industry name matches truncated. Narrow the seller name.')
    const industry = result.flags.filter(f => ['FRAUD_REVIEW', 'KNOWN_FRAUD_ALERT'].includes(f.code))
    const { sellerDomain } = result.input
    const retained = result.flags.filter(flag => !['SANCTION_EXPOSURE', 'SANCTION_NAME_MATCH', 'RELATED_PARTY_RISK',
      'FRAUD_REVIEW', 'FRAUD_CHECK_INCOMPLETE', ...(sellerDomain ? ['KNOWN_FRAUD_ALERT'] : [])].includes(flag.code))
    attempt = { industry: result.industry, sellerDomain, nameMatchSources: industry.map(f => f.reason),
      retainedAssessment: { verdict: deriveVerdict(retained), reasons: retained.filter(flag => ['critical', 'high'].includes(flag.severity)).map(flag => flag.reason) },
      checkedAt: result.checkedAt, relatedPartyCheck: result.relatedPartyCheck, issues,
      verdict: result.verdict, sanctionsSnapshot: result.sanctionsSnapshot }
  }
  const complete = attempt && attempt.issues.length === 0 ? attempt : null
  const saved = await db.query(
    `INSERT INTO watched_trades
       (user_id, seller_name, vessel_name, vessel_imo, loading_port, trade_date,
        last_overall_risk, last_flag_count, last_seller_sanctioned, last_vessel_sanctioned,
        last_psc_detentions, last_screening_attempt, last_complete_screening, last_checked_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (user_id, seller_name, vessel_name) DO NOTHING`,
    [
      session.user.id, sellerName, vesselName, vesselImo,
      result ? result.input.loadingPort : loadingPort, result ? result.input.date : tradeDate,
      result?.overallRisk ?? 'medium', result?.flags.length ?? 0, result?.seller.sanctionStatus === 'listed',
      result?.vessel.sanctionStatus === 'listed', result?.vessel.psc?.detentions ?? null,
      attempt, complete, complete?.checkedAt ?? null,
    ]
  )

  // The existing seller/vessel pair may monitor a different domain or IMO.
  // Never replace its evidence or alerts implicitly when an old report is opened.
  return NextResponse.json({ watching:true, existing:saved.rowCount===0 })
}


