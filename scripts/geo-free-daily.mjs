import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {webmasterCsv,googleAI,publicQuestions} from './lib/geo-free.mjs'
import {validDate} from './lib/energy-sources.mjs'

const root='reports/geo-free', web=root+'/webmasters'
const date=n=>new Date(Date.now()+28800000-n*86400000).toISOString().slice(0,10)
const day=date(0), yesterday=date(1)
const json=async path=>JSON.parse(await readFile(path,'utf8'))
const save=(path,data)=>writeFile(path,JSON.stringify(data,null,2)+'\n')
const run=process.argv[2]==='run'
if (!run && process.argv[2]!=='report') throw Error('Expected run or report')
await mkdir(web,{recursive:true})
const problems=[]
const tv=root+'/tavily/'+day.slice(0,7)+'/'+day
const crawl=root+'/crawl/'+yesterday+'.json'
async function optional(path){
  try {return await json(path)} catch(e){if(e.code!=='ENOENT') throw e}
}
if(run){
  for(const [name,skip] of [['crawl',(await optional(crawl))?.complete],['tavily',await optional(tv+'/summary.json')]]){
    if(skip) continue
    const result=spawnSync(process.execPath,['--use-env-proxy',fileURLToPath(new URL('geo-'+name+'.mjs',import.meta.url)),'daily'],
      {encoding:'utf8',windowsHide:true,timeout:850000})
    if(result.status!==0){
      const reason=result.stderr?.match(/HTTP \d{3}|reserve-600|key-limit|unknown-plan-or-paid-usage|Unconfirmed prior request|Account or public question list changed|ETI log read failed/)?.[0]
      problems.push(name+' '+(reason||'未完成，请检查本机网络及配置'))
    }
  }
  if(process.env.ETI_GSC_READONLY_TOKEN){
    try {
      const report=await googleAI(process.env.ETI_GSC_READONLY_TOKEN,'sc-domain:etiverify.com',date(8),date(2))
      await save(web+'/google-daily-'+day+'.json',report)
    } catch {problems.push('Google AI 只读查询失败')}
  }
}
const lines=['# ETI 免费监测日报 · '+day,'','北京时间。抓取、检索候选、搜索展示和回答引用分开统计。','',
  '## Tavily 检索候选','']
const state=await optional(tv+'/summary.json')
if(state){
  lines.push('前 10 条中出现 ETI 的题目数为 '+state.hitIds.length+' / '+state.questions.length+'。'+
    '账户接口显示已用 '+state.after.used+'，按量用量 '+state.after.paygo+'。本地保守估算已用 '+state.conservativeUsed+'，剩余 '+(1000-state.conservativeUsed)+'。')
  if(state.hitIds.length) lines.push('',state.hitIds.join('、'))
}else{
  const n=(await readdir(tv).catch(()=>[])).filter(f=>/^D\d\d-(zh|en)\.json$/.test(f)).length
  lines.push('已落盘 '+n+' 题，今日尚无完整统计。')
}
const log=await optional(crawl)
lines.push('','## '+yesterday+' 服务器抓取','')
if(log){
  lines.push('日志覆盖'+(log.complete?'完整':'不完整')+'。多站共用日志，仅列出来源 IP 与公开网段匹配且返回 200 的路径，无法确认全部属于 ETI。','',
    '|来源|路径类别|请求|不同路径|','|---|---|---:|---:|')
  for(const r of log.rows.filter(r=>r.confidence==='matched'&&r.status===200))
    lines.push('|'+[r.bot,r.category,r.requests,r.paths].join('|')+'|')
  const unavailable=Object.keys(log.rangeStatus).filter(k=>log.rangeStatus[k]==='unverified')
  if(unavailable.length) lines.push('','未核实网段的来源有 '+unavailable.join('、'))
}else lines.push('尚无可用日志。')
lines.push('','## 站长后台','')
const reports=[]
for(const f of (await readdir(web)).sort().reverse()){
  const m=/^(google|bing)-ai-(\d{4}-\d\d-\d\d)_(\d{4}-\d\d-\d\d)\.csv$/.exec(f)
  if(!m) continue
  try{
    if(!validDate(m[2])||!validDate(m[3])||m[2]>m[3]) throw Error()
    const data=webmasterCsv(await readFile(web+'/'+f,'utf8'),m[1])
    reports.push({provider:m[1],start:m[2],end:m[3],...data})
  }catch{problems.push('导出数据不符合要求 '+f)}
}
await save(web+'/page-totals.json',reports)
for(const p of ['google','bing']){
  const r=reports.filter(r=>r.provider===p).sort((a,b)=>b.end.localeCompare(a.end)||b.start.localeCompare(a.start))[0]
  const label=p==='google'?'Google AI':'Bing AI'
  if(!r){lines.push('- '+label+' 暂无页面明细，数据未知。');continue}
  const t=r.exportedPageTotals
  lines.push('- '+label+' '+r.start+' 至 '+r.end+'，导出 '+r.pages+' 页，'+
    (p==='google'?t.impressions+' 次展示，'+t.clicks+' 次点击。':t.citations+' 次引用。'))
}
const api=await optional(web+'/google-daily-'+day+'.json')
if(api) lines.push('- Google AI 接口 '+api.startDate+' 至 '+api.endDate+'，'+(api.days.length?
  api.days.reduce((s,r)=>s+r.impressions,0)+' 次展示，'+api.days.reduce((s,r)=>s+r.clicks,0)+' 次点击。':'数据未知。'))
lines.push('','各时间段单独统计。授权登录仅用于本次读数，导出文件不会自动刷新。','',
  '## 免费网页抽样','')
const rounds=(await readdir('reports/geo').catch(()=>[])).filter(s=>/^(pilot|web)-\d{8}$/.test(s)).sort((a,b)=>b.slice(-8).localeCompare(a.slice(-8)))
const round=rounds.find(s=>s.slice(-8)<=day.replaceAll('-',''))
const sample=round&&await optional('reports/geo/'+round+'/summary.json')
if(sample){
  const sum=k=>sample.groups.reduce((n,r)=>n+r[k],0)
  lines.push(round+' 共尝试 '+sum('attempts')+' 题次，失败 '+sum('errors')+'，待核 '+sum('pending')+'，可评分 '+sum('reviewed')+'。'+(sum('reviewed')?'详见该轮明细。':'引用率未知。'))
}else lines.push('暂无已汇总的网页抽样。')
const prompts=publicQuestions(await json(new URL('../data/energy-evidence/discovery.json',import.meta.url)),false)
lines.push('','每周四人工复核 Google 与 Bing 的 AI 专项报告，在各平台新会话抽查下列问题，保留完整来源后再评分。','',
  ...prompts.map(q=>'- '+q.id+' '+q.language+' '+q.question))
if(problems.length) lines.push('','## 未完成','',...problems.map(p=>'- '+p))
const md=lines.join('\n')+'\n'
await writeFile(root+'/'+day+'.md',md)
await writeFile(root+'/latest.md',md)
console.log(day,problems.length?problems:'report saved')
if(problems.length) process.exitCode=1
