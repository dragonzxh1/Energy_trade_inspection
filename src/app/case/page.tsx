import Link from 'next/link'
import { listSeoContent, countSeoContent, getSeoStats, listCaseQuestions } from '@/lib/server/seo-repository'

export const revalidate = 3600

export const metadata = {
  alternates: { canonical: '/case' },
  title: 'Energy Trade Cases',
  description: 'Explore oil trade evidence, cargo documents, vessel identities and sanctions actions with links to original records.',
}

function formatCurrency(amount: number | null): string {
  if (amount === null) return '—'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount)
}

export default async function CaseListPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const params = await searchParams
  const term = typeof params.q === 'string' ? params.q.replaceAll('\0', '').trim().slice(0,120) : ''
  const group = params.group === 'decisions' || params.group === 'ships' || params.group === 'gas' ? params.group : undefined
  const year = typeof params.year === 'string' && /^\d{4}$/.test(params.year) ? Number(params.year) : undefined
  const riskType = typeof params.risk_type === 'string' ? params.risk_type.replaceAll('\0', '').trim().slice(0,120) || undefined : undefined
  const orderBy = params.order === 'amount_usd' ? 'amount_usd' : 'year'
  const orderDir = params.dir === 'ASC' ? 'ASC' : 'DESC'
  const page = typeof params.page === 'string' && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1
  const perPage = 20
  const showTopics = page === 1 && !group && !term && !riskType && !year
  function link(changes: Record<string,string>) {
    const query = new URLSearchParams({ order:orderBy, dir:orderDir, year:year ? String(year) : '', risk_type:riskType || '', q:term, group:group || '', ...changes })
    for (const k of ['year','risk_type','q','group']) if (!query.get(k)) query.delete(k)
    return '/case?' + query
  }

  const [cases, total, stats, questions] = await Promise.all([
    listSeoContent({ type: 'case_study', published: true, internal_only: false, year, risk_type: riskType, case_query: term, case_group: group, orderBy, orderDir, limit: perPage, offset: (page - 1) * perPage }),
    countSeoContent({ type: 'case_study', published: true, internal_only: false, year, risk_type: riskType, case_query: term, case_group: group }),
    getSeoStats(),
    showTopics ? listCaseQuestions() : [],
  ])

  const totalPages = Math.ceil(total / perPage)
  const pageLinks = [...new Set([1,page-2,page-1,page,page+1,page+2,totalPages])]
    .filter(p => p >= 1 && p <= totalPages).sort((a,b) => a - b)

  return (
    <div style={{ fontFamily: 'var(--font-sans, system-ui, sans-serif)', maxWidth: 'var(--max-width)', margin: '0 auto', padding: 'var(--space-6) var(--space-4)' }}>
      <Link href="/guides">Oil trade tools and sources</Link> · <Link href="/guides/how-we-verify">Screening methodology →</Link>
      <h1 style={{ color: 'var(--text-primary)', marginBottom: 'var(--space-2)', fontSize: '24px', fontWeight: 600 }}>
        Energy Trade Cases
      </h1>
      <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: 'var(--space-6)' }}>
        {stats.totalCases} public {stats.totalCases === 1 ? 'record' : 'records'}. Search court decisions, enforcement notices, historic vessel listings and gas trade authorizations. A gas permit sets the scope of a trade. It provides no proof of delivery or wrongdoing.
      </p>

      <nav aria-label="Filter cases" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        <Link href="/case">Reset</Link>
        <form method="get" action="/case" style={{ flex: '1 1 600px', minWidth: 0, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', maxWidth: '100%' }}>
          <input aria-label="Search cases" type="search" name="q" key={'q-'+term} defaultValue={term}
            placeholder="Company, IMO, order or keyword" maxLength={120}
            style={{ flex: '1 1 280px', fontSize: 16, maxWidth: '100%', minWidth: 0, boxSizing: 'border-box', padding: '9px 12px', color: 'var(--text-primary)', background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6 }} />
          <select aria-label="Record type" name="group" key={'group-'+group} defaultValue={group || ''} style={{ maxWidth: '100%', padding: 8, color: 'var(--text-primary)', background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6 }}>
            <option value="">All records</option>
            <option value="decisions">Cases and enforcement</option>
            <option value="ships">Vessel list history</option>
            <option value="gas">Gas trade authorizations</option>
          </select>
          <input type="hidden" name="dir" value={orderDir} />
          <select aria-label="Risk category" name="risk_type" key={riskType} defaultValue={riskType} style={{ maxWidth: '100%', padding: 8, color: 'var(--text-primary)', background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6 }}>
            <option value="">All risks</option>
            {Object.entries(stats.byRiskType).map(([tag,count]) => <option key={tag} value={tag}>{tag} ({count})</option>)}
          </select>
          <select aria-label="Year" name="year" key={year} defaultValue={year} style={{ padding: 8, color: 'var(--text-primary)', background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6 }}>
            <option value="">All years</option>
            {Object.keys(stats.byYear).reverse().map(y => <option key={y}>{y}</option>)}
          </select>
          <select aria-label="Sort cases" name="order" key={orderBy} defaultValue={orderBy} style={{ padding: 8, color: 'var(--text-primary)', background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 6 }}>
            <option value="year">Newest year</option>
            <option value="amount_usd">Highest amount</option>
          </select>
          <button type="submit" style={{ background: 'var(--accent-primary)', color: 'var(--text-on-accent)', borderRadius: 6, padding: '8px 16px' }}>Apply</button>
        </form>
      </nav>

      {questions.length > 0 && (
        <section aria-label="Energy trade questions" style={{ marginBottom: 28 }}>
          <h2 style={{ fontSize: 18, marginBottom: 12 }}>Common energy trade questions</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(285px, 100%), 1fr))', gap: 12 }}>
            {questions.map(({topic,slug,question}) => (
              <div key={topic} style={{ padding: '12px 16px', borderLeft: '2px solid var(--accent-primary)', background: 'var(--bg-surface)' }}>
                <Link href={link({risk_type:topic})} style={{ display: 'block', color: 'var(--text-secondary)', fontSize: 12, marginBottom: 4 }}>{topic}</Link>
                <Link href={'/case/'+slug+'#question-1'} style={{ color: 'var(--text-primary)', fontSize: 15, lineHeight: 1.5 }}>{question}</Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {showTopics && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 'var(--space-3)', marginBottom: 'var(--space-6)' }}>
          {Object.entries(stats.byYear).sort((a, b) => Number(b[0]) - Number(a[0])).slice(0, 6).map(([y, c]) => (
            <Link key={y} href={link({ year:y })} style={{ textDecoration: 'none' }}>
              <div style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '8px', padding: 'var(--space-3)', border: '1px solid var(--border-subtle)', textAlign: 'center' }}>
                <p style={{ fontSize: '18px', fontWeight: 600, color: 'var(--text-primary)' }}>{c}</p>
                <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{y}</p>
              </div>
            </Link>
          ))}
        </div>
      )}
      <p style={{ marginBottom: 12, overflowWrap: 'anywhere' }}>{total} matching {total === 1 ? 'record' : 'records'}{term && ' containing “' + term + '”'}{riskType && ' for ' + riskType}</p>

      {cases.length === 0 && <p style={{ marginBottom: 16 }}>
        Try a registered name, a seven-digit IMO or an order number. <Link href="/case">Clear filters</Link>
      </p>}

      {/* Case cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {cases.map((c) => (
          <article key={c.slug}>
          <Link href={`/case/${c.slug}`} style={{ textDecoration: 'none' }}>
            <div style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '10px', padding: 'var(--space-4)', border: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-4)' }}>
              <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', backgroundColor: 'var(--bg-elevated)', padding: '1px 8px', borderRadius: '4px' }}>{c.year}</span>
                  <span style={{ fontSize: '11px', color: 'var(--accent-amber)', backgroundColor: 'rgba(251,191,36,0.1)', padding: '1px 8px', borderRadius: '4px' }}>{c.content_subtype || c.source_kind}</span>
                  {c.region && <small>{c.region}</small>}
                </div>
                <h3 style={{ color: 'var(--text-primary)', fontSize: '15px', fontWeight: 500, marginBottom: 'var(--space-1)' }}>{c.title}</h3>
                <div style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
                  {c.risk_types.slice(0, 4).map((rt) => (
                    <span key={rt} style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{rt}</span>
                  ))}
                </div>
              </div>
              {c.amount_usd != null && <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <p style={{ fontSize: '18px', fontWeight: 600, color: c.amount_usd ? 'var(--status-listed)' : 'var(--text-muted)' }}>
                  {formatCurrency(c.amount_usd)}
                </p>
              </div>}
            </div>
          </Link>
          {c.faq?.some(f=>f.fact_index !== undefined) && (
            <ul style={{ padding: '12px 24px', lineHeight: 1.65, fontSize: 14 }}>
              {c.faq.map((f,i)=>f.fact_index !== undefined && (
                <li key={i}><Link href={'/case/' + c.slug + '#question-' + (i+1)}>{f.question}</Link></li>
              ))}
            </ul>
          )}
          </article>
        ))}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <nav aria-label="Case pages" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 'var(--space-6)' }}>
          {pageLinks.map((p, index) => (
            <span key={p} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {index > 0 && p - pageLinks[index - 1] > 1 && <span aria-hidden="true">…</span>}
              <Link aria-current={page === p ? 'page' : undefined} href={link({ page:String(p) })}
                rel={p === page+1 ? 'next' : p === page-1 ? 'prev' : undefined}
                style={{ padding: '9px 11px', backgroundColor: page === p ? 'var(--accent-primary)' : 'var(--bg-elevated)', color: page === p ? 'var(--text-on-accent)' : 'var(--text-secondary)', borderRadius: 6, textDecoration: 'none', fontSize: 14 }}>
                {p}
              </Link>
            </span>
          ))}
        </nav>
      )}
      <section style={{ marginTop: 32, borderTop: '1px solid var(--border-subtle)', paddingTop: 20, lineHeight: 1.7 }}>
        <h2 style={{ fontSize: 19 }}>Industry warnings and verification guides</h2>
        <p>These advisories describe patterns. They are separate from the case count above.</p>
        <ul style={{ paddingLeft: 20 }}>
          <li><Link href="/guides/refinery-email-impersonation">Does this refinery mandate look genuine?</Link>{' '}
            <a href="https://www.kmg.kz/en/sales-petroleum/">KazMunayGas warning about false offers</a></li>
          <li><Link href="/check/tank-storage-blacklist">How do I check a tank storage website?</Link>{' '}
            <a href="https://www.portofrotterdam.com/en/news-and-press-releases/port-rotterdam-authority-and-votob-take-new-step-combating-tank-storage">Port of Rotterdam on storage spoofing</a></li>
          <li><Link href="/guides/fake-bill-of-lading">How do I verify an oil cargo bill of lading?</Link>{' '}
            <a href="https://iccwbo.org/news-publications/news/imb-investigates-false-bills-of-lading/">ICC maritime document warning</a></li>
        </ul>
      </section>
    </div>
  )
}
