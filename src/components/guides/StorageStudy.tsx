import { catalogPath, displayHost, storageCases } from '@/lib/verification'
import styles from './guide.module.css'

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
    <p>{zh ? '当时导入的 71 条目录记录对应 39 个不同主机，其中 1 个也出现在警示里。两处网址的路径不同。遇到这类冲突应暂停付款，独立联系运营商确认具体网页和发票。' :
      'The original directory import yielded 71 entries and 39 distinct hosts. One also appeared in a warning, with a different URL path. Pause payment on a conflict and confirm the exact page and invoice with the operator independently.'}</p>
    <h2>{zh ? '两个有原始记录的冒名案例' : 'Two documented examples of impersonation'}</h2>
    <p>{zh ? '下列运营商是被冒用的一方。域名已断开显示，请勿直接访问。点击案例可在 ETI 查看当前警示与原始出处。' :
      'The operators below were impersonated. Addresses are intentionally inactive. Open each ETI record to compare the current warning with its source.'}</p>
    {storageCases.map(({entry, warning, operator, official}, i) => <section key={entry} className={styles.caseNote}>
      <h3>{entry}</h3>
      <p>{zh ? '警示域名' : 'Reported host'} <code>{displayHost(warning)}</code></p>
      <p>{zh ? '来源注明的真实运营商与网址' : 'Operator and website identified by the source'} · {operator} · <code>{displayHost(official)}</code></p>
      <p>{i === 0
        ? zh ? '只比对品牌名很容易忽略连字符和后缀的变化。请逐字符核对发票和发件域名。' : 'Compare the hyphen and suffix in the invoice and sender domains. The brand alone can look convincing.'
        : zh ? '发件人可能使用另一家公司的登记资料。向登记主体独立核实经办人和收费授权。' : 'Registration details can be copied from a different business. Ask the registered operator to confirm who may invoice you.'}</p>
      <a href={catalogPath('storage',zh)+'/'+warning}>{zh ? '查看 ETI 核验详情' : 'View ETI verification'} · {entry} →</a>
    </section>)}
    <p><a href={catalogPath('storage',zh)}>{zh ? '浏览全部仓储警示' : 'Browse all storage warnings'} →</a></p>
    <h2 id="method">{zh ? '统计方法与限制' : 'Method and limitations'}</h2>
    <p>{zh ? '本版只统计 ETI 于 2026-12-13 04:45 UTC 导入的 Storage Spoofing 有效警示及目录。该时间是导入时间，原始事件日期未逐条提供。当前查询结果可能已有变化。' :
      'This edition counts active Storage Spoofing notices and directory records imported by ETI on 13 December 2026 at 04:45 UTC. This is the import time. Individual incident dates were not consistently available. Live results may change.'}</p>
    <p>{zh ? '一个来源条目含多个可疑域名时分别计入。提取主机名，转小写并移除开头的 www.，保留其他子域名，忽略网址路径。排除历史归档及换键记录。没有按城市筛选，不能由此推算鹿特丹案件数、涉诈企业数、损失或发生率。' :
      'A notice with multiple suspect hosts may produce multiple entries. We lowercased hosts, removed leading www. and paths, retained other subdomains and excluded archived rows and replaced keys. This list has no city filter. It cannot measure Rotterdam incidents, company counts, losses or prevalence.'}</p>
    <p><a href={(zh ? '/zh' : '') + '/check/tank-storage-blacklist'}>{zh ? '逐步核对油库与收款人' : 'Verify the terminal and payee step by step'} →</a></p>
    <p>{zh ? '2026-12-16 更正：原目录统计包含了网页说明和页脚链接，不能视为运营商数量。当前目录已排除这些项目，保留名称别名并分别列出不同网站。' :
      'Correction on 16 December 2026. The original directory totals included explanatory text and footer links. They should not be used as an operator count. The current directory excludes those items and preserves aliases and separate websites.'}
      {' '}<a href={catalogPath('directory',zh)}>{zh ? '查看当前运营商目录' : 'View the current operator directory'}</a>
    </p>
    <h2 id="cite">{zh ? '如何引用本次统计' : 'How to cite this snapshot'}</h2>
    <p>{zh ? 'ETI Verify，《2026 年 12 月仓储警示快照》，2026 年 12 月 13 日。原始警示和目录由 Storage Spoofing 发布，主机名去重及交叉比对由 ETI Verify 完成。' :
      'ETI Verify, “December 2026 storage warning snapshot,” 13 December 2026. Storage Spoofing published the original warnings and directory. ETI Verify counted unique hosts and compared the two lists.'}</p>
    <div className={styles.actions}>
      <a href="/research/storage-warnings-2026-12-13.json" download>{zh ? '下载汇总数据与统计口径' : 'Download counts and method'} (JSON)</a>
      <a href="#study-heading">{zh ? '统计快照永久链接' : 'Snapshot permalink'}</a>
    </div>
    <small>{zh ? '2026-12-13 首次发布 · 2026-12-16 更新目录说明 · 2026-12-17 补充引用信息' : 'Published 13 December 2026 · Directory correction 16 December · Citation details added 17 December'}</small>
  </section>
}
