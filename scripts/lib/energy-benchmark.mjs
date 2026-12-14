import { readFile } from 'node:fs/promises'
import { digest, publisher, validateCases } from './energy-sources.mjs'
import { readCorpus } from './energy-corpus.mjs'

export const minimum = {events:1000,questions:5000,facts:5000,documents:1500,blindPairs:500}
const requireValue=(ok,message)=>{if (!ok) throw Error(message)}
const clean=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')
const count = rows=>Object.fromEntries(Object.entries(Object.groupBy(rows,x=>x)).map(([k,v])=>[k,v.length]))
const load = async path=>JSON.parse(await readFile(new URL('../../data/energy-evidence/'+path+'.json',import.meta.url),'utf8'))

// One independent target per event. The two languages and related questions never multiply the denominator.
function vessel(item,group) {
  const [{row:u},{row:c},us]=group
  const {imo,name,id}=u
  const q=(e,zh,en)=>({n:item.questions.findIndex(x=>x.evidence===e)+1,zh,en})
  if (item.tags.includes('Build year mismatch')) return q('built',
    `我要核验 ${name}（IMO ${imo}）的船龄，英国和加拿大对这条船的建造年份有分歧吗？`,
    `I am checking the age of ${name}, IMO ${imo}. Can I reconcile the construction years in the British and Canadian records?`)
  if (item.tags.includes('Name mismatch')) return q('name',
    `租约写 ${name}，加拿大名单却写 ${c.name}。核对油气运输船 IMO ${imo} 时能据此排除命中吗？`,
    `The fixture names ${name} but Canada lists ${c.name}. Can I dismiss a potential UK tanker match on IMO ${imo} because the names differ?`)
  if (item.tags.includes('Flag discrepancy')) return q('flag',
    `IMO ${imo} 的船旗资料不一致。美国财政部的 2025 年公告和英国历史名单各写了什么？`,
    `The flag on the particulars for IMO ${imo} is disputed. What flags did the January 2025 Treasury release and the UK entry report?`)
  if (us) return q('us',
    `查 ${c.name}（IMO ${imo}）的历史黑名单记录时，美国 2025 年 1 月的油轮公告和加拿大名单能对应吗？`,
    `Does the January 2025 US tanker announcement provide a second identity check for Canada’s ${c.name}, IMO ${imo}?`)
  const tests=[
    q('entry',`准备租用 ${name}（IMO ${imo}）。查英国历史制裁记录该找哪一条，首次列入日期是哪天？`,
      `Before chartering ${name}, IMO ${imo}, which UK ship reference and original action date belong in the file?`),
    q('grounds',`交易对手说 ${id} 仅涉及船东。英国对 ${name} 的历史列名理由涉及什么能源运输？`,
      `Our broker says ${id} is just about an owner. What energy cargo activity does the UK cite for the vessel ${name}?`),
    q('built',`加拿大船舶清单对 ${c.name}（IMO ${imo}）记载的建造年份是多少，能作为唯一匹配依据吗？`,
      `Which construction year can I take from the Canadian table for ${c.name}, IMO ${imo}, and is it a unique identifier?`),
    q('name',`我拿到的船名是 ${name}，IMO 为 ${imo}。英国和加拿大的历史名单能交叉验证这条船吗？`,
      `A seller gave me ${name} with IMO ${imo}. Is there an exact identifier match across UK and Canadian ship records?`),
    q('type',`卖家用加拿大对 IMO ${imo} 的船型登记证明这次装的货。记录里是什么船型，它能证明货物吗？`,
      `The seller points to the Canadian ship type for IMO ${imo} as proof of cargo. Which category is recorded and what can it establish?`),
    q('flag',`英国 ${id} 记录的 ${name} 挂什么旗，核实一份租船报价还需什么？`,
      `Which flag is associated with ${name} in UK reference ${id}, and what further confirmation would a charterer need?`),
  ].filter(t=>t.n>0)
  return tests[Number(imo)%tests.length]
}

function gas(item,byId) {
  const q=(entry,zh,en)=>({n:item.questions.indexOf(entry)+1,zh,en})
  const [r,prior]=item.sources.map(s=>byId.get(s.url)).filter(x=>x&&!x.effective)
  const {holder,order,docket}=r
  const find=(ending,support)=>item.questions.find(x=>x.evidence.endsWith('-'+ending) &&
    (!support || x.support?.includes(support)))
  const term=find('term')
  if (term.support?.some(k=>k.endsWith('-vacated'))) return q(term,
    `${holder} 拿出美国第 ${order} 号天然气许可的原件。后续决定是否改变了可依赖的截止时间？`,
    `I have the original US gas Order ${order} for ${holder}. Did a later order cut short its printed term?`)
  if (r.vacated) return q(find('prior'),
    `核对 ${holder} 的第 ${order} 号天然气许可时，应查哪项被撤销的旧许可？`,
    `While reviewing gas trade Order ${order} for ${holder}, which earlier authority should I mark as vacated?`)
  if (prior) {
    const older='doe-'+prior.order.toLowerCase()+'-'
    if (find('cap',older+'cap')) return q(find('cap',older+'cap'),
      `${holder} 的两份美国天然气许可 ${prior.order} 和 ${order} 数量不同。相差多少十亿立方英尺？`,
      `The US gas volumes quoted for ${holder} in orders ${prior.order} and ${order} differ. What is the change in Bcf?`)
    if (find('route',older+'route')) return q(find('route',older+'route'),
      `${holder} 提供了第 ${prior.order} 号和第 ${order} 号文件，天然气品类或运输方向的授权范围有哪些区别？`,
      `How do the products, direction or geographic scope differ between US gas orders ${prior.order} and ${order} for ${holder}?`)
    if (find('term',older+'term')) return q(find('term',older+'term'),
      `${holder} 的两份等量天然气文件 ${prior.order} 和 ${order} 分别写了哪段时间？`,
      `I found the same volume for ${holder} under gas orders ${prior.order} and ${order}. How do their original periods compare?`)
  }
  const choices=[
    q(find('holder'),`中介发来美国天然气文件 ${docket}，我该核对的持有人和签发日期是什么？`,
      `A gas broker sent US docket ${docket}. Which holder and issue date should the copy show?`),
    q(find('cap'),`${holder} 用第 ${order} 号文件证明有气可交。文件上写了多少，能当作库存证明吗？`,
      `What volume does US gas Order ${order} give ${holder}, and could a seller present it as proof of stock?`),
    q(term,`收到 ${holder} 第 ${order} 号美国天然气许可的扫描件。按原文，哪天开始、哪天结束？`,
      `What start and end dates should be on a scan of ${holder}’s original US gas Order ${order}?`),
    q(find('route'),`美国第 ${order} 号天然气文件允许 ${holder} 做哪个方向的贸易？哪些地方在标题内？`,
      `Which direction of gas trade and which geographical references appear in US Order ${order} for ${holder}?`),
    q(find('transport'),`有人拿 ${holder} 的天然气文件 ${order} 支持运输安排。正文 A 段实际提及哪些运输方式？`,
      `Which transport methods can I actually find in paragraph A of US gas Order ${order} issued to ${holder}?`),
  ].filter(t=>t.n>0)
  return choices[Number(order)%choices.length]
}

export function links(item,q) {
  return [q.evidence,...q.support??[]].map(key=>{
    const fact=item.facts.find(f=>f.id===key)
    const src=fact && item.sources.find(s=>s.id===fact.ref)
    requireValue(src && publisher(src.url) && fact.locator.trim(),'Broken citation '+item.event+' '+key)
    return {key,claim:fact.fact,locator:fact.locator,publisher:publisher(src.url),date:src.date,url:src.url}
  })
}

// Keep generic discovery (no known case, vessel, licence or brand) separate
// from evidence retrieval. Otherwise hundreds of identifiers can dominate the result.
function discoveryProbes(items,probes) {
  const byGuide=new Map()
  for (const item of items) {
    for (const [n,q] of item.questions.entries()) {
      if(!q.guide)continue
      const {path,zh}=q.guide
      if(!byGuide.has(path))byGuide.set(path,[])
      byGuide.get(path).push({event:item.event,zh,en:q.question,
        path:'/case/'+item.path+'#question-'+(n+1),sources:links(item,q).map(f=>f.url)})
    }
  }
  for(const col of ['id','path','zh','en'])assertUnique(probes,p=>p[col],'discovery '+col)
  requireValue(byGuide.size===probes.length && probes.length>0,'Unmapped guide')
  return probes.map(p=>{
    const examples=byGuide.get(p.path)
    requireValue(examples?.length && ['tool','verification'].includes(p.intent) && p.criterion?.trim() &&
      !/https?:|\bETI\b|etiverify|\d{7}/i.test(p.zh+p.en) && /[\u3400-\u9fff]/.test(p.zh) && /[A-Za-z]/.test(p.en),
      'Missing guide or invalid discovery prompt '+p.id)
    return {...p,examples,evidence:[...new Set(examples.flatMap(row=>row.sources))].map(url=>({url}))}
  })
}

export async function benchmark(items=undefined) {
  items=items??await readCorpus()
  const [manual,groups,orders]=await Promise.all(['prompts','ships','gas'].map(load))
  const ships=new Map(groups.map(g=>[g[0].row.imo,g]))
  const gasOrders=new Map(orders.map(g=>[g.url,g]))
  const blind=items.map(item=>{
    const kind=item.event.startsWith('uk-ship-')?'vessel':item.event.startsWith('us-doe-gas-')?'gas':'editorial'
    const p=kind==='vessel'?vessel(item,ships.get(item.sources[0].key)):
      kind==='gas'?gas(item,gasOrders):manual[item.event]
    const qa=p && item.questions[p.n-1]
    requireValue(qa && p.zh && p.en,'Missing prompt '+item.event)
    return {id:'Q-'+digest(item.event).slice(0,12),kind,zh:p.zh,en:p.en,event:item.event,
      path:'/case/'+item.path+'#question-'+p.n,answer:qa.answer,evidence:links(item,qa)}
  }).sort((a,b)=>a.id.localeCompare(b.id,'en'))
  requireValue(Object.keys(manual).length===blind.filter(t=>t.kind==='editorial').length,'Unexpected manual prompt count')
  return {items,blind,discovery:discoveryProbes(items,await load('discovery'))}
}

function assertUnique(rows,key,name) {
  const seen=new Set()
  for (const row of rows) {
    const value=clean(key(row))
    requireValue(value && !seen.has(value),'Duplicate or empty '+name+' '+key(row).slice(0,120))
    seen.add(value)
  }
  return seen
}

export function audit({items,blind,discovery=[]},targets=minimum) {
  validateCases(items)
  const facts=items.flatMap(i=>i.facts), questions=items.flatMap(i=>i.questions)
  const sourceMap=new Map(), byHash=new Map()
  const events=new Map(items.map(i=>[i.event,i]))
  const vessels=items.filter(i=>i.stage==='Ship specification')
  assertUnique(vessels,i=>i.sources[0].key,'vessel IMO')
  const questionKeys=assertUnique(questions,x=>x.question,'question')
  assertUnique(questions,x=>x.answer,'answer')
  assertUnique(facts,x=>x.fact,'fact')
  const totals={events:items.length,questions:questions.length,facts:facts.length,blindPairs:blind.length}
  let traced=0,multiple=0
  for(const item of items) {
    for(const source of item.sources) {
      if (source.sha256) {
        requireValue(!byHash.has(source.sha256)||byHash.get(source.sha256)===source.url,'Same document at multiple URLs')
        byHash.set(source.sha256,source.url)
      }
      const prev=sourceMap.get(source.url)
      requireValue(!prev || (source.date===prev.date && source.sha256===prev.sha256 &&
        Boolean(source.key)===Boolean(prev.key)),'Inconsistent source version '+source.url)
      sourceMap.set(source.url,source)
    }
    for(const q of item.questions) {
      const refs=links(item,q)
      if (new Set(refs.map(r=>r.url)).size>1) multiple++
      traced++
    }
  }
  totals.documents=sourceMap.size
  for(const col of ['zh','en','event','id','path']) assertUnique(blind,t=>t[col],'prompt '+col)
  requireValue(items.length===blind.length,'Missing benchmark event')
  for (const b of blind) {
    const item=events.get(b.event)
    const n=Number(b.path.split('#question-')[1]), qa=item?.questions[n-1]
    requireValue(qa && b.path==='/case/'+item.path+'#question-'+n && qa.answer===b.answer &&
      digest(links(item,qa))===digest(b.evidence),'Stale answer key '+b.event)
    requireValue(!questionKeys.has(clean(b.en)) && /[\u3400-\u9fff]/.test(b.zh) && /[A-Za-z]/.test(b.en) &&
      !/https?:|etiverify|\/case\//i.test(b.zh+b.en),'Leaked or copied prompt '+b.event)
  }
  for (const [key,value] of Object.entries(targets)) requireValue(totals[key]>=value,'Below minimum '+key+' '+totals[key]+'/'+value)
  requireValue(traced===questions.length && traced>0,'Missing citations')
  requireValue(discovery.length>0 && digest(discoveryProbes(items,discovery))===digest(discovery),'Missing discovery evidence')
  return {discovery:{pairs:discovery.length,toolRequests:discovery.filter(p=>p.intent==='tool').length,guideQuestions:discovery.flatMap(p=>p.examples).length},
    discoveryDigest:digest(discovery),totals,minimum:targets,traced,multiDocumentQuestions:multiple,traceability:traced/questions.length,
    sourceFilesWithByteHash:byHash.size,
    questionsByKind:count(blind.flatMap(b=>events.get(b.event).questions.map(()=>b.kind))),
    factsByKind:count(blind.flatMap(b=>events.get(b.event).facts.map(()=>b.kind))),
    documentsByKind:Object.fromEntries(['editorial','vessel','gas'].map(kind=>[kind,
      new Set(blind.filter(b=>b.kind===kind).flatMap(b=>events.get(b.event).sources.map(s=>s.url))).size])),
    eventsByKind:count(blind.map(b=>b.kind)),
    eventsByStage:count(items.map(i=>i.stage)),documentsByPublisher:count([...sourceMap.keys()].map(publisher)),
    corpusDigest:digest(items),testDigest:digest(blind),externalMeasurements:0}
}
