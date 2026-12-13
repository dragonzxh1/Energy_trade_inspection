import Link from 'next/link'
import styles from './guide.module.css'

export default function EnergyChecks({ path, zh }: { path: string, zh: boolean }) {
  const t = (en: string, cn: string) => zh ? cn : en
  if (path === '/guides/oil-trade-screening') return <section className={styles.study}>
    <h2>{t('Read a ship record by evidence type', '按证据类型看油轮档案')}</h2>
    <p>{t('ETI snapshot on 13 December 2026. Open the current profile and confirm the original list before relying on a historical result.', '以下为 2026-12-13 的 ETI 快照。请打开最新档案并查验原始名单，历史记录可能发生变化。')}</p>
    <ul>
      <li><Link prefetch={false} href="/vessel/9678771">TOPAZ ENERGY · IMO 9678771</Link> — {t('PSC record. Sanctions status unresolved in the entity snapshot.', '有 PSC 记录，实体快照的制裁状态未确定。')}</li>
      <li><Link prefetch={false} href="/vessel/9569671">DINO I · IMO 9569671</Link> — {t('ETI list match. Verify the issuing authority and identifiers.', 'ETI 正式名单命中，需核对发布机构和识别号。')}</li>
      <li><Link prefetch={false} href="/vessel/9251951">KOHO I · IMO 9251951</Link> — {t('ETI list match. Compare records under MS ENOLA using the same IMO.', 'ETI 正式名单命中，可按同一 IMO 对照 MS ENOLA 名下记录。')}</li>
    </ul>
    <h2>{t('Which ETI tool fits this check?', '该使用哪种查询？')}</h2>
    <p>{t('Use a profile for a single entity. Free includes five sanctions checks per month. Trade checks and PDF export require a paid plan. No report confirms the existence of a cargo or booking.', '单个主体可查档案，免费套餐每月含五次制裁查询。交易联查和 PDF 导出需要付费。报告无法确认实物库存或订舱。')}</p>
    <a href="/trade">{t('Open trade screening', '交易联查')} →</a> · <a href="/pricing">{t('Check plan limits', '查看套餐限制')}</a>
  </section>

  if (['/guides/fake-sgs-report','/guides/fake-proof-of-product','/guides/fake-bill-of-lading'].includes(path)) {
    return <section className={styles.study}>
      <h2>{t('What can a document check establish?', '文件筛查能确认什么？')}</h2>
      <p>{t('ETI can screen identified companies and vessels. Verify the extracted name and IMO against the original before relying on a match.', 'ETI 可以筛查识别出的公司和船舶。请将提取的公司名称和 IMO 与原件核对。')}</p>
      <dl>
        <dt><strong>POP</strong></dt><dd>{t('Ask the custodian to reconcile tank, date and volume. Confirm authority to sell separately with the rights holder.', '向保管人核对罐号、日期和数量，另向权利人核实销售授权。')}</dd>
        <dt><strong>SGS</strong></dt><dd>{t('Verify the report with SGS. Compare the sample and lot to your diesel shipment.', '向 SGS 核实报告，再比对取样和柴油批次。')}</dd>
        <dt><strong>{t('Bill of lading', '提单')}</strong></dt><dd>{t('Ask the carrier to verify the bill number, voyage and ports. A vessel match cannot authenticate the bill.', '向承运人核实单号、航次和港口。船舶命中无法鉴定单据。')}</dd>
      </dl>
      <p><a href="/screen">{t('Screen named parties', '筛查文件涉及的主体')} →</a></p>
    </section>
  }
  if (['/check/company-blacklist','/guides/fake-trading-company','/guides/refinery-email-impersonation','/guides/fake-supplier'].includes(path)) {
    return <section className={styles.study}>
      <h2>{t('How to read an oil supplier blacklist check', '如何解读油品供应商黑名单结果？')}</h2>
      <p>{t('When a Jet A-1 offer carries a refinery logo, compare the registered seller, email domain and invoice beneficiary independently. Ask the refinery to confirm the agent and the payment instructions.', '收到带炼厂标识的 Jet A-1 报价后，分别核对注册卖家、邮箱域名和发票收款人。向炼厂确认代理身份和收款指令。')}</p>
      <ul>
        <li>{t('A formal sanctions match needs separate identification against the issuing authority’s record.', '正式制裁需单独查询，并对照发布机构的原始记录核实身份。')}</li>
        <li>{t('An exact reported domain calls for a pause. Similar names or conflicting directory evidence need manual review.', '域名精确命中行业警示时先暂停。同名或目录证据冲突时转人工复核。')}</li>
        <li>{t('No match only covers the notices checked. An incomplete result means evidence is missing. Verify unresolved items independently.', '未命中仅涵盖已查警示。未完成表示还缺证据，请独立核实缺项。')}</li>
      </ul>
      <a href="#industry">{t('Check industry notices', '查询行业警示')} ↑</a>
    </section>
  }
  return null
}
