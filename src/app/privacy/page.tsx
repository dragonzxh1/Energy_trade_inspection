import type { Metadata } from 'next'
import EntityPage from '@/components/EntityPage'
import { privacyBody, brand } from '@/lib/entity-pages'

export const metadata: Metadata = {
  title: `Privacy — ${brand}`,
  description: 'What ETI Verify stores, how screening data is processed and how to request deletion.',
  alternates: { canonical: '/privacy', languages: { en: '/privacy', 'zh-Hans': '/zh/privacy', 'x-default': '/privacy' } },
  openGraph: { title: `Privacy — ${brand}`, description: 'What ETI Verify stores and how to request deletion.', url: '/privacy', type: 'website' },
}

export default function PrivacyPage() {
  return <EntityPage
    kind="privacy"
    title="Privacy"
    lead="What the service stores, what it does not, and how to have it deleted."
    body={privacyBody.en}
  />
}
