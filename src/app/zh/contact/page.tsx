import type { Metadata } from 'next'
import EntityPage from '@/components/EntityPage'
import { contactBody, brand } from '@/lib/entity-pages'

export const metadata: Metadata = {
  title: `联系 ${brand}`,
  description: 'ETI Verify 的技术支持、纠错、数据问题与套餐咨询。办公室位于新加坡、伦敦和休斯敦。',
  alternates: { canonical: '/zh/contact', languages: { en: '/contact', 'zh-Hans': '/zh/contact', 'x-default': '/contact' } },
  openGraph: { title: `联系 ${brand}`, description: 'ETI Verify 技术支持与销售联络方式。', url: '/zh/contact', type: 'website', locale: 'zh_CN' },
}

export default function ContactPage() {
  return <EntityPage
    kind="contact"
    zh
    title="联系 ETI Verify"
    lead="技术支持处理纠错与数据问题；销售团队处理套餐、API 接入与私有部署。"
    body={contactBody.zh}
  />
}
