import type { Metadata } from 'next'
import EntityPage from '@/components/EntityPage'
import { contactBody, brand } from '@/lib/entity-pages'

export const metadata: Metadata = {
  title: `Contact ${brand}`,
  description: 'Contact ETI Verify for support, corrections, data questions and plan enquiries. Offices in Singapore, London and Houston.',
  alternates: { canonical: '/contact', languages: { en: '/contact', 'zh-Hans': '/zh/contact', 'x-default': '/contact' } },
  openGraph: { title: `Contact ${brand}`, description: 'Support, corrections and sales contact for ETI Verify.', url: '/contact', type: 'website' },
}

export default function ContactPage() {
  return <EntityPage
    kind="contact"
    title="Contact ETI Verify"
    lead="Support handles corrections and data questions. Sales handles plans, API access and private deployment."
    body={contactBody.en}
  />
}
