import type { Metadata } from 'next'
import Link from 'next/link'
import { billingConfig } from '@/lib/server/account'
import Header from '@/components/layout/Header'
import CheckoutButton from '@/components/pricing/CheckoutButton'
import { site, jsonLd } from '@/lib/public-site'

export const metadata: Metadata = {
  alternates: { canonical: '/pricing' },
  title: 'Pricing — Energy Trade Inspection',
  description: 'Free includes 5 sanction checks per month. Starter includes 100 queries per month and PDF export. Professional includes unlimited queries.',
}

// A buyer comparing screening tools, and a retrieval engine answering "what does it
// cost", both need the plans and prices stated as data rather than as a table image.
const PRICING_SCHEMA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Product',
      '@id': site + '/pricing#product',
      name: 'ETI Verify',
      description: 'Counterparty and trade screening for energy traders. Screens companies, vessels and terminals against OFAC, EU FSF and UN sanctions lists, industry warnings and registry records.',
      brand: { '@type': 'Brand', name: 'ETI Verify' },
      category: 'Compliance software',
      offers: [
        { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD', url: site + '/pricing', availability: 'https://schema.org/InStock', description: '5 sanction checks per month.' },
        { '@type': 'Offer', name: 'Starter', price: '99', priceCurrency: 'USD', url: site + '/pricing', availability: 'https://schema.org/InStock', description: '100 queries per month, full profiles, PDF export.' },
        { '@type': 'Offer', name: 'Professional', price: '299', priceCurrency: 'USD', url: site + '/pricing', availability: 'https://schema.org/InStock', description: 'Unlimited queries, AIS data, legal and enforcement records, port history, contract analysis.' },
        { '@type': 'Offer', name: 'Enterprise', priceSpecification: { '@type': 'PriceSpecification', priceCurrency: 'USD', valueAddedTaxIncluded: false }, url: site + '/contact', availability: 'https://schema.org/InStock', description: 'Full platform with API, bulk screening, active monitoring, SSO and private deployment.' },
      ],
    },
    {
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'What sanction lists do you screen against?',
          acceptedAnswer: { '@type': 'Answer', text: 'All plans screen against OFAC (SDN + non-SDN), the EU Financial Sanctions Framework, and the UN consolidated lists, in a single query.' },
        },
        {
          '@type': 'Question',
          name: 'How much does ETI Verify cost?',
          acceptedAnswer: { '@type': 'Answer', text: 'Free is $0 with 5 sanction checks per month. Starter is $99 per month with 100 queries. Professional is $299 per month with unlimited queries, AIS data, legal records and contract analysis. Enterprise is quoted on request.' },
        },
        {
          '@type': 'Question',
          name: 'How does monthly billing work?',
          acceptedAnswer: { '@type': 'Answer', text: 'The Free plan requires no card. Starter and Professional are monthly subscriptions in US dollars, and an active subscription can be managed from your account.' },
        },
        {
          '@type': 'Question',
          name: 'Can I export results?',
          acceptedAnswer: { '@type': 'Answer', text: 'PDF report export is included in Starter and above. Enterprise customers can access raw data via API for downstream integration.' },
        },
      ],
    },
  ],
}

const check = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M3 8l3.5 3.5L13 4.5" stroke="var(--status-clear)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const ALL_FEATURES = [
  'Sanction status (Listed / Not Listed)',
  'Basic company & vessel profiles',
  'Authenticity score',
  'Risk flag feed',
  'Data source citations',
  'Director & officer records',
  'Associated vessel links',
  'PDF report export',
  'Unlimited queries',
  'AIS position & dark-voyage alerts',
  'Legal & enforcement records',
  'Vessel port history (Paris / Tokyo MOU)',
  'Contract analysis (20/month)',
  'API access',
  'Bulk screening',
  'Active monitoring (Watchlist)',
  'SSO & team management',
  'Private deployment',
]

export const dynamic = 'force-dynamic'

export default function PricingPage() {
  const config = billingConfig()
  return (
    <>
      <Header />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(PRICING_SCHEMA) }} />

      <div style={{ maxWidth: 'var(--max-width)', margin: '0 auto', padding: 'var(--space-12) var(--space-4)' }}>
        {/* Hero */}
        <div style={{ textAlign: 'center', marginBottom: 'var(--space-12)' }} className="animate-fade-in-up">
          <p style={{
            color: 'var(--accent-primary)', fontSize: '12px', fontWeight: 600,
            letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 'var(--space-3)',
          }}>
            Pricing
          </p>
          <h1 style={{ marginBottom: 'var(--space-4)' }}>
            Compliance that fits your deal flow
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '16px', lineHeight: '26px', maxWidth: '520px', margin: '0 auto' }}>
            Start free. Upgrade as your screening volume grows. All plans include
            sanction screening across OFAC, EU FSF, and UN consolidated lists.
          </p>
          {config && !config.live && (
            <p role="status" style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: 'var(--space-4)' }}>
              Sandbox checkout. Test cards only.
            </p>
          )}
        </div>

        {/* Plan grid */}
        <div
          className="animate-fade-in-up-delay-1"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 250px), 1fr))',
            gap: 'var(--space-5)',
            marginBottom: 'var(--space-12)',
          }}
        >
          {/* Free */}
          <PlanCard
            name="Free"
            price="$0"
            description="5 sanction checks per month. PDF export and trade checks require a paid plan."
            features={ALL_FEATURES.map((label, i) => ({ label, included: i < 5 }))}
          >
            <Link
              href="/"
              style={{
                display: 'block', textAlign: 'center',
                padding: 'var(--space-3) var(--space-4)', borderRadius: '8px',
                fontSize: '14px', fontWeight: 500, textDecoration: 'none',
                backgroundColor: 'transparent', color: 'var(--accent-primary)',
                border: '1px solid var(--accent-primary)',
              }}
            >
              Start for free
            </Link>
          </PlanCard>

          {/* Starter */}
          <PlanCard
            name="Starter"
            price="$99"
            period="mo"
            description="100 queries/month. Full profiles for independent traders and small teams."
            features={ALL_FEATURES.map((label, i) => ({ label, included: i < 8 }))}
          >
            <CheckoutButton available={!!config} plan="starter">
              Get Starter
            </CheckoutButton>
          </PlanCard>

          {/* Professional */}
          <PlanCard
            name="Professional"
            price="$299"
            period="mo"
            description="Unlimited queries, AIS data, legal records, and contract analysis for compliance teams."
            highlighted
            badge="Most popular"
            features={ALL_FEATURES.map((label, i) => ({ label, included: i < 14 }))}
          >
            <CheckoutButton available={!!config} plan="professional" highlighted>
              Get Professional
            </CheckoutButton>
          </PlanCard>

          {/* Enterprise */}
          <PlanCard
            name="Enterprise"
            price="Custom"
            description="Full platform with API, bulk screening, active monitoring, SSO, and private deployment."
            features={ALL_FEATURES.map((label) => ({ label, included: true }))}
          >
            <a
              href="mailto:sales@energytradeinspection.com"
              style={{
                display: 'block', textAlign: 'center',
                padding: 'var(--space-3) var(--space-4)', borderRadius: '8px',
                fontSize: '14px', fontWeight: 500, textDecoration: 'none',
                backgroundColor: 'transparent', color: 'var(--accent-primary)',
                border: '1px solid var(--accent-primary)',
              }}
            >
              Contact sales
            </a>
          </PlanCard>
        </div>

        {/* FAQ */}
        <div
          className="animate-fade-in-up-delay-2"
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 'var(--space-10)',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))',
            gap: 'var(--space-8)',
          }}
        >
          {[
            {
              q: 'What sanction lists do you screen against?',
              a: 'All plans screen against OFAC (SDN + non-SDN), EU Financial Sanctions Framework, and UN consolidated lists — in a single query.',
            },
            {
              q: 'How much does ETI Verify cost?',
              a: 'Free is $0 with 5 sanction checks per month. Starter is $99 per month with 100 queries and PDF export. Professional is $299 per month with unlimited queries, AIS data, legal records and contract analysis. Enterprise is quoted on request.',
            },
            {
              q: 'How does monthly billing work?',
              a: 'The Free plan requires no card. Starter and Professional are monthly subscriptions in US dollars. Manage an active subscription from your account.',
            },
            {
              q: 'Can I export results?',
              a: 'PDF report export is included in Starter and above. Enterprise customers can access raw data via API for downstream integration.',
            },
          ].map(({ q, a }) => (
            <div key={q}>
              <p style={{ color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500, marginBottom: 'var(--space-2)' }}>{q}</p>
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px', lineHeight: '20px' }}>{a}</p>
            </div>
          ))}
        </div>

        <div style={{
          borderTop: '1px solid var(--border-subtle)',
          paddingTop: 'var(--space-8)',
          display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4) var(--space-6)',
          fontSize: '13px', color: 'var(--text-secondary)',
        }}>
          <Link href="/about" style={{ color: 'var(--accent-primary)' }}>About ETI Verify</Link>
          <Link href="/contact" style={{ color: 'var(--accent-primary)' }}>Contact</Link>
          <Link href="/terms" style={{ color: 'var(--accent-primary)' }}>Terms of use</Link>
          <Link href="/privacy" style={{ color: 'var(--accent-primary)' }}>Privacy</Link>
          <Link href="/guides" style={{ color: 'var(--accent-primary)' }}>Verification guides</Link>
        </div>
      </div>
    </>
  )
}

// 鈹€鈹€ Plan card shell 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

function PlanCard({
  name, price, period, description, highlighted, badge, features, children,
}: {
  name: string; price: string; period?: string
  description: string; highlighted?: boolean; badge?: string
  features: Array<{ label: string; included: boolean }>
  children: React.ReactNode
}) {
  return (
    <div
      style={{
        backgroundColor: highlighted ? 'var(--bg-elevated)' : 'var(--bg-surface)',
        border: `1px solid ${highlighted ? 'var(--accent-primary)' : 'var(--border-subtle)'}`,
        borderRadius: '12px',
        padding: 'var(--space-6)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-5)',
        position: 'relative',
      }}
    >
      {badge && (
        <div
          style={{
            position: 'absolute', top: '-12px', left: '50%',
            transform: 'translateX(-50%)',
            backgroundColor: 'var(--accent-primary)', color: 'var(--text-on-accent)',
            fontSize: '11px', fontWeight: 600, letterSpacing: '0.06em',
            textTransform: 'uppercase', padding: '3px 10px',
            borderRadius: '999px', whiteSpace: 'nowrap',
          }}
        >
          {badge}
        </div>
      )}

      <div>
        <p style={{ color: 'var(--text-muted)', fontSize: '12px', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 'var(--space-2)' }}>
          {name}
        </p>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-1)', marginBottom: 'var(--space-1)' }}>
          <span style={{ color: 'var(--text-primary)', fontSize: '36px', fontWeight: 700, letterSpacing: '-0.02em' }}>
            {price}
          </span>
          {period && <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>/{period}</span>}
        </div>
        <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: 'var(--space-3)', lineHeight: '20px' }}>
          {description}
        </p>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', flexGrow: 1 }}>
        {features.filter(f => f.included).map((f) => (
          <div key={f.label} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <span style={{ flexShrink: 0 }}>{check}</span>
            <span style={{ color: 'var(--text-primary)', fontSize: '13px' }}>
              {f.label}
            </span>
          </div>
        ))}
      </div>

      {children}
    </div>
  )
}

