import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import Header from '@/components/layout/Header'
import RefreshButton from '@/components/watchlist/RefreshButton'
import { NoticeEvidence, NoticeLinks } from '@/components/notices/NoticeEvidence'
import { displayHost, utcStamp } from '@/lib/verification'
import WatchedTradesRefreshButton from '@/components/watchlist/WatchedTradesRefreshButton'
import { relatedPartyStatusLabel, sanctionsSnapshotLabel } from '@/lib/trade-check-status'
import { auth } from '@/auth'
import {
  dismissWatchlistAlert,
  getWatchlistPageData,
  removeWatchedTrade,
  removeWatchlistItem,
  type WatchlistAlertRow as AlertRow,
  type WatchlistItemRow as WatchlistRow,
  type WatchedTradeRow,
} from '@/lib/server/watchlist'

export const metadata: Metadata = {
  title: 'Watchlist — Energy Trade Inspection',
}

// ── Types ────────────────────────────────────────────────────────────────────────────────────────────────────────────

// ── Constants ────────────────────────────────────────────────────────────────────────────────────────────────────────

const STATUS_COLOR: Record<string, string> = {
  listed:     '#ef4444',
  not_listed: '#22c55e',
  unknown:    'var(--text-faint)',
}

const STATUS_LABEL: Record<string, string> = {
  listed:     'Listed',
  not_listed: 'Not Listed',
  unknown:    'Unknown',
}

const secondaryBtn: React.CSSProperties = {
  background: 'var(--bg-elevated)',
  color: 'var(--text-muted)',
  border: '1px solid var(--border-solid)',
  borderRadius: '8px',
  padding: '6px 14px',
  fontSize: '13px',
  fontFamily: 'inherit',
  cursor: 'pointer',
  transition: 'all 0.15s ease',
}

// ── Server actions ────────────────────────────────────────────────────────────────────────────────────────────────────

async function removeFromWatchlist(id: string) {
  'use server'
  const session = await auth()
  if (!session?.user || !['professional','enterprise'].includes(session.user.plan ?? '')) return
  await removeWatchlistItem(session.user.id, id)
}

async function dismissAlert(alertId: string) {
  'use server'
  const session = await auth()
  if (!session?.user || !['professional','enterprise'].includes(session.user.plan ?? '')) return
  await dismissWatchlistAlert(session.user.id, alertId)
}

async function removeWatchedTradeAction(tradeId: string) {
  'use server'
  const s = await auth()
  if (!s?.user || (s.user.plan ?? 'free') === 'free') return
  await removeWatchedTrade(s.user.id, tradeId)
}

// ── Helper: entity URL ────────────────────────────────────────────────────────────────────────────────────────────────

function entityHref(type: string, key: string): string {
  if (type === 'company')  return `/company/${key}`
  if (type === 'terminal') return `/terminal/${key}`
  return `/vessel/${key}`
}

// ── Sub-components ────────────────────────────────────────────────────────────────────────────────────────────────────

function AlertsSection({ alerts }: { alerts: AlertRow[] }) {
  if (alerts.length === 0) return null

  return (
    <div
      style={{
        marginBottom: 'var(--space-6)',
        backgroundColor: 'rgba(249,115,22,0.06)',
        border: '1px solid rgba(249,115,22,0.25)',
        borderRadius: '12px',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-3)',
          padding: 'var(--space-4) var(--space-5)',
          borderBottom: '1px solid rgba(249,115,22,0.2)',
        }}
      >
        <span style={{ fontSize: '16px' }}>!</span>
        <p style={{ color: '#f97316', fontSize: '13px', fontWeight: 600 }}>
          {alerts.length} unread {alerts.length === 1 ? 'alert' : 'alerts'}
        </p>
      </div>

      {/* Alert rows */}
      {alerts.map((alert, idx) => {
        const isLast = idx === alerts.length - 1
        const dismissAction = dismissAlert.bind(null, alert.id)
        const href = entityHref(alert.entity_type, alert.entity_key)

        return (
          <div
            key={alert.id}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 'var(--space-4)',
              padding: 'var(--space-4) var(--space-5)',
              borderBottom: isLast ? 'none' : '1px solid rgba(249,115,22,0.12)',
            }}
          >
            <div>
              <p style={{ color: 'var(--text-primary)', fontSize: '13px', fontWeight: 500, marginBottom: '3px' }}>
                <Link
                  href={href}
                  style={{ color: 'var(--text-primary)', textDecoration: 'none' }}
                >
                  {alert.entity_name}
                </Link>
                <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>
                  {' '}status changed
                </span>
              </p>
              <p style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
                <span style={{ color: STATUS_COLOR[alert.old_value ?? ''] ?? 'var(--text-faint)' }}>
                  {STATUS_LABEL[alert.old_value ?? ''] ?? alert.old_value ?? '-'}
                </span>
              {' →'}
                <span
                  style={{
                    color: STATUS_COLOR[alert.new_value ?? ''] ?? 'var(--text-faint)',
                    fontWeight: 600,
                  }}
                >
                  {STATUS_LABEL[alert.new_value ?? ''] ?? alert.new_value ?? '-'}
                </span>
              {' · '}
                {new Date(alert.created_at).toLocaleDateString('en-US', {
                  month: 'short', day: 'numeric',
                })}
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexShrink: 0 }}>
              <Link
                href={href}
                style={{
                  fontSize: '12px', color: 'var(--accent-primary)',
                  textDecoration: 'none', fontWeight: 500,
                }}
              >
                View
              </Link>
              <form action={dismissAction}>
                <button
                  type="submit"
                  className="wl-btn"
                  style={secondaryBtn}
                >
                  Dismiss
                </button>
              </form>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export default async function WatchlistPage() {
  const session = await auth()
  if (!session?.user) redirect('/sign-in')

  const plan     = session.user.plan ?? 'free'
  const canWatch = plan === 'professional' || plan === 'enterprise'

  if (!canWatch && plan !== 'starter') {
    return (
      <>
        <Header />
        <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'var(--space-8) var(--space-4)' }}>
          <div style={{ maxWidth: '400px', textAlign: 'center' }}>
          <p style={{ fontSize: '32px', marginBottom: 'var(--space-5)' }}>👀</p>
            <h2 style={{ color: 'var(--text-primary)', fontSize: '18px', fontWeight: 600, marginBottom: 'var(--space-3)' }}>
              Monitoring plans
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '22px', marginBottom: 'var(--space-6)' }}>
              Starter includes trade monitoring with industry notices. Professional
              and Enterprise also monitor entity sanctions changes.
            </p>
            <Link
              href="/pricing"
              className="btn-primary"
              style={{
                display: 'inline-block',
                padding: 'var(--space-3) var(--space-6)', borderRadius: '8px',
                fontSize: '14px', fontWeight: 600, textDecoration: 'none',
              }}
            >
              Upgrade to Professional
            </Link>
          </div>
        </div>
      </>
    )
  }

  const { items: rows, alerts: alertRows, trades: tradeRows, lastCheckedAt } =
    await getWatchlistPageData(session.user.id, canWatch)

  return (
    <>
      <Header />
      <style>{`
        @media (max-width: 700px) {
          .wl-trade-header { display: none !important; }
          .wl-trade-row { grid-template-columns: minmax(0,1fr) minmax(0,1fr) !important; gap: 12px; overflow-wrap: anywhere; }
        }
        .wl-row:hover { background: rgba(255,255,255,0.02) !important; }
        .wl-btn:hover { background: #26262e !important; transform: translateY(-1px); }
      `}</style>

      <div style={{ maxWidth: 'var(--max-width)', margin: '0 auto', padding: 'var(--space-10) var(--space-4)' }}>
        {canWatch ? <>
        {/* Page header */}
        <div
          style={{
            display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
            flexWrap: 'wrap', gap: 'var(--space-4)',
            marginBottom: 'var(--space-6)',
          }}
        >
          <div>
            <h1 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-1)' }}>
              Watchlist
            </h1>
            <p style={{ color: 'var(--text-muted)', fontSize: '13px' }}>
              {rows.length} {rows.length === 1 ? 'entity' : 'entities'} monitored
              {alertRows.length > 0 && (
                <span style={{ color: '#f97316', fontWeight: 600 }}>
                {' · '}{alertRows.length} unread {alertRows.length === 1 ? 'alert' : 'alerts'}
                </span>
              )}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
            <RefreshButton lastCheckedAt={lastCheckedAt} entityCount={rows.length} />
            <Link
              href="/"
              style={{
                fontSize: '13px', color: 'var(--accent-primary)',
                textDecoration: 'none', fontWeight: 500,
              }}
            >
              + Add entities
            </Link>
          </div>
        </div>

        {/* Unread alerts */}
        <AlertsSection alerts={alertRows} />

        {rows.length === 0 ? (
          /* Empty state */
          <div style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-solid)',
                        borderRadius: '12px',
                        padding: 'var(--space-12)',
            textAlign: 'center',
          }}>
            <p style={{ fontSize: '32px', marginBottom: 'var(--space-4)' }}>👀</p>
            <p style={{ color: 'var(--text-primary)', fontSize: '15px', fontWeight: 500, marginBottom: 'var(--space-2)' }}>
              No entities on your watchlist yet
            </p>
            <p style={{ color: 'var(--text-muted)', fontSize: '13px', lineHeight: '20px', maxWidth: '320px', margin: '0 auto var(--space-6)' }}>
              Open any company, vessel, or terminal page and click &ldquo;Add to Watchlist&rdquo; to monitor it for sanction changes.
            </p>
            <Link
              href="/"
              className="btn-primary"
              style={{
                display: 'inline-block',
                padding: 'var(--space-2) var(--space-5)', borderRadius: '8px',
                fontSize: '13px', fontWeight: 600, textDecoration: 'none',
              }}
            >
              Search entities
            </Link>
          </div>
        ) : (
          /* Watchlist table */
          <div style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-solid)',
                        borderRadius: '12px',
                        overflow: 'hidden',
          }}>
            {/* Column headers */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: '1fr 80px 130px 80px 70px',
              padding: 'var(--space-3) var(--space-5)',
              borderBottom: '1px solid var(--border-solid)',
              backgroundColor: '#1e1e24',
            }}>
              {['Entity', 'Type', 'Status', 'Added', ''].map((h) => (
                <span key={h} style={{
                  color: 'var(--text-faint)', fontSize: '11px',
                  fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase',
                }}>
                  {h}
                </span>
              ))}
            </div>

            {rows.map((item, idx) => {
              const href = entityHref(item.entity_type, item.entity_key)
              const isLast = idx === rows.length - 1
              const removeAction = removeFromWatchlist.bind(null, item.id)
              const statusChanged = item.current_sanction_status !== item.sanction_status
              const statusColor = STATUS_COLOR[item.current_sanction_status] ?? 'var(--text-faint)'

              return (
                <div
                  key={item.id}
                  className="wl-row"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 80px 130px 80px 70px',
                    padding: 'var(--space-4) var(--space-5)',
                    borderBottom: isLast ? 'none' : '1px solid var(--border-solid)',
                    alignItems: 'center',
                    transition: 'background 0.1s ease',
                    backgroundColor: statusChanged
                      ? 'rgba(249,115,22,0.04)'
                      : undefined,
                  }}
                >
                  {/* Name */}
                  <Link
                    href={href}
                    style={{
                      color: 'var(--text-primary)', fontSize: '14px',
                      fontWeight: 500, textDecoration: 'none',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}
                  >
                    {item.entity_name}
                  </Link>

                  {/* Type */}
                  <span style={{
                    color: 'var(--text-muted)', fontSize: '12px',
                    textTransform: 'capitalize',
                  }}>
                    {item.entity_type}
                  </span>

                  {/* Current sanction status — pill */}
                  <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{
                      fontSize: '11px', fontWeight: 600, letterSpacing: '0.04em',
                      textTransform: 'uppercase' as const,
                      color: statusColor,
                      backgroundColor: `${statusColor}18`,
                      border: `1px solid ${statusColor}44`,
                      borderRadius: '4px',
                      padding: '2px 7px',
                    }}>
                      {STATUS_LABEL[item.current_sanction_status] ?? 'Unknown'}
                    </span>
                    {statusChanged && (
                      <span
                        title={`Changed from ${STATUS_LABEL[item.sanction_status] ?? item.sanction_status}`}
                        style={{ fontSize: '10px', color: '#f97316', fontWeight: 600 }}
                      >
                    ⚠                      </span>
                    )}
                  </span>

                  {/* Added date */}
                  <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
                    {new Date(item.added_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  </span>

                  {/* Remove */}
                  <form action={removeAction}>
                    <button
                      type="submit"
                      className="wl-btn"
                      style={secondaryBtn}
                    >
                      Remove
                    </button>
                  </form>
                </div>
              )
            })}
          </div>
        )}

        <p style={{ marginTop: 'var(--space-5)', color: 'var(--text-muted)', fontSize: '12px', textAlign: 'center' }}>
          Status is compared against live data in our database. Click &ldquo;Refresh status&rdquo; to check for changes.
        </p>

        </> : <h1 style={{fontSize:20}}>Trade watchlist</h1>}

        {/* ── Watched Trades ──────────────────────────────────────────────────────────────────────────────────────── */}
        <div style={{ marginTop: 'var(--space-10)' }}>
          <div style={{
            display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
            flexWrap: 'wrap', gap: 'var(--space-4)', marginBottom: 'var(--space-4)',
          }}>
            <div>
              <h2 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-1)' }}>
                Watched Trades
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px' }}>
                {tradeRows.length} trade{tradeRows.length !== 1 ? 's' : ''} monitored · Refresh checks seller industry notices,
                sanctions, related parties and vessel detentions. Entity watches track sanctions changes only.
              </p>
            </div>
            {tradeRows.length > 0 && (
              <WatchedTradesRefreshButton />
            )}
          </div>

          {tradeRows.length === 0 ? (
            <div style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-solid)',
                            borderRadius: '12px',
                            padding: 'var(--space-8)',
              textAlign: 'center',
            }}>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px', lineHeight: '20px' }}>
                No trades watched yet. Run a <Link href="/trade" style={{ color: 'var(--accent-primary)', textDecoration: 'none' }}>trade check</Link> and click &ldquo;Watch trade&rdquo; to monitor it.
              </p>
            </div>
          ) : (
            <div style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-solid)',
                            borderRadius: '12px',
                            overflow: 'hidden',
            }}>
              {/* Column headers */}
              <div className="wl-trade-header" style={{
                display: 'grid', gridTemplateColumns: '1fr 1fr 90px 100px 80px 70px',
                padding: 'var(--space-3) var(--space-5)',
                borderBottom: '1px solid var(--border-solid)',
                backgroundColor: '#1e1e24',
              }}>
                {['Seller', 'Vessel', 'Risk', 'Flags', 'Saved', ''].map(h => (
                  <span key={h} style={{
                    color: 'var(--text-faint)', fontSize: '11px',
                    fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase',
                  }}>{h}</span>
                ))}
              </div>

              {tradeRows.map((t, idx) => {
                const isLast = idx === tradeRows.length - 1
                const alerts = parseInt(t.unread_alerts, 10)
                const TRADE_RISK_COLOR: Record<string, string> = {
                  critical: '#ef4444', high: '#f97316', medium: '#eab308', low: '#22c55e',
                }
                const removeAction = removeWatchedTradeAction.bind(null, t.id)
                const attempt = t.last_screening_attempt
                const change = attempt?.industryChange
                const tradeRiskColor = TRADE_RISK_COLOR[t.last_overall_risk] ?? 'var(--text-faint)'
                return (
                  <div
                    key={t.id}
                    className="wl-row wl-trade-row"
                    style={{
                      display: 'grid', gridTemplateColumns: '1fr 1fr 90px 100px 80px 70px',
                      padding: 'var(--space-4) var(--space-5)',
                      borderBottom: isLast ? 'none' : '1px solid var(--border-solid)',
                      alignItems: 'center',
                      transition: 'background 0.1s ease',
                      backgroundColor: alerts > 0 ? 'rgba(249,115,22,0.04)' : undefined,
                    }}
                  >
                    {/* Seller */}
                    <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.seller_name}
                      {alerts > 0 && (
                        <span style={{ marginLeft: '6px', fontSize: '10px', color: 'var(--risk-high)', fontWeight: 600 }}>
                ⚠ {alerts}
                        </span>
                      )}
                    </span>
                    {/* Vessel */}
                    <span style={{ fontSize: '13px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.vessel_name}
                      {t.vessel_imo && (
                        <span style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--text-faint)', fontFamily: 'monospace' }}>
                          {t.vessel_imo}
                        </span>
                      )}
                    </span>
                    {/* Risk — pill */}
                    <span style={{
                      fontSize: '11px', fontWeight: 600, letterSpacing: '0.04em',
                      textTransform: 'uppercase' as const,
                      color: tradeRiskColor,
                      backgroundColor: `${tradeRiskColor}18`,
                      border: `1px solid ${tradeRiskColor}44`,
                      borderRadius: '4px',
                      padding: '2px 7px',
                      display: 'inline-block',
                    }}>
                      {t.last_overall_risk.toUpperCase()}
                    </span>
                    {/* Flags */}
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {t.last_flag_count} flag{t.last_flag_count !== 1 ? 's' : ''}
                      <br />{relatedPartyStatusLabel(t.last_screening_attempt?.relatedPartyCheck)}
                      {t.last_screening_attempt && <>
                        <br />{t.last_screening_attempt.verdict?.toUpperCase() ?? 'Not recorded'}{t.last_screening_attempt.checkedAt && ` · ${new Date(t.last_screening_attempt.checkedAt).toLocaleString()}`}
                        <br />{sanctionsSnapshotLabel(t.last_screening_attempt.sanctionsSnapshot)}
                        {t.last_screening_attempt.nameMatchSources?.map(source => <span key={source}><br />{source}</span>)}
                        {t.last_screening_attempt.relatedPartyCheck?.potentialMatches?.map(match => <span key={match}><br />{match}</span>)}
                        {t.last_screening_attempt.retainedAssessment?.reasons?.map(reason => <span key={reason}><br />{reason}</span>)}
                      </>}
                      {t.last_screening_attempt?.issues?.length ? (
                        <><br />{t.last_screening_attempt.verdict === 'block' ? 'Block' : 'Review required'}
                        <br />{t.last_screening_attempt.issues.join(' ')}
                        {t.last_complete_screening ? (
                          <><br />Last complete {t.last_complete_screening.verdict?.toUpperCase() ?? 'Not recorded'}{t.last_complete_screening.checkedAt && ` · ${new Date(t.last_complete_screening.checkedAt).toLocaleString()}`}</>
                        ) : t.last_checked_at && (
                          <><br />Last saved check {new Date(t.last_checked_at).toLocaleString()}</>
                        )}
                        </>
                      ) : null}
                    </span>
                    {/* Saved date */}
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {new Date(t.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </span>
                    {/* Remove */}
                    <form action={removeAction}>
                      <button
                        type="submit"
                        className="wl-btn"
                        style={secondaryBtn}
                      >
                        Remove
                      </button>
                    </form>
                    <div style={{gridColumn:'1 / -1', minWidth:0, fontSize:13, overflowWrap:'anywhere'}}>
                      {change && <p>Last industry change · {utcStamp(change.checkedAt)} · {change.detail}</p>}
                      <details>
                        <summary style={{cursor:'pointer'}}>Seller industry evidence · {attempt?.sellerDomain
                          ? displayHost(attempt.sellerDomain) : 'Name only, no submitted domain'}</summary>
                        {attempt?.industry ? <NoticeEvidence result={attempt.industry} /> : <p>No industry snapshot recorded. Refresh this trade.</p>}
                        {!!change?.previous?.length && <>
                          <strong>Previously matched records</strong><NoticeLinks records={change.previous} />
                        </>}
                        {!!attempt?.issues?.length && t.last_complete_screening?.industry && <>
                          <p>Last complete assessment · {utcStamp(t.last_complete_screening.checkedAt)}</p>
                          <NoticeEvidence result={t.last_complete_screening.industry} />
                        </>}
                      </details>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <p style={{ marginTop: 'var(--space-4)', color: 'var(--text-muted)', fontSize: '12px', textAlign: 'center' }}>
            Refresh checks sanctions, related parties, seller industry notices and PSC detentions. Run a full trade check to update other evidence.
          </p>
        </div>
      </div>
    </>
  )
}



