'use client'

import { useState } from 'react'
import { references } from '@/lib/guides'
import styles from './guide.module.css'

const labels = {
  invalid: ['Enter a distinctive Latin-script company name or a bare domain without an email or URL.', '请填写有辨识度的英文公司名或纯域名，勿填邮箱或网址。'],
  incomplete: ['Check incomplete. Verify with the sources below.', '检查未完成，请查看下方原始来源。'],
  domain_match: ['Exact reported domain. Pause and contact the operator independently.', '与警示域名完全匹配，请暂停并独立联系运营商。'],
  review: ['Possible name match or conflicting evidence. Verify identity.', '疑似同名或证据冲突，请复核身份。'],
  clear: ['No matching industry warning found. This does not establish legitimacy.', '未查到匹配的行业警示，仍需独立核实。'],
}
type Result = { status: keyof typeof labels, matches?: (keyof typeof references)[], incomplete?: boolean, synced?: string, directory?: boolean }

export default function IndustryCheck({ zh }: { zh: boolean }) {
  const [result, setResult] = useState<Result>()
  const [busy, setBusy] = useState(false)
  return <section className={styles.lookup}>
    <h2>{zh ? '查行业警示' : 'Check industry notices'}</h2>
    <form method="post" onSubmit={async event => {
      event.preventDefault()
      const value = event.currentTarget.querySelector('input')!.value
      setResult(undefined)
      setBusy(true)
      try {
        const response = await fetch('/api/industry-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value }) })
        setResult(await response.json())
      } catch { setResult({ status: 'incomplete' }) } finally { setBusy(false) }
    }}>
      <label htmlFor="industry">{zh ? '英文公司名或域名' : 'Company name or domain'}</label>
      <div><input id="industry" required maxLength={253} disabled={busy} autoComplete="off" placeholder="example.com" onChange={() => setResult(undefined)} />
        <button disabled={busy}>{busy ? '…' : zh ? '查询' : 'Check'}</button></div>
    </form>
    <div role="status" aria-live="polite">{result && <>
      <p><strong>{labels[result.status][zh ? 1 : 0]}</strong></p>
      {result.directory && <p>{zh ? '存在目录域名记录，仍请核实联系人授权。' : 'Directory domain recorded. Confirm the contact’s authority.'}</p>}
      {result.incomplete && result.status !== 'incomplete' && <p>{labels.incomplete[zh ? 1 : 0]}</p>}
      {result.matches?.map(k => <p key={k}><a href={references[k][1]}>{references[k][0]}</a></p>)}
      {result.synced && <small>{zh ? '所查名单中最早的同步时间' : 'Oldest list sync'} · {new Date(result.synced).toISOString().slice(0, 16).replace('T',' ')} UTC</small>}
    </>}</div>
    <p>{zh ? '仅查询 ETI 收录的仓储与燃料行业警示及仓储目录。正式制裁需单独查询。' : 'Covers imported storage and fuel notices and the terminal directory. Sanctions require a separate check.'}</p>
    <a href="/search">{zh ? '查公司或船舶档案 →' : 'Search company and vessel profiles →'}</a>
  </section>
}
