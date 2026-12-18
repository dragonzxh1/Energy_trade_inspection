import type { Metadata } from 'next'
import EntityPage from '@/components/EntityPage'
import { aboutBody, brand } from '@/lib/entity-pages'

export const metadata: Metadata = {
  title: `关于 ${brand}`,
  description: 'ETI Verify 筛查公司与船舶，比对制裁名单、行业警示与注册记录。',
  alternates: { canonical: '/zh/about', languages: { en: '/about', 'zh-Hans': '/zh/about', 'x-default': '/about' } },
  openGraph: { title: `关于 ${brand}`, description: '谁在运营 ETI Verify，数据如何构建，结果不能证明什么。', url: '/zh/about', type: 'website', locale: 'zh_CN' },
}

export default function AboutPage() {
  return <EntityPage
    kind="about"
    zh
    title="关于 ETI Verify"
    lead="面向能源贸易商、保险与合规团队的交易对手与交易筛查。"
    body={aboutBody.zh}
  />
}
