import type { Metadata } from 'next'
import EntityPage from '@/components/EntityPage'
import { privacyBody, brand } from '@/lib/entity-pages'

export const metadata: Metadata = {
  title: `隐私 — ${brand}`,
  description: 'ETI Verify 保存哪些信息、筛查数据如何处理，以及如何申请删除。',
  alternates: { canonical: '/zh/privacy', languages: { en: '/privacy', 'zh-Hans': '/zh/privacy', 'x-default': '/privacy' } },
  openGraph: { title: `隐私 — ${brand}`, description: 'ETI Verify 保存的信息与删除申请方式。', url: '/zh/privacy', type: 'website', locale: 'zh_CN' },
}

export default function PrivacyPage() {
  return <EntityPage
    kind="privacy"
    zh
    title="隐私"
    lead="服务保存哪些信息、不保存什么，以及如何申请删除。"
    body={privacyBody.zh}
  />
}
