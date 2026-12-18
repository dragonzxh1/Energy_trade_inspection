import type { Metadata } from 'next'
import EntityPage from '@/components/EntityPage'
import { termsBody, brand } from '@/lib/entity-pages'

export const metadata: Metadata = {
  title: `使用条款 — ${brand}`,
  description: 'ETI Verify 筛查与信息服务的使用条款。',
  alternates: { canonical: '/zh/terms', languages: { en: '/terms', 'zh-Hans': '/zh/terms', 'x-default': '/terms' } },
  openGraph: { title: `使用条款 — ${brand}`, description: 'ETI Verify 使用条款。', url: '/zh/terms', type: 'website', locale: 'zh_CN' },
}

export default function TermsPage() {
  return <EntityPage
    kind="terms"
    zh
    title="使用条款"
    lead="ETI Verify 的服务条款，以及查询结果能够证明和不能证明的边界。"
    body={termsBody.zh}
  />
}
