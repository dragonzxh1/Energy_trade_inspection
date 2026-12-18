import Link from 'next/link'
import Header from '@/components/layout/Header'
import { site, jsonLd } from '@/lib/public-site'
import { entitySchema, sourceLinks, brand, legalName, email, salesEmail, offices } from '@/lib/entity-pages'

interface Props {
  kind: 'about' | 'contact' | 'terms' | 'privacy'
  zh?: boolean
}

// A shared shell for the four entity pages. The body text is supplied by the page
// so each one reads as a document rather than a template.
export default function EntityPage({ kind, zh = false, title, lead, body, extra }: Props & {
  title: string
  lead: string
  body: string[]
  extra?: React.ReactNode
}) {
  return (
    <>
      <Header />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(entitySchema(kind, zh)) }} />
      <main lang={zh ? 'zh-Hans' : 'en'} style={{
        maxWidth: '820px', margin: '0 auto', padding: '96px var(--space-4) 80px',
        color: 'var(--text-secondary)', lineHeight: 1.75,
      }}>
        <p style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--accent-primary)', marginBottom: 'var(--space-3)' }}>
          {brand}
        </p>
        <h1 style={{
          fontFamily: 'inherit', color: 'var(--text-primary)', fontSize: 'clamp(30px,4vw,44px)',
          lineHeight: 1.15, letterSpacing: '-0.03em', margin: '0 0 var(--space-4)',
        }}>
          {title}
        </h1>
        <p style={{ fontSize: '18px', color: 'var(--text-secondary)', marginBottom: 'var(--space-8)' }}>{lead}</p>

        {body.map((paragraph, index) => {
          // A short standalone line is a section heading, not a paragraph.
          const isHeading = paragraph.length < 60 && !paragraph.endsWith('.') && !paragraph.endsWith('。')
          return isHeading ? (
            <h2 key={index} style={{
              fontFamily: 'inherit', color: 'var(--text-primary)', fontSize: '22px',
              margin: '32px 0 12px',
            }}>{paragraph}</h2>
          ) : (
            <p key={index} style={{ margin: '12px 0' }}>{paragraph}</p>
          )
        })}

        {extra}

        <section style={{ marginTop: '48px', paddingTop: '24px', borderTop: '1px solid var(--border-subtle)' }}>
          <h2 style={{ fontFamily: 'inherit', color: 'var(--text-primary)', fontSize: '18px', margin: '0 0 12px' }}>
            {zh ? '原始来源' : 'Primary sources'}
          </h2>
          <ul style={{ paddingInlineStart: '18px', margin: 0 }}>
            {sourceLinks().map(source => (
              <li key={source.href} style={{ margin: '4px 0', fontSize: '14px' }}>
                <a href={source.href} style={{ color: 'var(--accent-primary)' }}>{source.label}</a>
              </li>
            ))}
          </ul>
        </section>

        <section style={{ marginTop: '32px', paddingTop: '24px', borderTop: '1px solid var(--border-subtle)', fontSize: '14px' }}>
          <p style={{ margin: '6px 0' }}>{legalName} · {offices}</p>
          <p style={{ margin: '6px 0' }}>
            <a href={`mailto:${email}`} style={{ color: 'var(--accent-primary)' }}>{email}</a>
            {' · '}
            <a href={`mailto:${salesEmail}`} style={{ color: 'var(--accent-primary)' }}>{salesEmail}</a>
          </p>
          <p style={{ margin: '6px 0' }}>
            <Link href="/guides" style={{ color: 'var(--accent-primary)' }}>{zh ? '核验指南' : 'Verification guides'}</Link>
            {' · '}
            <Link href="/pricing" style={{ color: 'var(--accent-primary)' }}>{zh ? '套餐与价格' : 'Plans and pricing'}</Link>
            {' · '}
            <Link href="/" style={{ color: 'var(--accent-primary)' }}>{zh ? '首页' : 'Home'}</Link>
          </p>
          <p style={{ margin: '6px 0', color: 'var(--text-muted)' }}>
            {zh
              ? 'ETI Verify 与采掘业透明度倡议（EITI）无关。'
              : 'ETI Verify is not affiliated with the Extractive Industries Transparency Initiative (EITI).'}
          </p>
        </section>
      </main>
    </>
  )
}

export { site }
