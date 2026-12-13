import type { references } from '@/lib/guides'

type Answer = [question: string, conclusion: string, reasoning: string]

interface EvidenceCheck {
  source: keyof typeof references
  next: string
  en: Answer
  zh: Answer
}

// Both localized answers share a primary source and a related verification step.
export const evidenceChecks: Partial<Record<string, EvidenceCheck>> = {
  '/guides/jet-a1-supplier-check': {
    source: 'iata', next: '/check/company-blacklist',
    en: [
      "Can a tank receipt confirm delivery into an aircraft?",
      "No. A storage reference does not confirm that a particular airport provider accepted a fuelling order.",
      "IATA’s model agreement distinguishes location agreements and into-plane delivery. Use those concepts to ask who will provide the service at the named airport. The model does not certify any seller."
    ],
    zh: [
      "油库收据能证明机场加注已落实吗？",
      "不能。即便能核实仓储记录，也无法由此确认机场供油方已接受加注订单。",
      "国际航协（IATA）示范协议分别涉及交付地点约定和飞机加注。可据此向约定机场的服务方核实订单。示范协议本身不认证供应商。"
    ],
  },
  '/guides/fake-proof-of-product': {
    source: 'sgs', next: '/guides/fake-sgs-report',
    en: [
      "Does an authentic SGS report prove the seller owns this diesel?",
      "No. Verify the report with SGS, match the inspected lot to the offer and ask the rights holder to confirm the seller’s authority. Record each answer separately.",
      "Suppose the issuer confirms a report for lot A17. The offer says A71. Until the custodian reconciles the two references, the report is confirmed, the cargo link is unresolved and authority to sell is unverified."
    ],
    zh: [
      "真实的 SGS 报告能证明卖家拥有这批柴油吗？",
      "不能。向 SGS 核实报告，向保管人核对批次，再向权利人核实卖方的销售授权，分别记录结果。",
      "假设签发方确认报告对应 A17 批次，报价却写着 A71。在保管人解释编号差异前，应记录为报告已确认、货物对应关系待核、销售授权未核实。"
    ],
  },
  '/guides/fake-sgs-report': {
    source: 'sgs', next: '/guides/fake-bill-of-lading',
    en: [
      "How do I verify an SGS report in an oil trade?",
      "Use the SGS form to submit the original document if you have permission. Record the issuer’s response and compare the sampling date, lot and location with the seller’s offer.",
      "A seller forwarding its own confirmation email leaves the issuer check open. If SGS confirms the document, a separate shipment check still needs the carrier’s records."
    ],
    zh: [
      "石油交易中的 SGS 检验报告去哪里核实？",
      "经授权后，通过 SGS 官方核验表提交原件。保留签发方的答复，并将取样日期、批次和地点与报价逐项核对。",
      "卖方自行转发的确认邮件仍需独立核实。即使 SGS 确认了报告，装运情况也要另向承运人核对。"
    ],
  },
  '/guides/fake-bill-of-lading': {
    source: 'bills', next: '/guides/oil-trade-screening',
    en: [
      "Can a matching tanker voyage verify a bill of lading?",
      "A matching voyage supports the vessel timeline. The carrier or issuing agent still needs to confirm the bill number, ports, cargo description and date.",
      "The ICC International Maritime Bureau has investigated suspected false bills. If the carrier cannot confirm issuance, keep the document check open even when the IMO matches."
    ],
    zh: [
      "油轮航次吻合，能确认提单是真的吗？",
      "航次吻合只能支持船期信息。提单号、港口、货物描述和签发日期仍需承运人或签发代理核实。",
      "国际商会国际海事局曾调查疑似虚假提单。即便 IMO 编号吻合，只要承运人尚未确认签发，单据核验仍未完成。"
    ],
  },
  '/guides/fake-supplier': {
    source: 'storage', next: '/guides/fake-proof-of-product',
    en: [
      "Does a tank storage receipt verify an EN590 allocation?",
      "A receipt alone cannot confirm that the supplier can release the offered quantity of diesel to you. Verify the allocation through an independently located terminal contact.",
      "Ask which receipt reference, grade, quantity and release date the operator can confirm. If it only confirms the tank exists, mark the allocation unverified. Check the seller’s authority separately."
    ],
    zh: [
      "油库收据能证明 EN590 柴油配额吗？",
      "单凭收据无法确认供应商有权向你交付报价数量的柴油。应独立查找油库的联系方式，核对本次分配记录。",
      "询问库方能确认哪些项目，包括收据编号、油品等级、数量和放货日期。若只能确认罐体存在，配额仍未核实。还要另查卖方授权。"
    ],
  },
  '/guides/fake-trading-company': {
    source: 'email', next: '/guides/refinery-email-impersonation',
    en: [
      "The EN590 seller is registered. Why check the payment instructions?",
      "A real company can be impersonated. Confirm a changed beneficiary using a previously verified number before acting on a revised invoice.",
      "The FBI describes how business email compromise can redirect payments. Compare the sender and reply-to domains, then verify the change outside the email thread."
    ],
    zh: [
      "已核实 EN590 卖家公司注册信息，为什么还要查收款指令？",
      "真实公司也可能被冒名。新版发票变更收款人时，先用已核实的电话号码独立确认。",
      "美国联邦调查局介绍了利用商务邮件更改付款去向的骗局。核对发件域名与回复域名，并在原邮件往来之外核实变更。"
    ],
  },
}
