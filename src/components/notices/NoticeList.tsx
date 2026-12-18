'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { catalogPath, inputHost, noticePath, type CatalogPage, type NoticeFilter } from '@/lib/verification'
import { FeedStatus, NoticeEvidence } from './NoticeEvidence'
import s from './notices.module.css'

// One in-memory return point. Never put a private search, email, or browser
// identifier in URLs, storage, history.state, or server-side analytics.
let returnTo: { path: string; term: string; filter: NoticeFilter; page: number; y: number; until: number } | null = null

export default function NoticeList({ initial, zh }: { initial: CatalogPage, zh: boolean }) {
  const pathname = usePathname()
  const [data, setData] = useState(initial)
  const [query, setQuery] = useState('')
  const [applied, setApplied] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [signIn, setSignIn] = useState(false)
  const { kind, filter, page, total, available, hosts, rows, limit } = data
  const storage = kind === 'storage', fuel = kind === 'fuel'
  const pages = Math.ceil(total / limit)
  const t = (en: string, cn: string) => zh ? cn : en
  const filters = {
    all: t('All records','全部'), host: t('With host','含域名'),
    name: t('Name only','仅名称'), conflict: t('Directory conflict','目录冲突'),
  }
  useEffect(() => {
    const point = returnTo
    returnTo = null
    if (point && point.path === catalogPath(initial.kind, zh) && point.until > Date.now()) {
      void load(point.term,point.filter,point.page,point.y)
    }
  }, [initial.kind, zh])

  async function load(value: string, filter: NoticeFilter, page: number, restoreY?: number) {
    if (busy) return
    const host = inputHost(value)
    if ((/[@/:?#]/.test(value) && !host) || (fuel && host)) {
      setError(fuel ? t('Enter a name. This source contains name leads only.','此来源仅含名称线索，请输入名称。') :
        t('Enter a company name or domain.','请填写公司名称或域名。'))
      return
    }
    const term = host ?? value.trim()
    setQuery(term)
    setError('')
    setSignIn(false)
    setBusy(true)
    try {
      const res = await fetch('/api/blacklist',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({kind,filter,value:term,page})})
      if (res.status === 401) { setSignIn(true); return }
      if (res.status === 403) { setError(t('Verify your email to search notices.','请先验证邮箱再查询警示。')); return }
      if (res.status === 429) { setError(t('Monthly query limit reached. Upgrade for more queries.','本月查询次数已用完，请升级套餐。')); return }
      if (!res.ok) throw new Error()
      setData(await res.json())
      setApplied(term)
      if (restoreY !== undefined) requestAnimationFrame(() => window.scrollTo(0,restoreY))
      else if (page !== data.page) document.getElementById('notice-search')?.scrollIntoView()
    } catch { setError(t('Search unavailable. Retry shortly.','当前查询不可用，请稍后重试。')) }
    finally { setBusy(false) }
  }
  return <>
    <form className={s.search} id="notice-search" onSubmit={e=>{ e.preventDefault(); void load(query,filter,1) }}>
      <label htmlFor="notice-input">{fuel ? t('Name in the notice','警示记录名称') : t('Search by name or full domain','按名称或完整域名检索')}</label>
      <div>
        <input type="search" autoComplete="off" value={query} disabled={busy} id="notice-input" maxLength={253}
          placeholder={fuel ? t('Company name','公司名') : t('Name or example.com','名称或 example.com')} onChange={e=>setQuery(e.target.value)} />
        <button disabled={busy}>{busy ? '…' : t('Search','查询')}</button>
        <button type="button" disabled={busy} onClick={()=>load('','all',1)}>{t('Reset','重置')}</button>
      </div>
      {!fuel && <small>{t('Only the host is compared. Paths and email accounts are excluded.','仅核对域名，不核验网址路径或邮箱账户。')}</small>}
    </form>
    {storage && <div className={s.filters}>
      {(Object.keys(filters) as NoticeFilter[]).map(k=><button key={k} aria-pressed={filter===k} disabled={busy}
        onClick={()=>load(query,k,1)}>{filters[k]}</button>)}
    </div>}
    {error && <p role="alert" className={s.alert}>{error}</p>}
    {signIn && <p role="alert" className={s.alert}><Link href={'/sign-in?callbackUrl=' + encodeURIComponent(pathname)}>{t('Sign in to search notices','请先登录再查询警示')}</Link></p>}
    <div aria-busy={busy} hidden={!!error} onClickCapture={event=>{
      if (event.ctrlKey || event.metaKey || event.shiftKey || !(event.target instanceof Element)) return
      const link = event.target.closest('a')
      if (link?.origin === location.origin && link.pathname.includes('/blacklist/')) {
        returnTo = { path:catalogPath(kind,zh), term:applied, filter, page, y:window.scrollY, until:Date.now()+600000 }
      }
    }}>
      <p role="status" className={s.tally}>
        <b>{total.toLocaleString('en-US')} {t('results','条结果')}</b>
        <span>{available.toLocaleString('en-US')} {t('records','条记录')}{!fuel && ' · '+hosts.toLocaleString('en-US')+' '+t('distinct hosts','个独立域名')}</span>
      </p>
      {!rows.length && <p className={s.empty}>{!available ? t('This list is unavailable.','此名单当前不可用。') :
        t('No matches within these filters. This does not verify a business.','当前筛选条件下无匹配，不能据此确认企业可信。')}</p>}
      {data.lookup && <NoticeEvidence result={data.lookup} zh={zh} />}
      <ul className={s.rows}>{rows.map(row=>
        <li key={row.key}><Link href={noticePath(row,zh)} prefetch={false}>
          <b>{row.label || t('Notice without a public name','无公开名称的记录')}</b>
          {!fuel && <code>{row.host || t('No host provided','未列明域名')}</code>}
          <span className={row.conflict ? s.alert : undefined}>{row.conflict ? t('Conflict · review','冲突待核对') : t('View record','查看详情')} →</span>
        </Link></li>)}</ul>
      {pages>1 && <nav aria-label={t('Pages','分页')} className={s.pages}>
        <button disabled={busy || page===1} onClick={()=>load(applied,filter,page-1)}>← {t('Previous','上一页')}</button>
        <span>{page} / {pages}</span>
        <button disabled={busy || page>=pages} onClick={()=>load(applied,filter,page+1)}>{t('Next','下一页')} →</button>
      </nav>}
    </div>
    <FeedStatus feeds={data.feeds} zh={zh} />
  </>
}
