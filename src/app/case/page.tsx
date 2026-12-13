import Link from 'next/link'
import { listSeoContent, countSeoContent, getSeoStats } from '@/lib/server/seo-repository'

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
  const year = typeof params.year === 'string' && /^\d{4}$/.test(params.year) ? Number(params.year) : undefined
  const riskType = typeof params.risk_type === 'string' ? params.risk_type : undefined
  const orderBy = params.order === 'amount_usd' ? 'amount_usd' : 'year'
  const orderDir = params.dir === 'ASC' ? 'ASC' : 'DESC'
  const page = typeof params.page === 'string' && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1
  const perPage = 20
  function link(changes: Record<string,string>) {
    const query = new URLSearchParams({ order:orderBy, dir:orderDir, year:year ? String(year) : '', risk_type:riskType || '', ...changes })
    for (const k of ['year','risk_type']) if (!query.get(k)) query.delete(k)
    return '/case?' + query
  }

  const [cases, total, stats] = await Promise.all([
    listSeoContent({ type: 'case_study', published: true, internal_only: false, year, risk_type: riskType, orderBy, orderDir, limit: perPage, offset: (page - 1) * perPage }),
    countSeoContent({ type: 'case_study', published: true, internal_only: false, year, risk_type: riskType }),
    getSeoStats(),
  ])

  const totalPages = Math.ceil(total / perPage)

  return (
    <div style={{ maxWidth: 'var(--max-width)', margin: '0 auto', padding: 'var(--space-6) var(--space-4)' }}>
      <Link href="/guides/how-we-verify">Screening methodology →</Link>
      <h1 style={{ color: 'var(--text-primary)', marginBottom: 'var(--space-2)', fontSize: '24px', fontWeight: 600 }}>
        Energy Trade Cases
      </h1>
      <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: 'var(--space-6)' }}>
        {stats.totalCases} public records. Follow each source to distinguish allegations, court findings and historical sanctions actions.
      </p>

      {/* Stats bar */}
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

      <nav aria-label="Filter cases" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        <Link href="/case">Reset</Link>
        <form method="get" action="/case" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', maxWidth: '100%' }}>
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
      <p style={{ marginBottom: 12 }}>{total} matching records{riskType && ' for ' + riskType}</p>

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
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 'var(--space-2)', marginTop: 'var(--space-6)' }}>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
            <Link key={p} href={link({ page:String(p) })} style={{ padding: 'var(--space-2) var(--space-3)', backgroundColor: page === p ? 'var(--accent-primary)' : 'var(--bg-elevated)', color: page === p ? 'var(--text-on-accent)' : 'var(--text-secondary)', borderRadius: '6px', textDecoration: 'none', fontSize: '13px' }}>
              {p}
            </Link>
          ))}
        </div>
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
