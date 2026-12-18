import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { getSanctionsSnapshot } from '@/lib/server/sanctions-snapshot'
import { auth } from '@/auth'
import { consumeQuota, verificationRequired } from '@/lib/server/quota'
import VerifyProfileEmail from '@/components/entity/VerifyProfileEmail'
import { checkPublicNotices, publicResult } from '@/lib/server/fraud-check'
import { inputHost, displayHost, looksLikeContact } from '@/lib/verification'
import { normalizeEntityName } from '@/lib/server/normalize'
import { NoticeEvidence, BrowseNotices } from '@/components/notices/NoticeEvidence'
import DomainIntelPanel from '@/components/entity/DomainIntelPanel'
import type { Metadata } from 'next'
import Link from 'next/link'
import Header from '@/components/layout/Header'
import SearchBox from '@/components/search/SearchBox'
import SearchFiltersPanel from '@/components/search/SearchFiltersPanel'
import type { SearchResult } from '@/lib/types'
import { searchEntities, similarCompanyNamesForHost, getBrowseEntities, searchSanctionsEntries, type BrowseRow, type SanctionHit, type BrowseResult } from '@/lib/server/repository'
import { checkDomain, type DomainCheckResult } from '@/lib/server/domain-check'

interface PageProps {
  searchParams: Promise<{ q?: string; type?: string; sort?: string; mode?: string; f?: string }>
}

// Search results are dynamic, so ISR is disabled.
export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const params = await searchParams
  return {
    title: 'Browse Database — Energy Trade Inspection',
    alternates: { canonical: '/search' },
    ...(Object.keys(params).length ? { robots: { index: false, follow: false } } : {}),
  }
}

// ── Domain detection ──────────────────────────────────────────────────────────

async function TechnicalSignals({ domain, email }: { domain: string, email: boolean }) {
  if (email) {
    const session = await auth()
    if (session?.user?.plan && session.user.plan!=='free') return <DomainIntelPanel domain={domain} />
  }
  const result = await runDomainCheck(domain)
  return <>
    {email && <p>MX, SPF and DMARC describe mail infrastructure, not mailbox ownership.
      {' '}<Link href="/pricing">Compare plans</Link> · <Link href={'/sign-in?callbackUrl='+encodeURIComponent('/search?mode=email&q='+domain)}>Sign in for email DNS checks</Link></p>}
    {result ? <DomainCheckCard result={result} /> : <p>Technical lookup incomplete. Industry notices are shown separately.</p>}
  </>
}

/**
 * Run domain check with a 3-second timeout.
 * WHOIS results are cached (48h TTL), so hits are fast after the first query.
 * If slow or error, returns null (card is simply not shown).
 */
async function runDomainCheck(domain: string): Promise<DomainCheckResult | null> {
  try {
    return await Promise.race([
      checkDomain(domain),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3_000)),
    ])
  } catch {
    return null
  }
}

// ── Domain risk card ──────────────────────────────────────────────────────────

const SEVERITY_COLOR: Record<string, string> = {
  critical: 'var(--status-listed)',
  high:     'var(--risk-high)',
  medium:   'var(--accent-amber)',
  low:      'var(--status-clear)',
}

function DomainCheckCard({ result }: { result: DomainCheckResult }) {
  const color = SEVERITY_COLOR[result.severity] ?? '#22c55e'
  const hasSpoofing = result.spoofingMatches.length > 0
  const best = result.spoofingMatches[0]

  return (
    <div
      style={{
        padding: 'var(--space-4) var(--space-5)',
        backgroundColor: result.flagged ? `${color}12` : 'var(--bg-elevated)',
        border: `1px solid ${result.flagged ? `${color}50` : 'var(--border-solid)'}`,
        borderRadius: '8px',
        marginBottom: 'var(--space-5)',
      }}
      role="alert"
      aria-label="Technical signals only"
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: result.flagged ? 'var(--space-3)' : 0 }}>
        <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>
          Registration & similarity only
        </span>
        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)' }}>
          {displayHost(result.domain)}
        </span>
        <span style={{
          fontSize: '10px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase',
          backgroundColor: result.flagged ? color : 'var(--bg-elevated)', color: result.flagged ? 'var(--text-on-accent)' : 'var(--text-secondary)', borderRadius: '4px', padding: '2px 7px',
        }}>
          {result.flagged ? result.severity : 'Technical signals'}
        </span>
      </div>

      {/* Findings */}
      {result.flagged && (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '5px' }}>
          {/* Spoofing match shown first */}
          {hasSpoofing && best && (
            <li style={{ display: 'flex', gap: '8px', alignItems: 'baseline' }}>
              <span style={{ color, flexShrink: 0, fontWeight: 600, fontSize: '13px' }}>!</span>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: '18px' }}>
                Resembles{' '}
                <strong style={{ color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)' }}>
                  {best.legitimateDomain}
                </strong>
                {' '}({best.legitimateCompany}) — {Math.round(best.similarityScore * 100)}% similarity
              </span>
            </li>
          )}
          {/* WHOIS signals */}
          {result.evidence
            .filter((e) => !hasSpoofing || !e.startsWith('Domain'))
            .map((e, i) => (
              <li key={i} style={{ display: 'flex', gap: '8px', alignItems: 'baseline' }}>
                <span style={{ color, flexShrink: 0, fontSize: '13px' }}>•</span>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '18px' }}>{e}</span>
              </li>
            ))
          }
        </ul>
      )}

      {!result.flagged && (
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
          {result.whois?.ageDays == null ? 'Registration data incomplete. No similar domain found in the comparison set.' : 'No additional technical signals detected. This does not clear industry warnings.'}
        </p>
      )}
    </div>
  )
}

// ── Data fetchers ─────────────────────────────────────────────────────────────

async function SimilarCompanyNames({ host }: { host: string }) {
  const candidates = await similarCompanyNamesForHost(host).catch(() => null)
  if (!candidates) return <p>Company name comparison unavailable. Check the registered name separately.</p>
  if (!candidates.length) return null
  return <details style={{marginTop:20, overflowWrap:'anywhere'}} data-company-names>
    <summary style={{cursor:'pointer'}}>Similar company names ({candidates.length})</summary>
    <p>These profiles have similar spelling. This does not establish website ownership or link anyone to a warning.</p>
    <ul>{candidates.map(row=><li key={row.slug}>
      <Link prefetch={false} href={'/company/'+encodeURIComponent(row.slug)}>{row.name} →</Link>
    </li>)}</ul>
  </details>
}

async function search(query: string, type?: string): Promise<SearchResult[]> {
  if (!query || query.length < 2) return []
  try {
    return await searchEntities(query, type)
  } catch {
    return []
  }
}

async function searchSanctions(query: string) {
  try {
    const [hits,snapshot] = await Promise.all([searchSanctionsEntries(query),getSanctionsSnapshot()])
    return { hits, status:snapshot.status }
  } catch {
    return { hits:[], status:'unavailable' }
  }
}

async function getBrowseList(type?: string): Promise<BrowseResult> {
  try {
    return await getBrowseEntities(type)
  } catch {
    return { rows: [], total: 0 }
  }
}

// ── Sanctions hits section ────────────────────────────────────────────────────

function SanctionHitsSection({ hits }: { hits: SanctionHit[] }) {
  return (
    <div style={{ marginBottom: 'var(--space-6)' }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 'var(--space-3)',
        marginBottom: 'var(--space-4)',
      }}>
        <span style={{
          fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em',
          textTransform: 'uppercase', color: 'var(--status-listed)',
          backgroundColor: 'rgba(239,68,68,0.1)', borderRadius: '4px',
          padding: '2px 8px',
        }}>
          Sanctions candidates
        </span>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          {hits[0]?.matchedImo ? 'IMO ' + hits[0].matchedImo + ' appears in a record.' : 'Name similarity only.'}
          {' '}Confirm identifiers and current authority records.
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {hits.map((hit) => (
          <div key={hit.id} style={{
            padding: 'var(--space-4) var(--space-5)',
            backgroundColor: 'rgba(239,68,68,0.05)',
            border: '1px solid rgba(239,68,68,0.25)',
            borderRadius: '8px',
            display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
            gap: 'var(--space-4)',
          }}>
            <div style={{ minWidth: 0 }}>
              <p style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)', marginBottom: '4px' }}>
                {hit.name}
              </p>
              {hit.sanctions && (
                <p style={{ fontSize: '12px', color: 'var(--status-listed)', marginBottom: '2px' }}>
                  {hit.sanctions.split(';').slice(0, 2).join(' · ')}
                </p>
              )}
              <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {hit.schema}
                {hit.countries && ` · ${hit.countries.split(';').slice(0, 3).join(', ')}`}
                {hit.dataset && ` · ${hit.dataset.split(';')[0]}`}
              </p>
            </div>
            <details style={{maxWidth:'48%',fontSize:13,overflowWrap:'anywhere'}}>
              <summary style={{cursor:'pointer'}}>Review candidate</summary>
              <p>Record · {hit.id}</p>
              <p>{hit.dataset || 'Dataset unavailable'}</p>
              <p>{hit.countries || 'Country unavailable'} · {hit.sanctions || 'List details unavailable'}</p>
              <p>Compare legal identifiers or IMO before attribution.</p>
              <a href={'https://www.opensanctions.org/entities/'+encodeURIComponent(hit.id)+'/'} rel="noreferrer" target="_blank">Source record ↗</a>
            </details>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── No results state ──────────────────────────────────────────────────────────

function NoResultsState({ query, type }: { query: string; type: string }) {
  return (
    <div style={{
      padding: 'var(--space-10)',
      textAlign: 'center',
      backgroundColor: 'var(--bg-surface)',
      borderRadius: '10px',
      border: '1px solid var(--border-subtle)',
    }}>
      <p style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-primary)', marginBottom: 'var(--space-3)' }}>
        No entities found
      </p>
      <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: '20px', marginBottom: 'var(--space-5)' }}>
        Try a company name, registration number (e.g. 202012345A), or IMO number (e.g. 9412847).
      </p>
      <Link
        href="/screen"
        style={{
          display: 'inline-block',
          fontSize: '13px', fontWeight: 600,
          color: '#fff',
          backgroundColor: 'var(--accent-primary)',
          borderRadius: '8px',
          padding: '8px 20px',
          textDecoration: 'none',
        }}
      >
        Upload a document for screening →
      </Link>
      {type && type !== 'all' && (
        <div style={{ marginTop: 'var(--space-4)' }}>
          <Link
            href={`/search?q=${encodeURIComponent(query)}&f=1`}
            style={{ color: 'var(--accent-primary)', fontSize: '13px' }}
          >
            Search all entity types →
          </Link>
        </div>
      )}
    </div>
  )
}

const TYPE_LABELS: Record<string, string> = {
  all:      'All',
  company:  'Companies',
  vessel:   'Vessels',
  terminal: 'Terminals',
}

type TypeTab = 'all' | 'company' | 'vessel' | 'terminal'

function TypeFilterTabs({ current, query }: { current: string; query: string }) {
  const qParam = query ? `&q=${encodeURIComponent(query)}` : ''
  return (
    <div
      style={{
        display: 'flex',
        gap: 'var(--space-2)',
        marginBottom: 'var(--space-6)',
        flexWrap: 'wrap',
      }}
      role="tablist"
      aria-label="Filter by entity type"
    >
      {(['all', 'company', 'vessel', 'terminal'] as TypeTab[]).map((t) => {
        const isActive = current === t || (t === 'all' && !current)
        const href = t === 'all'
          ? `/search?f=1${qParam}`
          : `/search?type=${t}&f=1${qParam}`
        return (
          <Link
            key={t}
            href={href}
            role="tab"
            aria-selected={isActive}
            style={{
              fontSize: '13px',
              fontWeight: isActive ? 600 : 400,
              padding: '5px 14px',
              borderRadius: '6px',
              textDecoration: 'none',
              backgroundColor: isActive ? 'var(--accent-primary)' : 'var(--bg-elevated)',
              color: isActive ? '#fff' : 'var(--text-muted)',
              border: '1px solid',
              borderColor: isActive ? 'var(--accent-primary)' : 'var(--border-subtle)',
              transition: 'all 0.15s ease',
            }}
          >
            {TYPE_LABELS[t]}
          </Link>
        )
      })}
    </div>
  )
}

function normalizeToSearchResult(row: BrowseRow): SearchResult {
  return {
    id:               row.id,
    type:             row.entity_type,
    name:             row.name,
    country:          row.country,
    jurisdictionFlag: row.jurisdiction_flag,
    sanctionStatus:   row.sanction_status as SearchResult['sanctionStatus'],
    authenticityScore: row.authenticity_score,
    riskLevel:        row.risk_level as SearchResult['riskLevel'],
    slug:             row.slug ?? undefined,
    imo:              row.imo ?? undefined,
    vesselType:       row.vessel_type ?? undefined,
    registrationNumber: row.registration_number ?? undefined,
  }
}

function SearchQuotaExceeded({ resetDate }: { resetDate: string }) {
  const reset = new Date(resetDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
  return (
    <>
      <Header />
      <main style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'var(--space-8) var(--space-4)' }}>
        <div style={{ maxWidth: '420px', textAlign: 'center' }}>
          <p style={{ fontSize: '32px', marginBottom: 'var(--space-5)' }}>!</p>
          <h1 style={{ color: 'var(--text-primary)', fontSize: '18px', fontWeight: 600, marginBottom: 'var(--space-3)' }}>
            Monthly query limit reached
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '22px', marginBottom: 'var(--space-6)' }}>
            Your monthly query quota is used up. It resets on {reset}. Upgrade for more queries.
          </p>
          <Link
            href="/pricing"
            style={{
              display: 'inline-block',
              backgroundColor: 'var(--accent-primary)', color: 'var(--text-on-accent)',
              padding: 'var(--space-3) var(--space-6)', borderRadius: '8px',
              fontSize: '14px', fontWeight: 500, textDecoration: 'none',
            }}
          >
            Upgrade plan
          </Link>
        </div>
      </main>
    </>
  )
}

export default async function SearchPage({ searchParams }: PageProps) {
  const params = await searchParams
  const raw = typeof params.q === 'string' ? params.q.trim() : ''
  const detectedDomain = inputHost(raw)
  const type = ['company','vessel','terminal'].includes(String(params.type)) ? params.type : undefined
  const filter = type ?? 'all'
  const contact = looksLikeContact(raw)
  const query = detectedDomain ?? (contact ? '' : raw.slice(0,512))
  const hasQuery = query.length >= 2
  const email = params.mode === 'email' || (raw.includes('@') && !/[/?#]/.test(raw))
  const domainMode = email || params.mode === 'domain'
  const invalidHost = !detectedDomain && !!raw && (domainMode || contact)
  const nameSearch = hasQuery && !detectedDomain && !invalidHost

  // A query requires a signed-in account so that it counts against the monthly quota.
  const session = await auth()
  if (!session?.user) {
    const backParams = new URLSearchParams()
    if (raw) backParams.set('q', raw)
    if (type) backParams.set('type', type)
    if (domainMode) backParams.set('mode', email ? 'email' : 'domain')
    redirect('/sign-in?callbackUrl=' + encodeURIComponent('/search' + (backParams.size ? '?' + backParams.toString() : '')))
  }
  if (nameSearch || detectedDomain) {
    // Switching the entity-type tab keeps the same query; it does not cost another lookup.
    if (params.f !== '1') {
      const quota = await consumeQuota(session.user.id, session.user.plan ?? 'free', undefined, query || undefined)
      if (quota.verificationRequired) return <VerifyProfileEmail />
      if (quota.blocked) return <SearchQuotaExceeded resetDate={quota.resetDate} />
    } else if (await verificationRequired(session.user.id)) {
      return <VerifyProfileEmail />
    }
  } else if (await verificationRequired(session.user.id)) {
    return <VerifyProfileEmail />
  }

  const [searchResults, browseResult, industry, sanctionHits] = await Promise.all([
    nameSearch ? search(query,type) : [],
    raw || domainMode ? { rows: [], total: 0 } as BrowseResult : getBrowseList(type),
    detectedDomain ? checkPublicNotices('',detectedDomain) :
      nameSearch && !/^\d+$/.test(query) && normalizeEntityName(query,true).length>=3 ? checkPublicNotices(query) : null,
    nameSearch && query.length>=3 ? searchSanctions(query) : null,
  ])

  const returnParams = new URLSearchParams()
  if (query && !invalidHost) returnParams.set('q', query)
  if (type) returnParams.set('type',type)
  if (domainMode) returnParams.set('mode',email ? 'email' : 'domain')
  const items = searchResults
  const browseList = browseResult.rows
  const browseTotal = browseResult.total

  return (
    <>
      <Header loginReturn={'/search'+(returnParams.size ? '?'+returnParams : '')} />
      <main
        style={{
          maxWidth: 'var(--max-width)',
          margin: '0 auto',
          padding: 'var(--space-8) var(--space-4)',
        }}
      >
        {/* Search bar */}
        <div style={{ maxWidth: '640px', marginBottom: 'var(--space-6)' }}>
          <SearchBox key={query+String(params.mode)} />
        </div>

        <BrowseNotices />
        {invalidHost ? <p role="alert">Enter a valid domain or email address. Only the domain is checked.</p> :
        detectedDomain ? <>
          <h1 style={{fontSize:23,overflowWrap:'anywhere'}}>Domain check · {displayHost(detectedDomain)}</h1>
          <p>Only the full host is checked. This check does not verify a mailbox, payment authority, URL path or legal identity.</p>
          {industry && <NoticeEvidence result={publicResult(industry)} />}
          <Suspense key={detectedDomain + String(email)} fallback={<p>Checking technical signals…</p>}>
            <TechnicalSignals domain={detectedDomain} email={email} />
          </Suspense>
          {!email && <Suspense key={'names-'+detectedDomain} fallback={null}>
            <SimilarCompanyNames host={detectedDomain} />
          </Suspense>}
        </> : <>
          {industry && <NoticeEvidence result={publicResult(industry)} />}
          {domainMode && !raw ? <p>{email
            ? 'Enter an email or domain. Only the domain is sent. Email DNS details require a paid plan.'
            : 'Enter a website domain to check industry notices, registration and look-alike signals.'}</p> : <>
          <TypeFilterTabs current={filter} query={query} />
          {sanctionHits && sanctionHits.status !== 'current' && <p role="status">
            Sanctions snapshot {sanctionHits.status}. Confirm current listings with the issuing authorities.
          </p>}
          {!!sanctionHits?.hits.length && <SanctionHitsSection hits={sanctionHits.hits} />}
          {hasQuery ? (
            items.length === 0 ? <NoResultsState query={query} type={filter} /> :
              <SearchFiltersPanel results={items} query={query} entityType={filter} />
          ) : (
            <>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginBottom: 'var(--space-5)' }}>
                Showing top {browseList.length} of <strong>{browseTotal.toLocaleString()}</strong> entities{type && ' · '+TYPE_LABELS[type]}
                {' '}— sorted by risk level · search above to find specific entities
              </p>
              <SearchFiltersPanel results={browseList.map(normalizeToSearchResult)} query="" entityType={filter} />
            </>
          )}
          </>}
        </>}
      </main>
    </>
  )
}


