import type { Metadata } from 'next'
import EntityPage from '@/components/EntityPage'
import { termsBody, brand } from '@/lib/entity-pages'

export const metadata: Metadata = {
  title: `Terms of use — ${brand}`,
  description: 'Terms of use for ETI Verify, the screening and information service operated by Energy Trade Inspection.',
  alternates: { canonical: '/terms', languages: { en: '/terms', 'zh-Hans': '/zh/terms', 'x-default': '/terms' } },
  openGraph: { title: `Terms of use — ${brand}`, description: 'Terms of use for ETI Verify.', url: '/terms', type: 'website' },
}

export default function TermsPage() {
  return <EntityPage
    kind="terms"
    title="Terms of use"
    lead="The terms on which ETI Verify is provided, and the limits on what a result establishes."
    body={termsBody.en}
  />
}
