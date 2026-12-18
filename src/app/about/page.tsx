import type { Metadata } from 'next'
import EntityPage from '@/components/EntityPage'
import { aboutBody, brand, legalName } from '@/lib/entity-pages'

export const metadata: Metadata = {
  title: `About ${brand}`,
  description: `ETI Verify screens companies, vessels and terminals against OFAC, EU FSF and UN sanctions lists, industry warnings and registry records. Operated by ${legalName}.`,
  alternates: { canonical: '/about', languages: { en: '/about', 'zh-Hans': '/zh/about', 'x-default': '/about' } },
  openGraph: { title: `About ${brand}`, description: 'Who runs ETI Verify, how the data is built and what a result does not establish.', url: '/about', type: 'website' },
}

export default function AboutPage() {
  return <EntityPage
    kind="about"
    title="About ETI Verify"
    lead="Counterparty and trade screening for energy traders, insurers and compliance teams."
    body={aboutBody.en}
  />
}
