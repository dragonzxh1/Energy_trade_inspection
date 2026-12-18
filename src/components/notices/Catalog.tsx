import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound, permanentRedirect, redirect } from 'next/navigation'
import Link from 'next/link'
import { auth } from '@/auth'
import Header from '@/components/layout/Header'
import { references } from '@/lib/guides'
import { site } from '@/lib/public-site'
import { listNotices, noticeDetail } from '@/lib/server/notice-catalog'
import { bareHost, catalogPath, displayHost, noticeLabels, noticePath, storageCases, utcStamp, type NoticeKind } from '@/lib/verification'
import { FeedStatus } from './NoticeEvidence'
import NoticeList from './NoticeList'
import s from './notices.module.css'

export type PageProps = { params: Promise<{slug: string[]}> }

const lookup = cache(async (kind: NoticeKind, key: string, host: boolean) => {
  try {
    return await noticeDetail(kind,key,host)
  } catch {
    return 'unavailable' as const
  }
})

const titles = {
  storage: ['Tank storage blacklist','仓储诈骗警示库'],
  directory: ['Storage operator directory','仓储运营商目录'],
  fuel: ['Fuel scam notices','燃料交易警示库'],
}
const intro = {
  storage: ['Compare a website with reported hosts. A notice may name the business being impersonated.', '比对警示域名与交易对方提供的网址。记录中的企业可能是被冒用的一方。'],
  directory: ['Look up operators and website aliases. A directory entry cannot verify an invoice or a payment request.', '查找运营商、别名和目录网站。收录于目录不能证明发票真实或收款人获得授权。'],
  fuel: ['These names come from Fuel Scam Alert’s tank farm and terminal notices. A similar name is a lead for review only.', '名称来自 Fuel Scam Alert 的油库与码头警示。相似名称只提供核对线索，不能据此认定主体。'],
}

async function resolvePage(slug: string[], zh: boolean) {
  const [group, ...path] = slug
  if (group !== 'storage' && group !== 'fuel') notFound()
  const kind: NoticeKind = group==='storage' && path[0]==='directory' ? 'directory' : group
  if (kind==='directory') path.shift()
  const base = catalogPath(kind,zh)
  const byHost = path.length===1
  const key = path.at(-1) || ''
  if (path.length && !byHost && !(path.length===2 && path[0]==='notice')) notFound()
  if (byHost && kind!=='fuel' && bareHost(key) && bareHost(key)!==key) permanentRedirect(base+'/'+bareHost(key))
  const detail = path.length ? await lookup(kind,key,byHost) : undefined
  if (detail===null) notFound()
  if (detail && detail!=='unavailable' && detail.active && !byHost && detail.rows[0].host) {
    permanentRedirect(noticePath(detail.rows[0],zh))
  }
  return { kind, detail, key, byHost, route: base + (path.length ? '/'+path.join('/') : '') } as const
}

export async function noticeMetadata(props: PageProps, zh: boolean): Promise<Metadata> {
  const session = await auth()
  if (!session?.user) {
    return { title: titles.storage[zh ? 1 : 0], robots: { index: false, follow: false } }
  }
  const {kind, detail, key, route} = await resolvePage((await props.params).slug,zh)
  const lang = zh ? 1 : 0
  const path = zh ? route.slice(3) : route
  const active = detail && detail!=='unavailable' && detail.active ? detail : null
  const index = !detail || (!!active && kind==='storage' && storageCases.some(c=>c.warning===key))
  const name = active && (active.rows[0].host || active.rows[0].label)
  return {
    title: (name ? name+' · ' : '') + titles[kind][lang],
    description: intro[kind][lang],
    robots: { index, follow: true },
    alternates: { canonical: site+route, languages: { en: site+path, 'zh-Hans': site+'/zh'+path, 'x-default':site+path } },
  }
}

export async function Catalog(props: PageProps & { zh: boolean }) {
  const { zh } = props
  const slug = (await props.params).slug
  const session = await auth()
  if (!session?.user) {
    redirect('/sign-in?callbackUrl=' + encodeURIComponent((zh ? '/zh' : '') + '/blacklist/' + slug.map(encodeURIComponent).join('/')))
  }
  const { kind, detail, key, route } = await resolvePage(slug,zh)
  const lang = zh ? 1 : 0
  const t = (en: string, cn: string) => zh ? cn : en
  const prefix = zh ? '/zh' : ''
  const data = !detail ? await listNotices(kind,'all','',1).catch(()=>null) : null
  const current = detail && detail!=='unavailable' && detail.active ? detail : null
  const recorded = current?.rows[0]
  const example = kind==='storage' && current && storageCases.find(c=>c.warning===key)
  const otherLang = zh ? route.slice(3) : '/zh'+route
  const title = titles[kind][lang]
  const unavailable = !detail && !data || detail==='unavailable'
  return <>
    <Header />
    <main className={s.main} lang={zh ? 'zh-Hans' : 'en'}>
      <nav className={s.top}>
        <Link href={detail ? catalogPath(kind,zh) : prefix+'/check/company-blacklist'}>
          ← {detail ? title : t('Fraud checks','行业核验')}
        </Link>
        <a href={otherLang} hrefLang={zh?'en':'zh-Hans'}>{zh ? 'English' : '简体中文'}</a>
      </nav>
      <header>
        <small>ETI VERIFY &nbsp; / &nbsp; {detail ? title : t('INDUSTRY RECORDS','行业记录')}</small>
        <h1>{recorded?.host || recorded?.label || title}</h1>
        <p>{intro[kind][lang]}</p>
      </header>
      {unavailable ? <aside className={s.empty} role="alert">
        {t('The records are temporarily unavailable. No conclusion can be drawn.','记录暂时不可用，无法判断是否命中。')}
        {' '}<a href={route}>{t('Retry','重试')}</a>
      </aside> : data ? <>
        <nav className={s.switcher} aria-label={t('Lists','名单')}>
          {(['storage','directory','fuel'] as const).map(k=>
            <Link key={k} prefetch={false} href={catalogPath(k,zh)} aria-current={kind===k ? 'page':undefined}>{noticeLabels[k][lang]}</Link>)}
        </nav>
        <NoticeList initial={data} zh={zh} key={kind} />
      </> : current && recorded ? <>
        <section className={s.finding} data-level={current.conflict?'review':kind}>
          <h2>{current.conflict ? t('Conflicting records · review required','证据冲突 · 需人工复核') :
            kind==='directory' ? t('Listed operator website','目录收录网站') :
            recorded.host ? t('Reported domain · pause and verify','警示域名 · 请暂停并核实') : t('Name lead only','仅有名称线索')}</h2>
          <p>{current.conflict ? t('This host also appears in operator data. Compare the full URL, including the path. Neither entry overrides the other.', '此域名同时出现于警示和运营商资料。两方证据均保留，请核实完整网址及路径。') :
            kind==='directory' ? t('Confirm the person’s authority using a separate contact channel.', '请通过独立渠道确认经办人权限。') :
            t('The report concerns a website or name. It is not a sanctions designation or proof against the named business.','警示针对网站或所用名称。它不代表正式制裁，也不能证明同名企业涉诈。')}</p>
        </section>
        <h2>{t('Evidence in ETI','ETI 收录证据')}</h2>
        {current.rows.map(r=><article key={r.key} className={s.record}>
          <div><small>{noticeLabels[r.kind][lang]}</small>
            <h3>{r.label || t('Contact withheld','已隐去联系方式')}</h3>
            <code>{r.host || t('Domain not provided','未提供域名')}</code>
            {r.kind!==kind && <p><Link href={noticePath(r,zh)}>{t('Open related record','查看关联记录')} →</Link></p>}
          </div>
          <div>
            <small>{t('First observed by ETI','ETI 首次收录')} · {utcStamp(r.first)}</small>
            <small>{t('Last imported','最近导入')} · {utcStamp(r.synced)}</small>
          </div>
        </article>)}
        {example && <aside className={s.compare}>
          <h2>{t('Operator identified in the source','原始来源注明的被冒用运营商')}</h2>
          <strong>{example.operator}</strong> · <code>{displayHost(example.official)}</code>
          <p>{t('Compare every character with the reported host above. This does not verify the sender.','请与上方警示域名逐字符比对。官网信息不能证明发件人身份。')}</p>
          <Link href={prefix+'/guides/tank-storage-spoofing-2026-12'}>{t('Read the documented example','阅读案例分析')} →</Link>
        </aside>}
        <h2>{t('What to check next','下一步核验')}</h2>
        <ol>
          <li>{t('Call the operator using an independently confirmed number. Verify the tank reference, dates and fee.','使用独立确认的电话联系运营商，核实储罐编号、日期和费用。')}</li>
          <li>{t('Confirm the beneficiary and collection authority with the accounts team before payment.','付款前向财务部门核实收款人和收款授权。')}</li>
        </ol>
        <FeedStatus feeds={current.feeds} zh={zh} />
      </> : detail && !detail.active && <aside className={s.empty}>
        <h2>{t('No longer in the active list','当前名单已无此记录')}</h2>
        <p>{utcStamp(detail.removed)} · {t('This entry may have changed or been removed. This does not establish safety.','记录可能已变更或撤下，不能据此确认安全。')}</p>
        <Link href={catalogPath(kind,zh)}>{t('Check current records','查询当前记录')} →</Link>
      </aside>}
      <footer>
        <p>{t('Times refer to data imports, not incident dates.','时间表示数据导入时间，并非事件日期。')} <Link href={prefix+'/guides/how-we-verify'}>{t('Method','核验方法')} →</Link></p>
        <p>{t('Original source','原始来源')} · <a href={current?.sourceUrl ?? references[kind][1]} rel="noreferrer" target="_blank">{references[kind][0]} ↗</a></p>
        {current?.rows.some(r=>r.kind!==kind) && <p>{t('Additional source','其他来源')} · <a href={references[kind==='directory'?'storage':'directory'][1]} rel="noreferrer" target="_blank">{references[kind==='directory'?'storage':'directory'][0]} ↗</a></p>}
        <p>{t('Corrections with a public source','如需更正，请附上公开来源')} · <a href="mailto:support@etiverify.com">support@etiverify.com</a></p>
      </footer>
    </main>
  </>
}
