import Link from 'next/link'
import { catalogPath, noticeLabels, noticePath, utcStamp, type FeedHealth, type IndustryResult, type NoticeRef } from '@/lib/verification'
import s from './notices.module.css'

export function FeedStatus({ feeds, zh }: { feeds?: FeedHealth[], zh: boolean }) {
  if (!feeds?.length) return <p className={s.alert}>{zh ? '未能确认名单更新时间，请稍后复查。' : 'List updates unavailable. Check again later.'}</p>
  const states = {
    missing: zh ? '缺少数据' : 'Missing',
    stale: zh ? '数据已过期' : 'Overdue',
    failed: zh ? '最近更新失败，保留上次记录' : 'Update failed, last records retained',
    current: zh ? '已导入' : 'Imported',
  }
  return <div className={s.feeds}>
    {feeds.map(f => <div key={f.kind} className={f.state === 'current' ? undefined : s.alert}>
      {noticeLabels[f.kind][zh ? 1 : 0]} · {states[f.state]} {f.synced && utcStamp(f.synced)}
    </div>)}
  </div>
}

export function NoticeLinks({ records, zh = false }: { records?: NoticeRef[], zh?: boolean }) {
  if (!records?.length) return null
  const link = (row: NoticeRef) => <Link key={row.key} href={noticePath(row,zh)} prefetch={false} className={s.ref}>
    <small>{noticeLabels[row.kind][zh ? 1 : 0]} · {row.basis === 'name' ? (zh ? '名称线索' : 'Name lead') :
      row.basis === 'official' ? (zh ? '目录域名' : 'Directory host') : (zh ? '域名命中' : 'Exact host')}</small>
    <span>{row.label || (zh ? '查看记录' : 'View notice')} {row.host && <code>{row.host}</code>} →</span>
  </Link>
  return <div className={s.refs}>
    {records.slice(0,3).map(link)}
    {records.length > 3 && <details>
      <summary>{zh ? '其余记录' : 'More records'} ({records.length-3})</summary>
      {records.slice(3).map(link)}
    </details>}
  </div>
}

export function NoticeEvidence({ result, zh = false }: { result: IndustryResult, zh?: boolean }) {
  const labels = {
    invalid: ['Enter a distinctive Latin-script company name or a bare domain without an email or URL.', '请填写有辨识度的英文公司名或纯域名，勿填邮箱或网址。'],
    incomplete: ['Check incomplete. Verify the missing sources.', '检查未完成，请独立核实缺失的来源。'],
    domain_match: ['Exact reported domain. Pause and contact the operator independently.', '与警示域名完全匹配，请暂停并独立联系运营商。'],
    review: ['Possible name match. Verify the legal identity and exact website.', '名称可能相似，请核对登记主体及完整域名。'],
    clear: ['No matching industry warning found. This does not establish legitimacy.', '已查行业名单未发现匹配警示，仍需独立核实。'],
  }
  const title = result.conflict
    ? zh ? '域名同时出现于警示和运营商资料。暂停并复核完整网址、授权和收款人。' :
      'Conflicting records. The reported host also appears in operator data. Check the full URL, authority and payee.'
    : labels[result.status][zh ? 1 : 0]
  return <section className={s.evidence} data-result={result.status}>
    <strong>{title}</strong>
    {result.directory && <p>{zh ? '目录收录不代表经办人获得授权。' : 'Directory domain recorded. Confirm the contact’s authority.'}</p>}
    {result.incomplete && result.status !== 'incomplete' && <p className={s.alert}>{labels.incomplete[zh ? 1 : 0]}</p>}
    {result.truncated && <p>{zh ? '仅显示前 100 条名称候选，请缩小查询范围。' : 'Showing the first 100 name candidates. Narrow your query.'}</p>}
    <NoticeLinks records={result.records} zh={zh} />
    {result.status !== 'invalid' && <FeedStatus feeds={result.feeds} zh={zh} />}
  </section>
}

export function BrowseNotices({ zh = false }: { zh?: boolean }) {
  return <div className={s.browse}>{(['storage','directory','fuel'] as const).map(kind =>
    <Link key={kind} prefetch={false} href={catalogPath(kind,zh)}>{noticeLabels[kind][zh ? 1 : 0]} →</Link>)}</div>
}
