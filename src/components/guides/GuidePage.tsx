import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Header from '@/components/layout/Header'
import { guides, issuerNotices, references, guideReviewDate, priorityGuides } from '@/lib/guides'
import { guideFaqs } from '@/lib/guide-faq'
import { site, jsonLd } from '@/lib/public-site'
import { evidenceChecks } from './evidence-checks'
import EnergyChecks from './EnergyChecks'
import CourtRecordLink from './CourtRecordLink'
import StorageStudy from './StorageStudy'
import IndustryCheck from './IndustryCheck'
import styles from './guide.module.css'

// Match only the exact approved answer. A revision withdraws its translation automatically.
const translations = new Map([
  ['The dispute concerned the content of an instruction. The ruling does not establish a fabricated cargo.', '争议涉及指令的内容。该裁决不足以证明货物是虚构的。'],
  ['No. Access to information and authority over a parcel are separate. Verify selling rights with the title holder.', '不能。掌握装船信息不代表有权处置货物。请向货权人核实销售授权。'],
  ['Obtain the terminal’s contact independently and ask whether the inspector had permission to enter and sample on that date. In this case the court found permission was missing.', '独立查找码头联系方式，确认检验员当天是否获准入场取样。本案中，法院认定检验员未获许可。'],
  ['It can support a storage claim. Obtain confirmation of the right to sell and release the stated quantity free of conflicting claims.', '收据可佐证仓储情况。请核实卖方有权销售并放行相应数量的货物，且不存在相互冲突的权利主张。'],
  ['Trace the declared stake to formation documents and evidence of economic control. Ask who receives distributions.', '对照设立文件和实际经济控制证据核实所称持股比例，并查明收益分配给谁。'],
  ['Verify the loading location and chain of custody independently. Compare dates, parcels and transport records with the origin in the contract.', '独立核对装货地点及货物交接记录。结合日期、批次和运输记录，核验合同所列产地。'],
])

function guideFor(path: string) {
  return guides.find(g => g.path === path) ?? notFound()
}

export function guideMetadata(path: string, zh: boolean): Metadata {
  const [title, description] = guideFor(path)[zh ? 'zh' : 'en']
  const en = site + path
  const cn = site + '/zh' + path
  return {
    title, description,
    alternates: { canonical: zh ? cn : en, languages: { en, 'zh-Hans': cn, 'x-default': en } },
    openGraph: { title, description, type: 'article', url: zh ? cn : en, locale: zh ? 'zh_CN' : 'en_US' },
  }
}

async function publicExamples(path: string) {
  if (!process.env.DATABASE_URL) return []
  try {
    const { listGuideExamples } = await import('@/lib/server/seo-repository')
    return await listGuideExamples(path)
  } catch (error) {
    // The static guide remains usable during a case database outage.
    console.warn('Guide examples unavailable', path, error instanceof Error ? error.name : 'database')
    return []
  }
}

export async function GuidePage({ path, zh }: { path: string, zh: boolean }) {
  const guide = guideFor(path)
  const reviewed = guideReviewDate(path)
  const examples = await publicExamples(path)
  const lang = zh ? 'zh' : 'en'
  const prefix = zh ? '/zh' : ''
  const [title, answer, ...steps] = guide[lang]
  const example = steps.pop()
  const check = evidenceChecks[path]
  const next = check && guideFor(check.next)
  const notice = issuerNotices[path]
  const sources: (keyof typeof references)[] = [...new Set(check ? [check.source, ...guide.sources] : guide.sources)]
  if (notice && !sources.includes(notice.source)) sources.push(notice.source)
  // The page already states these answers in prose. Repeating them as a question list
  // lets a retrieval engine lift the same claim without reading around the page.
  // The evidence check comes first; a guide FAQ that repeats its question is dropped.
  const faq: { question: string; answer: string }[] = [
    ...(check ? [{ question: check[lang][0], answer: check[lang][1] }] : []),
    ...(guideFaqs[path]?.[lang] ?? []),
  ].filter((item, index, all) => all.findIndex(other => other.question === item.question) === index)
  const citations = [...new Set([
    ...sources.map(key => references[key][1]),
    ...examples.flatMap(example => example.sources.map(source => source.href)),
  ])]
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article', headline: title, description: answer,
        mainEntityOfPage: site + prefix + path, dateModified: reviewed, inLanguage: zh ? 'zh-Hans' : 'en',
        author: { '@type': 'Organization', name: 'ETI Verify', url: site },
        isPartOf: { '@type': 'CollectionPage', url: site + prefix + '/guides' },
        citation: citations,
      },
      {
        '@type': 'FAQPage',
        mainEntity: faq.map(item => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: zh ? '首页' : 'Home', item: site + '/' },
          { '@type': 'ListItem', position: 2, name: zh ? '能源贸易核验指南' : 'Oil trade guides', item: site + prefix + '/guides' },
          { '@type': 'ListItem', position: 3, name: title, item: site + prefix + path },
        ],
      },
    ],
  }
  return <>
    <Header />
    <main className={styles.guide} lang={zh ? 'zh-Hans' : 'en'}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(schema) }} />
      <nav><a href={prefix + '/guides'}>{zh ? '能源贸易核验工具与来源' : 'Oil trade tools and sources'}</a><a href={(zh ? '' : '/zh') + path} hrefLang={zh ? 'en' : 'zh-Hans'}>{zh ? 'English' : '简体中文'}</a></nav>
      <div className={styles.grid}>
        <article>
          <small>{zh ? '能源贸易防骗指南' : 'Energy trade verification'} · ETI Verify · <time dateTime={reviewed}>{reviewed}</time></small>
          <h1>{title}</h1>
          <p className={styles.lead}>{answer}</p>
          {priorityGuides.has(path) && <div className={styles.actions}>
            {path === '/guides/oil-trade-screening'
              ? <a href="/trade">{zh ? '进入交易联查' : 'Open trade screening'} →</a>
              : <a href="#industry">{zh ? '查公司或域名' : 'Check a company or domain'} ↓</a>}
            {path === '/check/tank-storage-blacklist' && <a href={prefix + '/blacklist/storage'}>{zh ? '浏览当前仓储警示' : 'See current storage warnings'} →</a>}
            {path === '/guides/tank-storage-spoofing-2026-12' && <a href="#study-heading">{zh ? '查看数据与引用方法' : 'View and cite the data'} ↓</a>}
          </div>}
          {examples.length > 0 && <a href="#case-examples">{zh ? '查看相关案例与原始记录' : 'See the case evidence'} ↓</a>}
          <h2>{zh ? '核验步骤' : 'What to verify'}</h2>
          <ol>{steps.map(step => <li key={step}>{step}</li>)}</ol>
          <aside><strong>{zh ? '假设案例' : 'Illustrative example'}</strong><p>{example}</p></aside>
          {check && next && <section className={styles.evidence} id="evidence-check" aria-labelledby="evidence-heading">
            <h2 id="evidence-heading">{check[lang][0]}</h2>
            <p><strong>{check[lang][1]}</strong></p>
            <p>{check[lang][2]}</p>
            {check.source === 'storage' && <p><a href={prefix + '/blacklist/storage'}>{zh ? '在 ETI 核查仓储警示' : 'Check storage warnings on ETI'} →</a></p>}
            <p><a href={references[check.source][1]}>{zh ? '原始来源' : 'Source'} · {references[check.source][0]} ↗</a></p>
            <p>{zh ? '下一项核验' : 'Next check'} · <a href={prefix + next.path}>{next[lang][0]} →</a></p>
          </section>}
          {notice && <section className={styles.evidence} id="issuer-notice" aria-labelledby="issuer-heading">
            <h2 id="issuer-heading">{zh ? '企业公开说明' : 'Company statement'}</h2>
            <p>{notice[lang]}</p>
            <p><a href={references[notice.source][1]}>{references[notice.source][0]} ↗</a></p>
          </section>}
        </article>
        <IndustryCheck zh={zh} />
      </div>
      {examples.length > 0 && <section id="case-examples" className={styles.evidence} aria-labelledby="case-examples-heading">
        <h2 id="case-examples-heading">{zh ? '从公开案例核对证据' : 'Questions from public records'}</h2>
        <p>{zh ? '下列答复摘自 ETI 英文案例。点问题查看证据，点来源查看发布机构原文。' : 'ETI case answers are shown below. Follow a question to its evidence or open the original source.'}</p>
        {examples.map(item => (
          <div className={styles.caseNote} key={item.slug + '-' + item.ordinal}>
            <h3><a href={'/case/' + encodeURIComponent(item.slug) + '#question-' + item.ordinal} hrefLang="en">
              {zh ? item.zh : item.question}
            </a></h3>
            {zh && priorityGuides.has(path) && translations.has(item.answer) && <p><strong>中文译文</strong> · {translations.get(item.answer)}</p>}
            <p lang="en">{item.answer}</p>
            {item.sources.map(source => <p key={source.href}>
              <a href={source.href}>{zh ? '原始记录' : 'Original record'} · {source.host} · <time dateTime={source.date}>{source.date}</time> ↗</a>
              <CourtRecordLink href={source.href} zh={zh} />
            </p>)}
          </div>
        ))}
      </section>}
      <EnergyChecks path={path} zh={zh} />
      {faq.length > 0 && <section className={styles.evidence} id="faq" aria-labelledby="faq-heading">
        <h2 id="faq-heading">{zh ? '常见问题' : 'Frequently asked questions'}</h2>
        {faq.map(item => <div key={item.question}>
          <h3>{item.question}</h3>
          <p>{item.answer}</p>
        </div>)}
      </section>}
      {path === '/guides/tank-storage-spoofing-2026-12' && <StorageStudy zh={zh} />}
      {path === '/check/tank-storage-blacklist' && <p><a href={prefix + '/guides/tank-storage-spoofing-2026-12'}>
        {zh ? '查看 1,422 个域名的统计方法与两个冒名案例' : 'See how we counted 1,422 hosts and verified two impersonation examples'} →
      </a></p>}
      <h2>{zh ? '原始来源与核验渠道' : 'Sources and verification channels'}</h2>
      {sources.map(k => <p key={k}><a href={references[k][1]}>{references[k][0]} ↗</a></p>)}
      <p>{zh ? '如需纠错，请附上公开来源和页面地址，勿发送证件或合同。' : 'For corrections, include a public source and this page URL. Omit personal documents and contracts.'} <a href="mailto:support@etiverify.com">support@etiverify.com</a></p>
      <a href="/case">{zh ? '浏览能源交易案例与监管记录（英文）' : 'Explore energy trade cases and regulatory records'} →</a>
      <h2>{zh ? '相关问题' : 'Related checks'}</h2>
      <div className={styles.links}>{guides.filter(g => g !== guide).map(g => <a key={g.path} href={prefix + g.path}>{g[lang][0]} →</a>)}</div>
    </main>
  </>
}
