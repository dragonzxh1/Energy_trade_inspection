// Static entity pages. Their job is to give a retrieval engine and a buyer the
// facts that let ETI Verify be attributed to a real, identifiable organisation:
// who runs it, how it works, what it costs, and how to reach it.
//
// The wording follows the same rule as the guides. State what the service does, name
// the sources, and say plainly what a result does not prove.

import { references } from '@/lib/guides'
import { site } from '@/lib/public-site'

export const legalName = 'Energy Trade Inspection'
export const brand = 'ETI Verify'
export const email = 'support@etiverify.com'
export const salesEmail = 'sales@energytradeinspection.com'
export const offices = 'Singapore · London · Houston'

export const aboutBody = {
  en: [
    'ETI Verify is a counterparty screening platform for energy traders, insurers and compliance teams. It screens companies, vessels and terminals against sanctions lists and industry warnings, and it produces the source records behind every result.',
    'The service was built around a single problem. In physical oil trades, the counterparty is usually known only by a trading name and an email domain, and a scam can copy either one. A screening tool is only worth the price of a call if it separates a name match from an identity match, and if it tells you which source each conclusion came from.',
    'What ETI Verify checks',
    'Sanctions screening covers OFAC SDN including non-SDN entries, the EU Financial Sanctions Framework and the UN consolidated lists, in a single query.',
    'The Authenticity Score is a composite built from entity existence, asset reality, document consistency and community reputation signals. In Phase 1 it sums to a maximum of 75 points; a trading-history component is planned but not yet scored.',
    'The industry notice check compares a company name or a domain against imported fuel and terminal warnings, including the Rotterdam Storage Spoofing list.',
    'Trade screening covers the seller, the tanker IMO number and the loading port together, and follows a renamed vessel by its IMO number.',
    'Document screening extracts the parties from an uploaded contract or invoice and screens each of them.',
    'How it is built',
    'Entity records are built from registry extracts, sanctions list syncs, AIS position history and port state control records. Each published record carries its sources. Warnings imported from a trade or port body are kept separate from operator directory entries, so a name or domain match is reported as a match and not as a conclusion.',
    'What a result does not establish',
    'No ETI Verify result establishes the existence of a cargo, a booking or a bank account, and it does not establish who controls a mailbox. A clean warning search only covers the notices that were checked, and a sanctions answer must be confirmed with the issuing authority. These limits are stated on every guide because a screening tool that hides them is worse than no tool.',
    'For corrections',
    'Email support with the public source and the page URL. Please do not send identity documents or contracts.',
  ],
  zh: [
    'ETI Verify 是面向能源贸易商、保险与合规团队的交易对手筛查平台。它筛查公司、船舶和码头，比对制裁名单与行业警示，并给出每条结论背后的原始记录。',
    '这个产品围绕一个具体问题建成。在实物石油交易中，交易对手通常只有一个商号和一个邮箱域名，骗局可以照抄其中任何一个。只有当筛查工具能把「名称命中」与「主体确认」区分开、并说明每条结论来自哪份资料时，它才值一次电话的价钱。',
    'ETI Verify 核查什么',
    '制裁筛查在一次查询中覆盖 OFAC SDN（含非 SDN 名单）、欧盟金融制裁框架（FSF）和联合国综合名单。',
    '真实性评分（Authenticity Score）由主体是否真实存在、资产是否属实、单据一致性与业内声誉信号构成。第一阶段满分为 75 分；交易历史维度已在计划中，尚未计入。',
    '行业警示查询把公司名称或域名与已导入的燃料、码头警示对照，其中包括鹿特丹的 Storage Spoofing 仓储冒名名单。',
    '交易联查把卖方、油轮 IMO 编号和装货港放在一份报告里核查，油轮更名后按 IMO 编号追溯。',
    '单据筛查从上传的合同或发票中提取交易主体并逐一筛查。',
    '数据如何构建',
    '实体档案由注册记录、制裁名单同步、AIS 位置历史和港口国监督记录构建，每份公开档案都附有来源。来自行业或港口机构的警示与运营商目录分开保存，因此名称或域名命中只作为命中报告，不会被当作结论。',
    '结果不能证明什么',
    'ETI Verify 的任何结果都不能证明货物、订舱或银行账户的存在，也不能证明邮箱的实际控制人。警示未命中仅涵盖已查的记录，制裁结论须向发布机构确认。每个指南都写明这些边界——隐藏边界的筛查工具比没有工具更糟。',
    '纠错方式',
    '请通过邮件提供公开来源与页面地址。请勿发送证件或合同。',
  ],
}

export const contactBody = {
  en: [
    'ETI Verify is operated by Energy Trade Inspection, with offices in Singapore, London and Houston.',
    'Support handles corrections, data questions and report requests.',
    'Sales handles Starter, Professional and Enterprise plans, API access and private deployment.',
    'For a correction, include the public source and the page URL so the record can be checked and updated. Do not send identity documents, contracts or payment details by email.',
  ],
  zh: [
    'ETI Verify 由 Energy Trade Inspection 运营，在新加坡、伦敦和休斯敦设有办公室。',
    '技术支持处理纠错、数据问题与报告申请。',
    '销售团队处理 Starter、Professional、Enterprise 套餐、API 接入与私有部署。',
    '如需纠错，请附上公开来源与页面地址，以便核查与更新。请勿通过邮件发送证件、合同或支付信息。',
  ],
}

export const termsBody = {
  en: [
    'These terms cover the use of ETI Verify, the screening and information service operated by Energy Trade Inspection.',
    'ETI Verify provides information for due diligence. It does not provide legal, tax or investment advice, and it does not act as a party to any trade.',
    'A result reflects the sources available at the time of the check and the identifiers supplied. Lists change. Record the date of each check and re-verify before you rely on a result.',
    'Subscription plans are billed monthly in US dollars through the payment provider named at checkout. Plan limits apply per account and reset each billing period. A plan may be cancelled at its period end.',
    'Access is granted to the account holder. Do not resell, redistribute or republish the database or the underlying data as your own product.',
    'Neither ETI Verify nor its source publishers accept liability for decisions made on the basis of the information provided, to the extent permitted by law.',
    'These terms may change. The version in force is the one published on this page.',
  ],
  zh: [
    '本条款适用于 ETI Verify 的使用。该筛查与信息服务由 Energy Trade Inspection 运营。',
    'ETI Verify 提供尽职调查所需的信息，不提供法律、税务或投资建议，也不作为任何交易的当事方。',
    '查询结果反映查询时可获得的资料与提交的主体识别信息。名单会发生变化。请记录每次查询日期，并在依赖结果前重新核实。',
    '订阅套餐按月以美元结算，通过结账页所示的支付服务商完成扣款。套餐限制按账号计算，每个计费周期重置。套餐可于周期结束时取消。',
    '访问权限仅授予账号持有人。不得转售、再分发或以自有产品的名义重新发布数据库及底层数据。',
    '在法律允许的范围内，ETI Verify 及其资料发布方均不对依据所提供信息作出的决策承担责任。',
    '本条款可能变更，以本页公布的版本为准。',
  ],
}

export const privacyBody = {
  en: [
    'ETI Verify stores the account details needed to run the service: your email address, your plan and your query usage.',
    'When you screen a document, the uploaded file and the names extracted from it are processed to produce the result. Uploaded documents are not published.',
    'Payment details are handled by the payment provider. ETI Verify does not store card numbers.',
    'Analytics record which public pages are viewed. The record includes your IP address, a SHA-256 hash of it, and a country looked up from that IP through ip-api.com. It is not linked to your account or query history.',
    'Queries made for screening are logged with the account, because an audit trail is part of what a screening service is for.',
    'To request deletion of your account and data, email support. Records that support an active subscription or an open correction are retained for as long as they are needed.',
    'Do not send identity documents, contracts or payment details by email.',
  ],
  zh: [
    'ETI Verify 仅保存运行服务所必需的账号信息：邮箱地址、套餐和查询用量。',
    '筛查单据时，上传文件及从中提取的名称会经处理以生成结果。上传的单据不会公开。',
    '支付信息由支付服务商处理。ETI Verify 不存储银行卡号。',
    '分析数据记录公开页面的访问情况，记录包含您的 IP 地址、其 SHA-256 哈希，以及经由 ip-api.com 按该 IP 查询到的国家。该记录不与您的账号或查询历史关联。',
    '用于筛查的查询会连同账号记录在案，因为审计轨迹本就是筛查服务的一部分。',
    '如需删除账号与数据，请发送邮件至 support@etiverify.com。用于支持有效订阅或未结纠错的记录，将在必要时保留。',
    '请勿通过邮件发送证件、合同或支付信息。',
  ],
}

export const sourceList = [
  { key: 'ofac' as const },
  { key: 'trade' as const },
  { key: 'storage' as const },
  { key: 'directory' as const },
  { key: 'fuel' as const },
  { key: 'sgs' as const },
  { key: 'imo' as const },
  { key: 'psc' as const },
  { key: 'iata' as const },
  { key: 'bills' as const },
  { key: 'email' as const },
  { key: 'cargo' as const },
  { key: 'atyrau' as const },
  { key: 'petronas' as const },
  { key: 'kmg' as const },
]

export function entitySchema(kind: 'about' | 'contact' | 'terms' | 'privacy', zh = false) {
  const base = kind === 'about' ? '/about' : kind === 'contact' ? '/contact' : kind === 'terms' ? '/terms' : '/privacy'
  const path = (zh ? '/zh' : '') + base
  const pageName = zh
    ? kind === 'about' ? `关于 ${brand}` : kind === 'contact' ? `联系 ${brand}` : kind === 'terms' ? `使用条款 — ${brand}` : `隐私 — ${brand}`
    : kind === 'about' ? `About ${brand}` : kind === 'contact' ? `Contact ${brand}` : kind === 'terms' ? `Terms of use — ${brand}` : `Privacy — ${brand}`
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': site + '/#publisher',
        name: brand,
        legalName,
        alternateName: ['Energy Trade Inspection', 'ETI Verify'],
        url: site,
        email,
        slogan: 'Counterparty and trade screening for energy traders',
        description: 'Screens companies, vessels and terminals against OFAC, EU FSF and UN sanctions lists, industry warnings and registry records, with the source cited for every result.',
        foundingDate: '2026',
        areaServed: 'Worldwide',
        knowsAbout: [
          'Sanctions screening', 'Counterparty due diligence', 'Oil trade verification',
          'Tank storage spoofing', 'EN590 supplier verification', 'Vessel screening',
        ],
        contactPoint: [{
          '@type': 'ContactPoint',
          contactType: 'customer support',
          email,
          availableLanguage: ['en', 'zh-Hans'],
        }],
        address: offices.split(' · ').map(city => ({
          '@type': 'PostalAddress',
          addressLocality: city,
        })),
      },
      {
        '@type': 'WebSite',
        '@id': site + '/#website',
        name: brand,
        url: site,
        inLanguage: ['en', 'zh-Hans'],
        publisher: { '@id': site + '/#publisher' },
      },
      {
        '@type': kind === 'about' ? 'AboutPage' : 'WebPage',
        '@id': site + path + '#page',
        url: site + path,
        name: pageName,
        inLanguage: zh ? 'zh-Hans' : 'en',
        isPartOf: { '@id': site + '/#website' },
        about: { '@id': site + '/#publisher' },
      },
    ],
  }
}

export function sourceLinks() {
  return sourceList.map(item => ({ label: references[item.key][0], href: references[item.key][1] }))
}
