import { references } from '@/lib/guides'
import styles from './guide.module.css'

// Fixed edition, not the live search index. Recompute using scripts/storage-study.sql.
const examples = [
  { entry: 'Alpha', warning: 'alpha-terminals[.]com', operator: 'Alpha Terminals BV', official: 'alphaterminals[.]nl' },
  { entry: 'Alpheus Shipping bv', warning: 'alpheusshippingbv[.]com', operator: 'Deen Shipping', official: 'deenshipping[.]com' },
]

export default function StorageStudy({ zh }: { zh: boolean }) {
  return <section className={styles.study} aria-labelledby="study-heading">
    <h2 id="study-heading">{zh ? '2026 年 12 月仓储警示快照' : 'December 2026 storage warning snapshot'}</h2>
    <dl className={styles.figures}>
      {[
        ['1,504', zh ? '仓储警示条目' : 'Storage warning entries'],
        ['1,480', zh ? '含可疑域名的条目' : 'Entries with a suspect host'],
        ['1,422', zh ? '去重后的可疑域名' : 'Distinct suspect hosts'],
      ].map(([n,label]) => <div key={n}><dt>{label}</dt><dd>{n}</dd></div>)}
    </dl>
    <p>{zh ? '同一域名可出现多次。另有 24 条警示没有可提取的域名，只查域名会漏掉这些线索。请同时核对公司名称和原始警示。' :
      'Hosts can repeat. Another 24 entries had no extractable domain. A domain-only search misses those leads. Check the company name and the original notice too.'}</p>
    <p>{zh ? '71 条运营商目录记录对应 39 个不同主机，其中 1 个也出现在警示里。两处网址的路径不同。遇到这类冲突应暂停付款，独立联系运营商确认具体网页和发票。' :
      'The 71 directory records yielded 39 distinct hosts. One also appeared in a warning, with a different URL path. Pause payment on a conflict and confirm the exact page and invoice with the operator independently.'}</p>
    <h2>{zh ? '两个有原始记录的冒名案例' : 'Two documented examples of impersonation'}</h2>
    <p>{zh ? '下列运营商是被冒用的一方。域名已断开显示，请勿直接访问。打开来源页，在页面内查找条目名称。' :
      'The operators below were impersonated. Addresses are intentionally inactive. Look up each entry by name on the source page instead of visiting suspect sites.'}</p>
    {examples.map(({entry, warning, operator, official}, i) => <section key={entry} className={styles.caseNote}>
      <h3>{entry}</h3>
      <p>{zh ? '警示域名' : 'Reported host'} <code>{warning}</code></p>
      <p>{zh ? '来源注明的真实运营商与网址' : 'Operator and website identified by the source'} · {operator} · <code>{official}</code></p>
      <p>{i === 0
        ? zh ? '只比对品牌名很容易忽略连字符和后缀的变化。请逐字符核对发票和发件域名。' : 'Compare the hyphen and suffix in the invoice and sender domains. The brand alone can look convincing.'
        : zh ? '发件人可能使用另一家公司的登记资料。向登记主体独立核实经办人和收费授权。' : 'Registration details can be copied from a different business. Ask the registered operator to confirm who may invoice you.'}</p>
      <a href={references.storage[1]}>{zh ? '核对原始警示' : 'Check source entry'} · {entry} ↗</a>
      {' · '}<a href="#industry">{zh ? '查询域名或名称' : 'Check a host or name'} ↑</a>
    </section>)}
    <h2>{zh ? '统计方法与限制' : 'Method and limitations'}</h2>
    <p>{zh ? '本版只统计 ETI 于 2026-12-13 04:45 UTC 导入的 Storage Spoofing 有效警示及目录。该时间是导入时间，原始事件日期未逐条提供。当前查询结果可能已有变化。' :
      'This edition counts active Storage Spoofing notices and directory records imported by ETI on 13 December 2026 at 04:45 UTC. This is the import time. Individual incident dates were not consistently available. Live results may change.'}</p>
    <p>{zh ? '一个来源条目含多个可疑域名时分别计入。提取主机名，转小写并移除开头的 www.，保留其他子域名，忽略网址路径。排除历史归档及换键记录。没有按城市筛选，不能由此推算鹿特丹案件数、涉诈企业数、损失或发生率。' :
      'A notice with multiple suspect hosts may produce multiple entries. We lowercased hosts, removed leading www. and paths, retained other subdomains and excluded archived rows and replaced keys. This list has no city filter. It cannot measure Rotterdam incidents, company counts, losses or prevalence.'}</p>
    <p><a href={(zh ? '/zh' : '') + '/check/tank-storage-blacklist'}>{zh ? '逐步核对油库与收款人' : 'Verify the terminal and payee step by step'} →</a></p>
    <small>{zh ? '版本 1 · 2026-12-13 首次发布 · 暂无更正' : 'Edition 1 · First published 13 December 2026 · No corrections'}</small>
  </section>
}
