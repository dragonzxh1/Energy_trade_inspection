import {parse} from 'csv-parse/sync'
import {plan} from './geo-monitor.mjs'
import {digest} from './energy-sources.mjs'

export function publicQuestions(discovery, full) {
  return plan(discovery,digest(discovery),['manual:free'],full).map(({id,language,question}) => {
    if (!/^D\d\d$/.test(id) || !question?.trim() || /etiverify|\bETI\b|https?:|site:/i.test(question))
      throw Error('Expected a public, brand-free prompt')
    return {id, language, question}
  })
}

const units = n => Number.isSafeInteger(n) && n >= 0
export function budget(snapshot, reserved, confirmedOff) {
  const {account:a, key:k} = snapshot ?? {}
  if (a?.current_plan !== 'Researcher' || a.plan_limit !== 1000 || !units(a.plan_usage) ||
      !units(k?.usage) || k.usage > a.plan_usage || a.paygo_usage !== 0 ||
      (a.paygo_limit !== 0 && a.paygo_limit !== null) || a.paygo_enabled === true)
    return 'unknown-plan-or-paid-usage'
  if (!confirmedOff && a.paygo_enabled !== false) return 'confirm-paygo-off'
  if (a.plan_usage >= 400 || !units(reserved) || reserved >= 400) return 'reserve-600'
  if (k.limit !== null && (!units(k.limit) || k.limit <= k.usage)) return 'key-limit'
  return 'ok'
}

export function searchBody(query) {
  return {query,search_depth:'basic',auto_parameters:false,max_results:10,include_answer:false,
    include_raw_content:false,include_images:false,include_usage:true}
}

export function candidates(data) {
  if (!Array.isArray(data?.results) || data.usage?.credits !== 1) throw Error('Unconfirmed one-credit response')
  const hosts = new Set(), eti = new Set()
  for (const {url} of data.results) {
    const u = new URL(url)
    if (!['http:','https:'].includes(u.protocol) || u.username || u.password) continue
    const host = u.host.replace(/^www\./,'')
    hosts.add(host)
    if (host === 'etiverify.com') eti.add(u.pathname)
  }
  return {hosts:[...hosts],eti:[...eti]}
}

function count(value) {
  const n = String(value).trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(n) || !units(Number(n.replaceAll(',','')))) throw Error('Invalid count')
  return Number(n.replaceAll(',',''))
}
export function webmasterCsv(text, provider) {
  const rows = parse(text,{bom:true,trim:true,skip_empty_lines:true})
  const headers = rows.shift()?.map(x=>x.toLowerCase())
  if (!headers?.length || !rows.length) throw Error('Empty export')
  const col = labels => {
    const i = headers.findIndex(h => labels.includes(h))
    if (i < 0) throw Error('Missing '+labels[0])
    return i
  }
  const page = col(['page','pages','url','page url','top pages','cited page','cited pages','页面','网页','热门网页','引用页面','被引用页面'])
  const metrics = provider === 'bing' ? {citations:col(['citations','total citations','citation count','引用','引用次数','总引用次数'])}
    : {clicks:col(['clicks','点击次数','点击量']),impressions:col(['impressions','展示次数','展示量'])}
  const totals = Object.fromEntries(Object.keys(metrics).map(k=>[k,0]))
  const seen = new Set()
  for (const row of rows) {
    const u = new URL(row[page])
    if (!['https:','http:'].includes(u.protocol) || u.username || u.password ||
        !['etiverify.com','www.etiverify.com'].includes(u.host) || seen.has(u.href)) throw Error('Non-ETI or duplicate URL')
    seen.add(u.href)
    for (const [k,i] of Object.entries(metrics)) totals[k] += count(row[i])
  }
  return {pages:seen.size,exportedPageTotals:totals}
}

export async function googleAI(token, property, startDate, endDate, send=fetch) {
  if (!['sc-domain:etiverify.com','https://etiverify.com/','https://www.etiverify.com/'].includes(property))
    throw Error('Not an ETI property')
  const res = await send('https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(property)+'/searchAnalytics/query',{
    method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({scope:'generativeAi',type:'web',startDate,endDate,dimensions:['date'],dataState:'final'}),
    redirect:'error',signal:AbortSignal.timeout(20000),
  })
  if (!res.ok) throw Error('Search Console HTTP '+res.status)
  const {rows=[]} = await res.json()
  const result = rows.map(r=>{
    if (!/^\d{4}-\d\d-\d\d$/.test(r.keys?.[0]) || !units(r.clicks) || !units(r.impressions) || 'position' in r)
      throw Error('Unexpected AI response')
    return {date:r.keys[0],clicks:r.clicks,impressions:r.impressions}
  })
  return {startDate,endDate,property,days:result,status:result.length?'ok':'no-data'}
}
