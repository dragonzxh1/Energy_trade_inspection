import type { Metadata } from 'next'
import Header from '@/components/layout/Header'
import { guides, references, reviewed } from '@/lib/guides'
import { site, jsonLd } from '@/lib/public-site'
import styles from './guide.module.css'

type Copy = [heading: string, answer: string]
type Topic = { id: string, en: Copy, zh: Copy, paths: string[], sources: (keyof typeof references)[] }

const introduction = {
  en: ['Which tools can I use to verify an oil trade?',
    'Start with the claim you need to confirm. ETI Verify can check a company or domain against industry warnings, screen a seller and tanker, and link you to the underlying records. Confirm the mandate, cargo and payment instructions with the parties responsible for them.'],
  zh: ['核验一笔石油交易，该用哪些工具？',
    '先明确要核实哪项说法。ETI Verify 能按公司名或域名查行业警示，筛查卖方和油轮，并提供原始记录入口。代理授权、实际库存和收款指令还需分别向相关方核实。'],
}

const topics: Topic[] = [
  {
    id: 'company',
    en: ['Is this EN590 seller on a blacklist or under sanctions?',
      'Use the ETI industry check for the exact email domain and trading name. Search the registered entity separately in the relevant sanctions lists, such as OFAC for US designations. An impersonator can copy a legitimate supplier’s name. Call the supplier independently to confirm the agent and this order.'],
    zh: ['EN590 卖家上了行业黑名单，还是受到正式制裁？',
      '在 ETI 行业警示中分别查询发件域名和商号。再用注册全名查适用的制裁名单，例如美国 OFAC 名单。真实供应商也可能被冒名，请独立联系总公司核实代理和本笔订单。'],
    paths: ['/check/company-blacklist', '/guides/fake-trading-company', '/guides/fake-supplier', '/guides/refinery-email-impersonation'],
    sources: ['ofac', 'trade'],
  },
  {
    id: 'terminal',
    en: ['Is a Rotterdam tank farm website genuine?',
      'Compare the full hostname against both the Storage Spoofing blacklist and the operator directory. ETI shows reported domains and conflicting directory evidence. Even a genuine website cannot confirm a specific tank booking. Ask the operator to verify the tank number, dates and fee.'],
    zh: ['鹿特丹油库网站如何核实？',
      '用完整域名同时核对 Storage Spoofing 黑名单和运营商目录。ETI 会提示警示域名及目录冲突。即使域名真实，仍须请运营商确认罐号、预订日期和费用。'],
    paths: ['/check/tank-storage-blacklist', '/guides/tank-storage-spoofing-2026-12', '/guides/advance-fee-fraud'],
    sources: ['storage', 'directory'],
  },
  {
    id: 'documents',
    en: ['Does the inspection report cover the fuel on offer?',
      'Check the document with SGS if it issued the report. Compare the sample date, tank, batch and quantity with the shipping records. ETI can screen the named companies and ships. Only the issuer can authenticate its report, and release rights require separate confirmation.'],
    zh: ['检验报告对应的是这批油吗？',
      '若报告由 SGS 签发，先向 SGS 核验。把取样时间、罐号、批次和数量与运输记录逐项比对。ETI 可筛查文件列明的公司和船舶，报告真伪要问签发方，放货权还要另行确认。'],
    paths: ['/guides/fake-sgs-report', '/guides/fake-proof-of-product', '/guides/fake-bill-of-lading'],
    sources: ['sgs', 'bills'],
  },
  {
    id: 'delivery',
    en: ['Can I screen a seller, tanker and loading port together?',
      'ETI trade screening combines the seller, tanker IMO number and loading port in one paid check. Use the IMO number to follow a renamed tanker. Port State Control records describe inspections. Check sanctions separately and confirm delivery access with the terminal or airport operator.'],
    zh: ['卖方、油轮和装货港能一起筛查吗？',
      'ETI 付费交易联查可同时核对卖方、油轮 IMO 编号和装货港。船舶改名后按 IMO 编号追溯。港口国监督记录反映检查情况，制裁仍须单独核对，交付权限须向码头或机场运营方确认。'],
    paths: ['/guides/oil-trade-screening', '/guides/jet-a1-supplier-check'],
    sources: ['imo', 'psc', 'iata'],
  },
  {
    id: 'buyer',
    en: ['Can I rely on a purchase order or transfer screenshot?',
      'Screen the buyer’s name and domain, then confirm the order through its published procurement number. Ask your own bank to confirm receipt. A clean search leaves the payment and authority to change delivery instructions unverified.'],
    zh: ['采购单或转账截图能作为放货依据吗？',
      '先查买方名称和域名，再通过独立查到的采购部门电话核实订单，向自己的银行确认到账情况。即使未查到警示，款项和变更收货指令的权限仍待确认。'],
    paths: ['/guides/fake-buyer', '/guides/how-we-verify'],
    sources: ['email', 'cargo'],
  },
]

export function indexMetadata(zh: boolean): Metadata {
  const [title, description] = introduction[zh ? 'zh' : 'en']
  const en = site + '/guides'
  const cn = site + '/zh/guides'
  const canonical = zh ? cn : en
  return {
    title, description,
    alternates: { canonical, languages: { en, 'zh-Hans': cn, 'x-default': en } },
    openGraph: { title, description, url: canonical, type: 'website', locale: zh ? 'zh_CN' : 'en_US' },
  }
}

export default function GuideIndex({ zh }: { zh: boolean }) {
  const lang = zh ? 'zh' : 'en'
  const locale = zh ? 'zh-Hans' : 'en'
  const prefix = zh ? '/zh' : ''
  const [title, description] = introduction[lang]
  const byPath = new Map(guides.map(g => [g.path, g]))
  const sections = topics.map(topic => ({
    ...topic, links: topic.paths.map(path => {
      const guide = byPath.get(path)
      if (!guide) throw new Error('Unknown energy guide ' + path)
      return { href: prefix + path, label: guide[lang][0] }
    }),
  }))
  const list = sections.flatMap(section => section.links)
  const schema = {
    '@context': 'https://schema.org', '@type': 'CollectionPage',
    url: site + prefix + '/guides', name: title, description, inLanguage: locale, dateModified: reviewed,
    publisher: { '@type': 'Organization', name: 'ETI Verify', url: site },
    citation: [...new Set(topics.flatMap(t => t.sources.map(key => references[key][1])))],
    mainEntity: {
      '@type': 'ItemList', numberOfItems: list.length,
      itemListElement: list.map((link, i) => ({
        '@type': 'ListItem', position: i + 1, name: link.label, url: site + link.href,
      })),
    },
  }

  return <>
    <Header />
    <main className={styles.guide} lang={locale}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(schema) }} />
      <nav>
        <a href="/">ETI Verify</a>
        <a href={zh ? '/guides' : '/zh/guides'} hrefLang={zh ? 'en' : 'zh-Hans'}>{zh ? 'English' : '简体中文'}</a>
      </nav>
      <small>{zh ? '能源贸易核验工具与来源' : 'Oil trade tools and sources'} · <time dateTime={reviewed}>{reviewed}</time></small>
      <h1>{title}</h1>
      <p className={styles.lead}>{description}</p>
      <div className={styles.actions}>
        <a href={prefix + '/check/company-blacklist#industry'}>{zh ? '按公司或域名查行业警示' : 'Check a company or domain'} →</a>
        <a href="/case">{zh ? '公开案例与原始证据（英文）' : 'Case records and evidence'}</a>
        <a href="/pricing">{zh ? '查看套餐限制' : 'Plan limits'}</a>
      </div>
      {sections.map(topic => <section key={topic.id} id={topic.id} className={styles.evidence} aria-labelledby={topic.id + '-title'}>
        <h2 id={topic.id + '-title'}>{topic[lang][0]}</h2>
        <p>{topic[lang][1]}</p>
        <ul className={styles.directory}>
          {topic.links.map(link => <li key={link.href}><a href={link.href}>{link.label}</a></li>)}
        </ul>
        <p>{zh ? '独立核验渠道' : 'Independent sources'} · {topic.sources.map((key, i) =>
          <span key={key}>{i > 0 && ' · '}<a href={references[key][1]}>{references[key][0]} ↗</a></span>)}</p>
      </section>)}
    </main>
  </>
}
