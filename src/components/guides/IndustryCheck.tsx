'use client'

import { useState } from 'react'
import Link from 'next/link'
import { BrowseNotices, NoticeEvidence } from '@/components/notices/NoticeEvidence'
import type { IndustryResult } from '@/lib/verification'
import styles from './guide.module.css'

export default function IndustryCheck({ zh }: { zh: boolean }) {
  const [result, setResult] = useState<IndustryResult>()
  const [signIn, setSignIn] = useState(false)
  const [busy, setBusy] = useState(false)
  return <section className={styles.lookup}>
    <h2>{zh ? '查行业警示' : 'Check industry notices'}</h2>
    <form method="post" onSubmit={async event => {
      event.preventDefault()
      const value = event.currentTarget.querySelector('input')!.value
      setResult(undefined)
      setSignIn(false)
      setBusy(true)
      try {
        const response = await fetch('/api/industry-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value }) })
        if (response.status === 401) { setSignIn(true); return }
        const responseBody = await response.json()
        setResult(responseBody?.status ? responseBody : { status: 'incomplete' })
      } catch { setResult({ status: 'incomplete' }) } finally { setBusy(false) }
    }}>
      <label htmlFor="industry">{zh ? '英文公司名或域名' : 'Company name or domain'}</label>
      <div><input id="industry" required maxLength={253} disabled={busy} autoComplete="off" placeholder="example.com" onChange={() => { setResult(undefined); setSignIn(false) }} />
        <button disabled={busy}>{busy ? '…' : zh ? '查询' : 'Check'}</button></div>
    </form>
    <div role="status" aria-live="polite">
      {signIn && <p><Link href="/sign-in">{zh ? '请先登录，再查询行业警示' : 'Sign in to check industry notices'}</Link></p>}
      {result && <NoticeEvidence result={result} zh={zh} />}
    </div>
    <BrowseNotices zh={zh} />
    <p>{zh ? '仅查询 ETI 收录的仓储与燃料行业警示及仓储目录。正式制裁需单独查询。' : 'Covers imported storage and fuel notices and the terminal directory. Sanctions require a separate check.'}</p>
    <a href="/search">{zh ? '查公司或船舶档案 →' : 'Search company and vessel profiles →'}</a>
  </section>
}
