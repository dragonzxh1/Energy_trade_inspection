import type { SeoFact, SeoFaqItem } from './seo-repository'

// Related reading for a guide without a primary example. A cross-reference
// selects an existing question. It cannot publish a case or change its answer.
export const relatedQuestions: Record<string, { slug: string, question: string, zh: string }> = {
  '/guides/fake-supplier': {
    slug: 'freepoint-confidential-cargo-tender-information',
    question: 'Does possession of a loading schedule prove authority to sell the cargo?',
    zh: '拿到装船计划就能证明卖方有权出售这批货吗？',
  },
  '/guides/fake-buyer': {
    slug: 'fuel-family-warehouse-control-and-invoices',
    question: 'How do I test whether a chain of fuel invoices reflects real transfers?',
    zh: '怎样核对一连串燃料发票背后是否有真实交割？',
  },
  '/guides/fake-bill-of-lading': {
    slug: 'jet-a1-transport-records-after-discharge',
    question: 'Can an old Jet A-1 shipping record prove stock is still aboard?',
    zh: '旧的 Jet A-1 运输记录能证明燃料还在船上吗？',
  },
  '/guides/advance-fee-fraud': {
    slug: 'marine-fuel-false-invoices-phantom-costs',
    question: 'Does a wire memo prove a marine fuel surcharge was paid?',
    zh: '电汇附言能证明船用燃料附加费已经支付吗？',
  },
  '/guides/refinery-email-impersonation': {
    slug: 'marine-fuel-false-invoices-phantom-costs',
    question: 'How do I verify a fuel desk claiming to be part of another company?',
    zh: '如何核实自称隶属于另一家公司的燃料交易部门？',
  },
  '/guides/how-we-verify': {
    slug: 'fuel-family-warehouse-control-and-invoices',
    question: 'Will a company registry alone identify who controls stored fuel?',
    zh: '仅凭公司注册资料，能查清谁实际控制库存油品吗？',
  },
  '/guides/tank-storage-spoofing-2026-12': {
    slug: 'rotterdam-false-oil-tank-sampling-reports',
    question: 'How can I check a suspected fake tank sampling report in Rotterdam?',
    zh: '在鹿特丹，如何核查疑似伪造的储罐取样报告？',
  },
}

export interface ExampleRow {
  slug: string
  ordinal: number
  zh: string
  primary_link: boolean
  faq: SeoFaqItem
  facts: SeoFact[]
  urls: string[]
  reviewed_question: { evidence: string, support?: string[] }
  reviewed_facts: { id: string, fact: string, ref: string, locator: string }[]
  reviewed_sources: { id: string, url: string, date: string }[]
}

// An article can be corrected independently of a guide. Follow every cited
// fact back to the same approved question, source and locator before quoting it.
export function verifiedExample(row: ExampleRow) {
  const { faq, reviewed_question: original, facts, urls, reviewed_facts, reviewed_sources } = row
  if (!Array.isArray(facts) || !Array.isArray(urls) || !Array.isArray(reviewed_facts)
    || !Array.isArray(reviewed_sources) || !Array.isArray(original.support ?? [])
    || !Array.isArray(faq.support_indexes ?? []) || typeof faq.answer !== 'string' || !faq.answer.trim()
    || typeof row.zh !== 'string' || !row.zh.trim()) return null

  const refs = [original.evidence, ...(original.support ?? [])]
  const indexes = [faq.fact_index, ...(faq.support_indexes ?? [])]
  if (refs.length !== indexes.length) return null
  const sources = new Map<string, { href: string, host: string, date: string }>()
  for (const [i, index] of indexes.entries()) {
    if (typeof index !== 'number' || !Number.isInteger(index)) return null
    const fact = facts[index]
    const approved = reviewed_facts[index]
    if (!fact?.fact || !approved?.id || approved.id !== refs[i] || fact.fact !== approved.fact
      || fact.locator !== approved.locator || typeof fact.source_index !== 'number'
      || !Number.isInteger(fact.source_index)) return null
    const source = reviewed_sources[fact.source_index]
    if (typeof source?.url !== 'string' || !source.id || !source.date || source.id !== approved.ref
      || source.url !== urls[fact.source_index]
      || source.date !== fact.source_date || !URL.canParse(source.url)) return null
    const url = new URL(source.url)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    sources.set(url.href, { href: url.href, host: url.hostname, date: source.date })
  }
  return {
    slug: row.slug, ordinal: row.ordinal, question: faq.question, answer: faq.answer,
    zh: row.zh, sources: [...sources.values()],
  }
}
