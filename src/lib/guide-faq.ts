// Extra question-and-answer pairs for the FAQ structured data on guide pages.
//
// Every answer restates a claim that already appears on the same page: the guide's
// own steps, its evidence check, or the cited source. Nothing here introduces a new
// fact, a new number or a new source. The guide title and lead are added separately
// by the page component, so a pair below may repeat them only when the question
// wording targets a different search phrase.
//
// A question may carry the exact phrase a buyer types, so the FAQ block matches the
// query rather than only the guide's own wording.

export interface FaqPair {
  question: string
  answer: string
}

export const guideFaqs: Partial<Record<string, { en: FaqPair[]; zh: FaqPair[] }>> = {
  '/guides/fake-trading-company': {
    en: [
      {
        question: 'How do I check whether an oil trading company is fake?',
        answer: 'Check the seller’s trading name and the sender’s email domain separately in ETI Verify’s industry notices. A domain match can reveal impersonation. Then obtain the full legal name and registry extract, call the main office on a number you found independently, and ask the warehouse or carrier to confirm the cargo reference through its own channel.',
      },
      {
        question: 'What is a fake oil trading company?',
        answer: 'A seller operating under a real company’s name while sending from a domain that appears in ETI Verify’s industry notices, or a domain that cannot be confirmed through the company’s published switchboard. The pattern is impersonation, and it fails the authority check: only the company that issued the mandate can confirm an agent’s authority for the order.',
      },
      {
        question: 'Does a registered company mean the EN590 offer is genuine?',
        answer: 'No. A real company can be impersonated. Confirm a changed beneficiary using a previously verified number before acting on a revised invoice, and compare the sender and reply-to domains as well.',
      },
    ],
    zh: [
      {
        question: '如何查询一家石油贸易公司是不是假的？',
        answer: '在 ETI Verify 的行业警示中分别查询卖方商号和发件邮箱域名。域名命中即可能是冒名线索。随后查公司全名和注册记录，用独立查到的总机号码确认经办人、订单编号和付款指令，并通过仓库或承运人自己的渠道核对货物编号。',
      },
      {
        question: '什么是假石油贸易公司？',
        answer: '指使用真实公司名称、但发件域名出现在 ETI Verify 行业警示中，或无法通过该公司公开总机核实的卖方。这类情况属于冒名，并会卡在授权核验：只有签发授权书的公司才能确认代理人是否有权签署本笔订单。',
      },
      {
        question: '公司注册信息真实，EN590 报价就一定可信吗？',
        answer: '不能。真实公司也可能被冒名。新版发票变更收款人时，先用已核实的电话号码独立确认，并同时核对发件域名与回复域名。',
      },
    ],
  },
  '/guides/fake-supplier': {
    en: [
      {
        question: 'What is EN590 supplier verification?',
        answer: 'EN590 supplier verification means running two checks on the same supplier: searching its legal name and its sender domain against fuel and storage warnings in ETI Verify, then confirming who authorised the offer and who controls the batch of diesel. A clean warning search does not answer either question.',
      },
      {
        question: 'How do I verify an EN590 supplier before the first order?',
        answer: 'Ask the supplier’s headquarters to confirm the quotation number, the salesperson and the delivery site. Request evidence for this lot and cross-check stock location, grade and availability with the named custodian. Compare the beneficiary with the seller in the contract, and resolve any third-party collection arrangement before paying a deposit.',
      },
      {
        question: 'Does a tank storage receipt verify an EN590 allocation?',
        answer: 'No. A receipt alone cannot confirm that the supplier can release the offered quantity of diesel to you. Ask which receipt reference, grade, quantity and release date the operator can confirm. If it only confirms the tank exists, the allocation is unverified, and the seller’s authority has to be checked separately.',
      },
    ],
    zh: [
      {
        question: '什么是 EN590 供应商核验？',
        answer: 'EN590 供应商核验指对同一家供应商做两项检查：在 ETI Verify 中用法定名称和发件域名分别查燃料与仓储警示，再查清谁批准了这份报价、谁实际控制这批柴油。警示未命中并不能回答后两个问题。',
      },
      {
        question: '首次下单前如何核验 EN590 供应商？',
        answer: '向供应商总部确认报价编号、销售人员和交付地点。索取本批次的货物依据，向保管方核对地点、等级和可用量。对照合同卖方和收款户名，如涉及第三方代收，先核实授权再考虑定金。',
      },
      {
        question: '油库收据能证明 EN590 配额吗？',
        answer: '不能。单凭收据无法确认供应商有权向你交付报价数量的柴油。应询问库方能确认哪些项目，包括收据编号、油品等级、数量和放货日期。若只能确认罐体存在，配额仍未核实，卖方授权还需单独核查。',
      },
    ],
  },
  '/check/company-blacklist': {
    en: [
      {
        question: 'How do I check an oil trading blacklist?',
        answer: 'Check the legal name and the website separately. Find the registration number and jurisdiction in an independent registry and match both to the contracting entity. Compare the exact sender domain with reported websites, because a name match alone calls for review even if the spelling is identical. Search official lists separately and record the date and any gaps.',
      },
      {
        question: 'What is the difference between a sanctions listing and an industry warning?',
        answer: 'A sanctions designation comes from a state authority and is matched against identifying details. An industry warning comes from a trade or port body and can name an impersonated operator rather than the party you are dealing with. The two carry different meanings and must be read separately.',
      },
      {
        question: 'Two suppliers share a trading name. Is that an issue?',
        answer: 'It is a reason to check, not a conclusion. Two suppliers using the same trading name with different registration numbers must be kept separate until you can identify the party on the invoice.',
      },
    ],
    zh: [
      {
        question: '如何查询石油贸易黑名单？',
        answer: '把法定名称和网站域名分开查。从独立的注册机构查到注册号和注册地，逐项比对合同主体。用发件人的完整域名核对行业警示，即使公司名称完全相同也要先核实身份。另查正式名单，对照原公告的注册信息、地址和别名，并记录核验日期和未查到的项目。',
      },
      {
        question: '正式制裁与行业警示有什么区别？',
        answer: '正式制裁来自国家主管机关，需对照主体识别信息逐项匹配。行业警示来自行业或港口机构，警示中提到的可能是被冒名的运营商，并非你正在接触的一方。两者含义不同，必须分开阅读。',
      },
      {
        question: '两家供应商使用相同商号，有问题吗？',
        answer: '这是需要核查的理由，不是结论。相同商号、不同注册号的两家供应商必须分开记录，直到你能确认发票上的法人主体。',
      },
    ],
  },
  '/check/tank-storage-blacklist': {
    en: [
      {
        question: 'What is tank storage spoofing?',
        answer: 'Tank storage spoofing is a fake operator site that collects a dip test or tank extension fee for a booking that does not exist. ETI Verify compares the domain you submit against Storage Spoofing warnings and the operator directory, and reports a conflict when the same host appears in both with different URL paths.',
      },
      {
        question: 'How do I check a Rotterdam tank farm website?',
        answer: 'Enter the exact domain in ETI Verify, then compare what follows the @ sign with the operator’s independently published address, including the ending and all subdomains. Call the operator through its directory entry and ask whether it issued that receipt number for that location, tank and date.',
      },
      {
        question: 'Should I pay a dip test or extension fee?',
        answer: 'Before paying, ask terminal accounts to confirm the invoice, the beneficiary and any authority to collect on the operator’s behalf. A fee becomes especially concerning when the recipient controls access to every source of verification. Keep unresolved requests on hold.',
      },
    ],
    zh: [
      {
        question: '什么是油罐仓储冒名？',
        answer: '油罐仓储冒名是指假运营商网站为一笔并不存在的订舱收取验罐费或延罐费。ETI Verify 会把你提交的域名与 Storage Spoofing 警示和运营商目录对照，同一主机名同时出现在两处但网址路径不同时会提示冲突。',
      },
      {
        question: '如何核查鹿特丹油库网站？',
        answer: '在 ETI Verify 输入完整域名，对比邮箱 @ 后的部分与运营商独立公布的网址，逐字符核对后缀和子域名。通过运营商目录找到电话，核实收据编号、库区、储罐和日期是否由该运营商签发。',
      },
      {
        question: '验罐费或延罐费可以付吗？',
        answer: '付款前请向码头财务核对发票、受益人，以及是否有代运营商收款的授权。当收款方控制所有核验渠道时尤其要谨慎。仍有疑点的请求先暂停。',
      },
    ],
  },
  '/guides/tank-storage-spoofing-2026-12': {
    en: [
      {
        question: 'How many tank storage spoofing domains are known?',
        answer: 'ETI Verify found 1,422 distinct suspect hosts in 1,504 storage warning entries imported on 13 December 2026. One host also appeared in the operator directory under a different URL path, which is why the full address has to be compared rather than the domain alone.',
      },
      {
        question: 'How do I confirm a storage warning applies to my counterparty?',
        answer: 'Compare the full sender domain with the original warning and the directory, and check the complete URL if the two sources disagree. Call the terminal through a separately verified number and ask it to confirm the tank reference, storage dates and fee. Confirm the beneficiary and any authority to collect through the accounts department.',
      },
    ],
    zh: [
      {
        question: '目前已知多少个油罐仓储冒名域名？',
        answer: 'ETI Verify 在 2026 年 12 月 13 日导入的 1,504 条仓储警示中，识别出 1,422 个不同的可疑主机名。其中 1 个同时出现在运营商目录，但网址路径不同，因此必须比对完整网址，而不只是域名。',
      },
      {
        question: '如何确认一条仓储警示对应我的交易对手？',
        answer: '将完整发件域名与警示原文和目录逐项比对，来源冲突时核对完整路径。通过独立核实的电话联系油库，确认储罐编号、存储日期和费用。向运营商财务部门核对收款人及代收授权。',
      },
    ],
  },
  '/guides/oil-trade-screening': {
    en: [
      {
        question: 'What does a trade-level oil screening check?',
        answer: 'ETI Verify’s trade check screens the seller, the tanker IMO number and the loading port in one report. It resolves the seller and its representatives, compares the contract name with registry details, and follows a renamed tanker by its seven-digit IMO number.',
      },
      {
        question: 'Does a port state control inspection mean a tanker is sanctioned?',
        answer: 'No. A port state control inspection or detention describes an inspection, not a sanctions listing. Confirm any sanctions claim with a separate listing and match the IMO number.',
      },
    ],
    zh: [
      {
        question: '交易级石油筛查核查哪些内容？',
        answer: 'ETI Verify 的交易联查在一份报告里筛查卖方、油轮 IMO 编号和装货港。先核对卖方与代理人的身份，比对合同名称和注册信息，核实代理与代收授权；油轮更名后按七位 IMO 编号查询。',
      },
      {
        question: '有港口国监督检查记录就说明油轮被制裁了吗？',
        answer: '不能。港口国监督（PSC）检查或滞留仅说明存在检查。判断制裁须另查正式名单并核对 IMO 编号。',
      },
    ],
  },
  '/guides/jet-a1-supplier-check': {
    en: [
      {
        question: 'Is there a fuel supplier blacklist for checking a Jet A-1 seller?',
        answer: 'ETI Verify checks imported fuel and storage warnings by company name or domain. A search with no match leaves two questions open: who authorised the seller, and who will deliver the Jet A-1 at the agreed location.',
      },
      {
        question: 'Can a tank receipt confirm delivery into an aircraft?',
        answer: 'No. A storage reference does not confirm that a particular airport provider accepted a fuelling order. IATA’s model agreement distinguishes location agreements and into-plane delivery, and it does not certify any seller.',
      },
    ],
    zh: [
      {
        question: '如何查 Jet A-1 航空煤油供应商黑名单？',
        answer: 'ETI Verify 可按公司名或域名查询已收录的燃料与仓储行业警示。即使未命中，也要核实卖方授权，以及约定地点由谁交付 Jet A-1 航空煤油。',
      },
      {
        question: '油库收据能证明机场加注已落实吗？',
        answer: '不能。即便能核实仓储记录，也无法由此确认机场供油方已接受加注订单。国际航协（IATA）示范协议分别涉及交付地点约定和飞机加注，本身不认证供应商。',
      },
    ],
  },
  '/guides/fake-sgs-report': {
    en: [
      {
        question: 'How do I verify an SGS report in an oil trade?',
        answer: 'Use the SGS form to submit the original document if you have permission, and record the issuer’s response. Compare the sampling date, lot and location with the seller’s offer. A seller forwarding its own confirmation email leaves the issuer check open.',
      },
    ],
    zh: [
      {
        question: '石油交易中的 SGS 检验报告去哪里核实？',
        answer: '经授权后，通过 SGS 官方核验表提交原件。保留签发方的答复，并将取样日期、批次和地点与报价逐项核对。卖方自行转发的确认邮件仍需独立核实。',
      },
    ],
  },
  '/guides/fake-proof-of-product': {
    en: [
      {
        question: 'Does an authentic SGS report prove the seller owns this diesel?',
        answer: 'No. Verify the report with SGS, match the inspected lot to the offer, and ask the rights holder to confirm the seller’s authority. Record each answer separately: the report can be confirmed while the cargo link and the authority to sell are still unresolved.',
      },
    ],
    zh: [
      {
        question: '真实的 SGS 报告能证明卖家拥有这批柴油吗？',
        answer: '不能。向 SGS 核实报告，向保管人核对批次，再向权利人核实卖方的销售授权，分别记录结果。报告已确认时，货物对应关系和销售授权仍可能未核实。',
      },
    ],
  },
  '/guides/fake-bill-of-lading': {
    en: [
      {
        question: 'Can a matching tanker voyage verify a bill of lading?',
        answer: 'A matching voyage supports the vessel timeline. The carrier or issuing agent still needs to confirm the bill number, ports, cargo description and date. The ICC International Maritime Bureau has investigated suspected false bills, so an IMO match alone does not close the document check.',
      },
    ],
    zh: [
      {
        question: '油轮航次吻合，能确认提单是真的吗？',
        answer: '航次吻合只能支持船期信息。提单号、港口、货物描述和签发日期仍需承运人或签发代理核实。国际商会国际海事局曾调查疑似虚假提单，IMO 编号吻合并不等于单据核验完成。',
      },
    ],
  },
  '/guides/fake-buyer': {
    en: [
      {
        question: 'Can I rely on a purchase order or transfer screenshot?',
        answer: 'No. Screen the buyer’s name and domain, then confirm the order through its published procurement number. Ask your own bank to verify payment status through its own systems before release. A purchase order on genuine letterhead can still be unauthorized.',
      },
    ],
    zh: [
      {
        question: '采购单或转账截图能作为放货依据吗？',
        answer: '不能。先查买方名称和域名，再通过独立查到的采购部门电话核实订单，向自己的银行确认到账情况。真实抬头开出的采购单也可能未经授权。',
      },
    ],
  },
  '/guides/advance-fee-fraud': {
    en: [
      {
        question: 'Is a tank extension fee an oil trading scam?',
        answer: 'A fee becomes especially concerning when the recipient controls access to every source of verification. Ask for the contract clause, itemized invoice and refund conditions, then confirm the fee directly with the named warehouse, port or inspector.',
      },
    ],
    zh: [
      {
        question: '先付验罐费、延罐费，会是预付费骗局吗？',
        answer: '当收款方控制所有核验渠道时尤其要谨慎。索取合同条款、费用明细和退款条件，并向仓库、港口或检验机构直接确认收费项目、开票人及预约流程。',
      },
    ],
  },
  '/guides/refinery-email-impersonation': {
    en: [
      {
        question: 'Is this refinery email or mandate genuine?',
        answer: 'Verify the sender’s domain and the scope of the mandate separately, because even a message from the correct domain may come from a compromised mailbox. Ask the refinery’s commercial office to confirm the mandate number, territory, product, expiry and signatory.',
      },
    ],
    zh: [
      {
        question: '炼厂邮件和代理授权书如何识别冒名？',
        answer: '分别核对发件域名和授权范围。即便域名正确，邮箱也可能已被他人控制。向炼厂商务部门确认授权编号、区域、产品、有效期和签署人。',
      },
    ],
  },
  '/guides/how-we-verify': {
    en: [
      {
        question: 'How does ETI Verify check fuel and terminal warnings?',
        answer: 'ETI compares a submitted domain with reported websites and directory entries, and a company name search looks for similar names. Reported websites are kept separate from operator directory entries: an exact reported domain triggers a warning, and overlapping directory evidence requires manual review.',
      },
      {
        question: 'Does an ETI search prove who controls a mailbox, a cargo or a bank account?',
        answer: 'No. Neither a domain comparison nor a name comparison establishes control of a mailbox, a cargo or a bank account. Read the sync date as the time ETI imported a list, and check sanctions separately with the issuing authorities.',
      },
    ],
    zh: [
      {
        question: 'ETI 如何核验燃料与码头行业警示？',
        answer: 'ETI 把域名与警示网站和运营商目录对照，对公司名称则查找相近拼写。可疑网站与运营商目录分别保存：精确匹配警示域名时提示风险，与目录证据冲突时转人工复核。',
      },
      {
        question: 'ETI 的查询能证明邮箱、货物或收款账户的实际控制人吗？',
        answer: '不能。域名比对和名称比对都无法证明控制权。同步时间代表 ETI 导入名单的时间，正式制裁需在发布机构单独查询。',
      },
    ],
  },
}
