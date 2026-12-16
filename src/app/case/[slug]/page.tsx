import { guides } from '@/lib/guides'
import CourtRecordLink from '@/components/guides/CourtRecordLink'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { type SeoFaqItem, getSeoContentBySlug, incrementPageViews } from '@/lib/server/seo-repository'
import { cache } from 'react'
import { site, jsonLd } from '@/lib/public-site'

interface PageProps {
  params: Promise<{ slug: string }>
}

export const dynamic = 'force-dynamic'

const publicCase = cache(async (slug: string) => {
  const content = await getSeoContentBySlug(slug)
  if (!content?.published || content.internal_only || content.content_type !== 'case_study') notFound()
  return content
})

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const content = await publicCase((await params).slug)
  return {
    title: content.title,
    alternates: { canonical: site + '/case/' + encodeURIComponent(content.slug) },
    description: content.meta_description ?? content.title + ' — ETI Verify energy trade case.',
  }
}

function formatCurrency(amount: number | null): string {
  if (amount === null) return 'Not disclosed'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount)
}

function KeyFactCard({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '10px', padding: 'var(--space-4)', border: '1px solid var(--border-subtle)', textAlign: 'center' }}>
      <p style={{ color: 'var(--text-muted)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 'var(--space-2)' }}>{label}</p>
      <p style={{ color: highlight ? 'var(--status-listed)' : 'var(--text-primary)', fontSize: highlight ? '24px' : '16px', fontWeight: 600 }}>{value}</p>
    </div>
  )
}

function RiskTag({ tag }: { tag: string }) {
  return (
    <Link href={`/case?risk_type=${encodeURIComponent(tag)}`} style={{ display: 'inline-block', padding: '4px 12px', backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderRadius: '20px', fontSize: '12px', color: 'var(--text-secondary)', textDecoration: 'none', marginRight: '8px', marginBottom: '8px' }}>
      {tag}
    </Link>
  )
}

export default async function CasePage({ params }: PageProps) {
  const { slug } = await params
  const content = await publicCase(slug)

  // Fire-and-forget page view increment
  try {
    incrementPageViews(slug).catch(() => {})
  } catch {
    // ignore
  }

  const sources = content.source_urls.map(value => {
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password ? url : null
    } catch {
      return null
    }
  })
  const references = sources.flatMap(url => url ? [url.href] : [])
  // Keep the original array positions. Removing a blank legacy row must never retarget an answer.
  const facts = content.verified_facts
  const canonical = site + '/case/' + encodeURIComponent(slug)
  function evidenceNumbers(q: SeoFaqItem) {
    if (typeof q.fact_index !== 'number') return []
    if (q.support_indexes !== undefined && !Array.isArray(q.support_indexes)) return []
    const indexes = [q.fact_index, ...(q.support_indexes ?? [])]
    const valid = indexes.every(n => {
      const f = facts[n]
      return Number.isInteger(n) && typeof f?.fact === 'string' && f.fact.trim()
        && Number.isInteger(f.source_index) && sources[f.source_index ?? -1]
    })
    return valid ? [...new Set(indexes)] : []
  }
  const relatedGuides = guides.filter(g => content.faq?.some(q => q.guide?.path === g.path && evidenceNumbers(q).length))
  const questions = (content.faq ?? []).flatMap((q,i) => {
    const links = evidenceNumbers(q).map(n=>sources[facts[n].source_index ?? -1]?.href)
    if (!links.length || links.some(link=>!link)) return []
    const distinct = [...new Set(links)]
    const citation = distinct.length===1 ? distinct[0] : distinct
    return [{
      '@type': 'Question', name: q.question, url: canonical + '#question-' + (i+1),
      acceptedAnswer: { '@type': 'Answer', text: q.answer, citation },
    }]
  })

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd({
        '@context': 'https://schema.org', '@type': 'Article', headline: content.title,
        mainEntityOfPage: canonical, hasPart: questions.length ? questions : undefined,
        author: { '@type': 'Organization', name: 'ETI Verify', url: site },
        description: content.meta_description ?? content.title, keywords: content.risk_types,
        citation: references, dateModified: content.updated_at,
      }) }} />

      <div style={{ fontFamily: 'var(--font-sans, system-ui, sans-serif)', maxWidth: 'var(--max-width)', margin: '0 auto', padding: 'var(--space-6) var(--space-4)' }}>
        {/* Breadcrumb */}
        <nav style={{ marginBottom: 'var(--space-4)', fontSize: '12px', color: 'var(--text-muted)' }}>
          <Link href="/" style={{ color: 'var(--accent-primary)', textDecoration: 'none' }}>Home</Link>
          {' / '}
          <Link href="/case" style={{ color: 'var(--accent-primary)', textDecoration: 'none' }}>Cases</Link>
          {' / '}
          <span style={{ color: 'var(--text-secondary)' }}>{content.title}</span>
        </nav>
        <Link href="/guides/how-we-verify">How we distinguish industry warnings from sanctions →</Link>

        {/* Hero */}
        <div style={{ marginBottom: 'var(--space-6)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', alignItems: 'center' }}>
            {content.year && <span style={{ fontSize: '12px', color: 'var(--text-muted)', backgroundColor: 'var(--bg-elevated)', padding: '2px 10px', borderRadius: '4px' }}>{content.year}</span>}
            {content.source_kind && <span style={{ fontSize: '12px', color: 'var(--accent-amber)', backgroundColor: 'rgba(251,191,36,0.1)', padding: '2px 10px', borderRadius: '4px' }}>{content.content_subtype || content.source_kind}</span>}
            {content.region && <span>{content.region}</span>}
            {content.industry_focus && <span style={{ fontSize: '12px', color: 'var(--accent-primary)', backgroundColor: 'rgba(59,130,246,0.1)', padding: '2px 10px', borderRadius: '4px' }}>{content.industry_focus}</span>}
          </div>
          <h1 style={{ color: 'var(--text-primary)', marginBottom: 'var(--space-3)', fontSize: '28px', fontWeight: 600 }}>{content.title}</h1>
          {content.narrative && <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '24px', maxWidth: '700px' }}>{content.narrative}</p>}
        </div>

        {/* Key Facts */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 'var(--space-3)', marginBottom: 'var(--space-6)' }}>
          {content.amount_usd != null && <KeyFactCard label="Reported amount" value={formatCurrency(content.amount_usd)} highlight />}
          <KeyFactCard label="Year" value={String(content.year ?? '—')} />
          <KeyFactCard label="Sources" value={String(references.length)} />
          <KeyFactCard label="Names mentioned" value={content.entities.length.toString()} />
        </div>

        {/* Verified Facts */}
        {facts.length > 0 && (
          <div style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '10px', padding: 'var(--space-5)', border: '1px solid var(--border-subtle)', marginBottom: 'var(--space-6)' }}>
            <h2 style={{ color: 'var(--text-muted)', fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 'var(--space-4)' }}>Evidence and findings</h2>
            <ol style={{ paddingLeft: 'var(--space-5)', color: 'var(--text-secondary)', fontSize: '13px', lineHeight: '22px' }}>
              {facts.map((fact, i) => {
                if (typeof fact?.fact !== 'string' || !fact.fact.trim()) return null
                const index = fact.source_index ?? (sources.length === 1 ? 0 : -1)
                const source = Number.isInteger(index) ? sources[index] : null
                return (
                  <li key={i} value={i+1} id={'fact-' + (i + 1)} style={{ marginBottom: 12 }}>
                    {fact.fact}{' '}
                    {source ? (
                      <a href={source.href} target="_blank" rel="noopener noreferrer" style={{ overflowWrap: 'anywhere' }}>
                        {[fact.publisher || source.hostname, fact.source_date, fact.locator].filter(Boolean).join(' \u00b7 ')}
                      </a>
                    ) : <small>Source mapping unavailable</small>}
                  </li>
                )
              })}
            </ol>
          </div>
        )}

        {references.length > 0 && (
          <details style={{ marginBottom: 24 }}>
            <summary>Original records ({references.length})</summary>
            <ol>{references.map((url,i) => (
              <li key={i} style={{ overflowWrap: 'anywhere' }}>
                <a href={url} rel="noopener noreferrer" target="_blank">{url}</a>
                <CourtRecordLink href={url} />
              </li>
            ))}</ol>
            {sources.some(url => url?.hostname === 'www.gov.uk') && <p>Contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>.</p>}
          </details>
        )}

        {content.why_it_matters && (
          <section style={{ padding: 18, borderLeft: '3px solid var(--accent-primary)', marginBottom: 24, background: 'var(--bg-surface)' }}>
            <h2 style={{ fontSize: 17, marginBottom: 8 }}>What to check in your trade</h2>
            <p style={{ lineHeight: 1.6 }}>{content.why_it_matters}</p>
            <small>ETI Verify guidance. Check current records before relying on a historical case.</small>
          </section>
        )}

        {/* Risk Types */}
        <div style={{ marginBottom: 'var(--space-6)' }}>
          <h2 style={{ color: 'var(--text-muted)', fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 'var(--space-3)' }}>Risk Categories</h2>
          <div>{content.risk_types.map((tag) => <RiskTag key={tag} tag={tag} />)}</div>
        </div>

        {/* Entities */}
        {content.entities.length > 0 && <div style={{ marginBottom: 'var(--space-6)' }}>
          <h2 style={{ color: 'var(--text-muted)', fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 'var(--space-3)' }}>Names in this record</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            {content.entities.map((entity) => (
              <span key={entity} style={{ display: 'inline-block', padding: 'var(--space-2) var(--space-3)', backgroundColor: 'var(--bg-elevated)', borderRadius: '6px', fontSize: '13px', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}>{entity}</span>
            ))}
          </div>
          <small>Being mentioned here does not imply wrongdoing or a current listing.</small>
        </div>}

        {/* FAQ */}
        {content.faq && content.faq.length > 0 && (
          <div style={{ marginBottom: 'var(--space-6)' }}>
            <h2 style={{ color: 'var(--text-muted)', fontSize: '11px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 'var(--space-4)' }}>{questions.length ? 'ETI answers for energy traders' : 'Frequently Asked Questions'}</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {content.faq.map((f, i) => (
                <details id={'question-' + (i+1)} open={f.fact_index !== undefined} key={i} style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '8px', border: '1px solid var(--border-subtle)', padding: 'var(--space-3) var(--space-4)' }}>
                  <summary style={{ cursor: 'pointer', color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500 }}>{f.question}</summary>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '22px', marginTop: 'var(--space-3)' }}>{f.answer}</p>
                  {evidenceNumbers(f).map(n=>(
                    <a key={n} style={{ fontSize: 13, marginRight: 12 }} href={'#fact-' + (n + 1)}>See evidence {n + 1}</a>
                  ))}
                </details>
              ))}
            </div>
          </div>
        )}

        {relatedGuides.length > 0 && (
          <section aria-label="Related verification guides" style={{ marginBottom: 24 }}>
            <h2 style={{ fontSize: 17 }}>Apply this to a new offer</h2>
            {relatedGuides.map(g => <p key={g.path} style={{ marginTop: 10 }}>
              <Link href={g.path}>{g.en[0]} →</Link>
            </p>)}
          </section>
        )}

        {/* CTA */}
        <div style={{ backgroundColor: 'rgba(59,130,246,0.06)', border: '1px solid rgba(59,130,246,0.18)', borderRadius: '10px', padding: 'var(--space-5)', marginBottom: 'var(--space-6)', textAlign: 'center' }}>
          <p style={{ color: 'var(--text-primary)', fontSize: '16px', fontWeight: 500, marginBottom: 'var(--space-3)' }}>Screen your counterparties against sanctions and trade risk</p>
          <div style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link href="/screen" style={{ display: 'inline-block', backgroundColor: 'var(--accent-primary)', color: 'var(--text-on-accent)', padding: 'var(--space-3) var(--space-5)', borderRadius: '8px', fontSize: '14px', fontWeight: 500, textDecoration: 'none' }}>Screen a Counterparty</Link>
            <Link href="/trade" style={{ display: 'inline-block', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', padding: 'var(--space-3) var(--space-5)', borderRadius: '8px', fontSize: '14px', fontWeight: 500, textDecoration: 'none', border: '1px solid var(--border-subtle)' }}>Run Trade Check</Link>
          </div>
        </div>

        {/* Disclaimer */}
        <p style={{ color: 'var(--text-muted)', fontSize: '11px', lineHeight: '18px', textAlign: 'center' }}>{content.legal_disclaimer}</p>
      </div>
    </>
  )
}
