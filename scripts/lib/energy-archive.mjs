import { applyOrderActions, checkRelated } from './energy-order-actions.mjs'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'cheerio'
import { setTimeout as wait } from 'node:timers/promises'
import { digest, download, publisher, validDate, validateCases } from './energy-sources.mjs'
import { holderKey, readOrder, readVacatur, readScannedOrder } from './energy-order-parser.mjs'
import { gasCases } from './energy-gas-cases.mjs'
import { shipCase } from './energy-ship-cases.mjs'
import { ukShips, canadianShips, treasuryShips } from './energy-registers.mjs'
import { DOE, doeIndex, UK_SHIPS, CANADA_SHIPS, US_TANKERS } from './energy-endpoints.mjs'

const sha=b=>createHash('sha256').update(b).digest('hex')
const trim=s=>s.replace(/\s+/g,' ').trim()
const check=(ok,message)=>{if(!ok)throw Error(message)}
const read=(dir,name)=>readFileSync(join(dir,name),'utf8')
const json=(dir,name)=>JSON.parse(read(dir,name))
const put=(dir,name,data)=>writeFileSync(join(dir,name),data,{flag:'wx',mode:0o600})
const byId=(a,b)=>a.order.localeCompare(b.order,'en')
const snapshotFiles=[['uk.xml',UK_SHIPS,48_000_000],['ca6.html',CANADA_SHIPS,8_000_000],['treas6.html',US_TANKERS,3_000_000]]

export function annualIndex(year) {
  check(Number.isInteger(year) && year>=2014 && year<=new Date().getUTCFullYear(),'Invalid archive year')
  if(year>=2023)return doeIndex(year)
  if(year===2014)return DOE+'/hgeo/articles/listing-doefe-authorizations-issued-2014'
  const section=year===2015||year>=2021?'articles/':''
  return DOE+'/hgeo/'+section+'listing-doe'+(year<2022?'fe':'')+'-authorizationsorders-issued-'+year+(year===2018?'-0':'')
}

// A search hit is not enough to attach a later decision to an order.
// Keep old docket matches (including conflicting rows) available for an editor to check.
// Preserve collisions. A reused URL, an erratum or a name change must never
// silently attach to an order just because its number occurs in the index.
export function compareDecisionCover(row,grants,text) {
  const cover=trim(text).toUpperCase().replace(/\s*-\s*/g,'-').replace(/-0+(\d+)-/g,'-$1-')
  const numbers=[...new Set(cover.match(/\b\d{4}-[A-Z]\b/g)||[])]
  const dockets=[...new Set(cover.match(/\b\d{1,2}-\d{1,3}-(?:NG|LNG|CNG)\b/g)||[])]
  const expected=row.id.toUpperCase().match(/\b\d{4}-[A-Z]\b/g)||[]
  const docketMatch=row.matches.every(n=>dockets.includes(grants.get(n).docket.replace(/-0+(\d)/,'-$1')))
  const numberMatch=row.matches.every(n=>new RegExp('\\b'+n+'\\b').test(cover)) && expected.every(n=>numbers.includes(n))
  return {numbers,dockets,numberMatch,docketMatch}
}

function inspectRelated(dir,row,grants,reused) {
  if(row.priority==='index_only')return {...row,review:'index_only'}
  const suffix=sha(row.url).slice(0,12)
  const key=['us-doe-','related-'].map(p=>p+suffix).find(k=>existsSync(join(dir,k+'.json')))
  if(!key)return {...row,review:'no_pdf'}
  const file=json(dir,key+'.json'),original=join(dir,key+'-orig.pdf')
  check(file.url===row.url && /^[a-f0-9]{64}$/.test(file.hash) &&
    (!existsSync(original)||sha(readFileSync(original))===file.hash),'Related PDF mismatch '+row.id)
  const readings=[]
  if(file.pages[0]?.trim())readings.push(file.pages[0])
  else for(const prefix of ['scan1-','scan2-']) {
    const name=prefix+key+'.json'
    if(!existsSync(join(dir,name)))continue
    const scan=json(dir,name)
    check(scan.hash===file.hash && scan.url===row.url,'Unmatched OCR evidence '+row.id)
    readings.push(scan.pages[0])
  }
  const covers=readings.map(page=>compareDecisionCover(row,grants,page))
  const cover=covers[0]
  const review=reused?'shared_pdf':
    !cover || (!file.pages[0]?.trim() && covers.length<2)?'requires_ocr':
    covers.some(c=>digest(c)!==digest(cover))?'scan_disagreement':
    !cover.numberMatch?'check_order_number':!cover.docketMatch?'check_docket':
    row.priority==='docket_conflict'?'index_differs':'review_clause'
  return {...row,review,sha256:file.hash,cover,reading:file.pages[0]?.trim()?'text':'ocr'}
}

export function relatedDecisions(dir,orders,supplements=[]) {
  const known=new Set([...orders,...supplements].map(r=>r.url))
  const grants=new Map(orders.filter(r=>!r.effective).map(r=>[r.order,r]))
  const normal=d=>d.replace(/-0+(\d)/,'-$1')
  const leads=[]
  for(const filename of readdirSync(dir).filter(f=>/^d(?:20\d\d)?\.html$/.test(f)).sort()) {
    const year=filename==='d.html'?2026:Number(filename.slice(1,5))
    const $=load(read(dir,filename))
    check($('link[rel=canonical]').attr('href')===annualIndex(year),'Wrong DOE index '+year)
    for(const row of $('tr').toArray()) {
      const [id,docket,date,holder,description]=$(row).find('th,td').toArray().map(e=>trim($(e).text()))
      if(!id || !docket || !holder)continue
      const matches=[...new Set([...id.matchAll(/\b(\d{4})(?:-[A-Z]+)?\b/gi)].map(m=>m[1]).filter(n=>grants.has(n)))]
      if(!matches.length)continue
      const href=$(row).find('a[href]').first().attr('href')
      const url=officialDocument(href,true)
      if(url && known.has(url))continue
      const dockets=new Set(docket.split(/[^0-9A-Z-]/).map(normal))
      const confirmedNumbers=matches.filter(m=>dockets.has(normal(grants.get(m).docket)))
      leads.push({year,id,docket,date,holder,description,url:url||annualIndex(year),matches,
        priority:!url?'index_only':confirmedNumbers.length===matches.length?'check_original':'docket_conflict'})
    }
  }
  const byLink=Map.groupBy(leads,r=>r.url)
  return leads.map(row=>inspectRelated(dir,row,grants,byLink.get(row.url).length>1))
}

function officialDocument(href,legacy=false) {
  if(!href)return
  const link=new URL(href,DOE)
  if((!['energy.gov','www.energy.gov','cms.doe.gov'].includes(link.hostname) && !(legacy && link.hostname==='energy.doe.gov'))||link.username||link.password||
    !['https:','http:'].includes(link.protocol)||link.port||link.search) return
  const url=DOE+link.pathname
  if(publisher(url)==='US Department of Energy')return url
}

export function verifyAmendment(dir,change) {
  const key='us-doe-'+sha(change.url).slice(0,12)
  const doc=json(dir,key+'.json')
  const raw=join(dir,key+'-orig.pdf')
  const text=trim(doc.pages.join(' '))
  const cover=trim(doc.pages[0])
  const issueDate=new Date(change.issued).toLocaleDateString('en-US',{timeZone:'UTC',month:'long',year:'numeric',day:'numeric'})
  const effectiveDate=new Date(change.effective).toLocaleDateString('en-US',{timeZone:'UTC',month:'long',year:'numeric',day:'numeric'})
  check(doc.url===change.url && change.sha256===doc.hash && (!existsSync(raw)||sha(readFileSync(raw))===doc.hash)
    && cover.includes(change.order) && cover.includes(change.docket) && cover.includes(issueDate.toUpperCase()) &&
    text.includes('Order No. '+change.order.split('-')[0]) && text.includes(effectiveDate)
    && (change.action==='rename'? /name of the authorization holder/i.test(text) && text.includes(change.holder) :
      cover.includes(change.replacement) && cover.includes(change.newDocket) && /is (?:hereby )?vacated/.test(text)),
    'Amendment evidence mismatch '+change.order)
}

export function indexRows(html,year) {
  const $=load(html)
  check($('link[rel=canonical]').attr('href')===annualIndex(year),'Wrong DOE index '+year)
  const entries=[]
  for(const row of $('tr').toArray()) {
    const [id,docket,when,holder,description]=$(row).find('th,td').toArray().map(e=>trim($(e).text()))
    const href=$(row).find('a[href]').first().attr('href')
    const url=officialDocument(href)
    if(!holder||!docket||!url||!/blanket/i.test(description))continue
    const d=when.match(/^(\d{1,2})\/(\d{1,2})\/(?:20)?(\d\d)$/)
    if(!d||publisher(url)!=='US Department of Energy')continue
    const date='20'+d[3]+'-'+d[1].padStart(2,'0')+'-'+d[2].padStart(2,'0')
    if(!validDate(date)||!date.startsWith(year+'-'))continue
    entries.push({year,id,docket,date,holder,description,url,key:'us-doe-'+sha(url).slice(0,12)})
  }
  check(entries.length,'Missing annual records '+year)
  return entries
}

export function reconcileShips(dir) {
  const [uk,ca,us]=[ukShips,canadianShips,treasuryShips].map((parse,i)=>parse(read(dir,snapshotFiles[i][0])))
  const group=uk.filter(r=>r.row.cargo).map(u=>[u,ca.find(c=>c.key===u.key),us.find(t=>t.key===u.key)])
    .filter(([,c])=>c).sort((a,b)=>a[0].key.localeCompare(b[0].key))
    .map(g=>g.filter(Boolean).map(({date,row,fingerprint})=>({date,row,fingerprint})))
  validateCases(group.map(shipCase))
  return group
}

export function reconcileGas(dir) {
  const candidates=[],excluded=[],files=new Set(readdirSync(dir))
  const drop=(r,reason)=>excluded.push({order:r.order||r.id,url:r.url,reason})
  const indexes=[...files].filter(f=>/^d(?:20\d\d)?\.html$/.test(f)).sort()
  for(const filename of indexes) {
    const year=filename==='d.html'?2026:Number(filename.slice(1,5))
    for(const row of indexRows(read(dir,filename),year)) {
      try {
        const {key}=row
        check(files.has(key+'.json'),'No saved extraction')
        const file=json(dir,key+'.json')
        check(file.url===row.url,'PDF does not match index URL')
        const raw=key+'-orig.pdf'
        if(files.has(raw))check(sha(readFileSync(join(dir,raw)))===file.hash,'Original bytes changed')
        if(!file.pages.join('').trim()) {
          check(files.has(raw)&&files.has('scan2-'+key+'.json'),'No corroborated reading of scanned pages')
          const a=json(dir,'scan1-'+key+'.json'),b=json(dir,'scan2-'+key+'.json')
          check(a.hash===file.hash,'Reading and original disagree')
          candidates.push(readScannedOrder(row,a,b))
        } else if (/ORDER VACATING BLANKET/i.test(trim(file.pages[0]))) candidates.push(readVacatur(row,file))
        else candidates.push(readOrder(row,file))
      } catch(error) {drop(row,error.message)}
    }
  }
  // Quarantine every side of a conflict. A separate vacatur is expected to share the original docket.
  const conflicts=new Set()
  for(const key of ['sha256','order','docket']) {
    const seen=new Map()
    for(const record of candidates) {
      if (key==='docket' && record.effective)continue
      const k=key==='docket'?record.docket.replace(/-0+(\d)/,'-$1'):record[key]
      if(seen.has(k)) {
        if(digest(seen.get(k))!==digest(record)) conflicts.add(seen.get(k))
        conflicts.add(record)
      } else seen.set(k,record)
    }
  }
  const clean=candidates.filter(r=>!conflicts.has(r))
  for (const r of conflicts)drop(r,'Repeated document, order or docket')
  const grants=clean.filter(r=>!r.effective)
  const orders=clean.filter(r=>{
    if(!r.effective || grants.some(g=>g.order===r.vacated&&g.docket===r.docket&&holderKey(g.holder)===holderKey(r.holder)&&g.issued<=r.issued))return true
    drop(r,'Missing matching grant')
    return false
  }).sort(byId)
  validateCases(gasCases(orders))
  return {orders,excluded}
}

export function compareEvidence(dir,ships,orders,editorial,supplements=[],actions=[]) {
  validateCases(applyOrderActions(gasCases(orders,supplements),orders,actions))
  for(const change of supplements)verifyAmendment(dir,change)
  const leads=relatedDecisions(dir,orders,supplements)
  const {verified,held}=checkRelated(dir,leads,orders)
  check(digest(verified)===digest(actions),'Follow-up decisions do not reproduce the reviewed records')
  const replay=reconcileGas(dir)
  const actual=reconcileShips(dir)
  check(digest(ships)===digest(actual),'Vessel records do not match local source snapshots')
  check(digest(orders)===digest(replay.orders),'Gas archive does not reproduce the reviewed records')
  const pdfs=new Map(readdirSync(dir).filter(s=>/^us-epa-[\d-]+\.json$/.test(s)).map(s=>{
    const f=json(dir,s)
    return [f.url,f]
  }))
  const epa=editorial.flatMap(i=>i.sources.filter(s=>publisher(s.url)==='US EPA'))
  for(const src of epa)check(pdfs.get(src.url)?.hash===src.sha256 && pdfs.get(src.url)?.pages?.length,'Missing EPA extraction '+src.url)
  return {shipProfiles:ships.length,registerRows:ships.flat().length,gasPDFs:orders.length+supplements.length+actions.length,
    automaticChanges:actions.length,byAction:Object.fromEntries([...Map.groupBy(actions,a=>a.action)].map(([k,v])=>[k,v.length])),
    relatedLeads:leads.length,
    supplements:supplements.length,relatedPDFs:new Set(leads.map(x=>x.sha256).filter(Boolean)).size,
    relatedReview:Object.fromEntries([...Map.groupBy(leads,x=>x.review)].map(([k,v])=>[k,v.length])),
    unresolvedRelatedRows:held.length,unresolvedDocketConflicts:held.filter(x=>x.row.priority==='docket_conflict').length,
    dualReadScans:orders.filter(r=>r.scanHashes).length,vacaturs:orders.filter(r=>r.effective).length+[...supplements,...actions].filter(a=>a.action==='vacate').length,
    excludedIndexRows:replay.excluded.length,epaPDFs:epa.length}
}

export async function captureRegisters(dir) {
  for(const [filename,url,max] of snapshotFiles)if(!existsSync(join(dir,filename)))put(dir,filename,await download(url,max))
  return {shipProfiles:reconcileShips(dir).length}
}

async function capturePDF(dir,key,url) {
  check(['US Department of Energy','US EPA'].includes(publisher(url)),'Unsupported PDF source')
  const original=key+'-orig.pdf'
  if(!existsSync(join(dir,original))) {
    const res=await fetch(url,{redirect:'error',headers:{'User-Agent':'ETI-CaseReview/1.0 (+https://etiverify.com)'},signal:AbortSignal.timeout(30000)})
    check(res.ok,'HTTP '+res.status)
    const chunks=[]
    let size=0
    for await (const bytes of res.body) {
      size+=bytes.length
      check(size<=8_800_000,'Oversize PDF')
      chunks.push(bytes)
    }
    const b=Buffer.concat(chunks)
    check(b.subarray(0,20).includes('%PDF-'),'Unexpected PDF type')
    put(dir,original,b)
  }
  const bytes=readFileSync(join(dir,original))
  const {PDFParse}=await import('pdf-parse')
  const parser=new PDFParse({data:Uint8Array.from(bytes),isEvalSupported:false,verbosity:0})
  try {
    const text=await parser.getText({first:14})
    put(dir,key+'.json',JSON.stringify({url,hash:sha(bytes),total:text.total,
      pages:text.pages.map(p=>p.text.normalize('NFKC').replace(/[ \t]+/g,' ').trim())}))
  } finally {await parser.destroy()}
}

export async function capture(dir,scope,editorial,supplements=[]) {
  if(scope==='registers')return captureRegisters(dir)
  let requests
  if(scope==='related') {
    // Fetch only approved PDF hosts. Keep triage files separate from the grant parser.
    const {orders}=reconcileGas(dir)
    requests=relatedDecisions(dir,orders,supplements)
      .filter(r=>r.priority!=='index_only' && !existsSync(join(dir,'us-doe-'+sha(r.url).slice(0,12)+'.json')))
      .map(({url})=>({url,key:'related-'+sha(url).slice(0,12)}))
  } else if(scope==='amendments') {
    requests=supplements.map(({url})=>({url,key:'us-doe-'+sha(url).slice(0,12)}))
  } else if(scope==='epa') {
    requests=editorial.flatMap(i=>i.sources.filter(s=>publisher(s.url)==='US EPA'))
      .map(({url},n)=>({url,key:'us-epa-'+n}))
  } else {
    const year=Number(scope),url=annualIndex(year)
    const name='d'+year+'.html'
    if(!existsSync(join(dir,name)))put(dir,name,await download(url))
    requests=indexRows(read(dir,name),year)
  }
  let consecutive=0,added=0
  const errors=[]
  for(const {key,url} of requests) {
    if(existsSync(join(dir,key+'.json'))) continue
    await wait(1600)
    try {
      await capturePDF(dir,key,url)
      consecutive=0
      added++
    } catch (e) {
      errors.push({url,error:e.message})
      if(++consecutive>=3)break
    }
  }
  return {added,errors}
}

// Optional OCR is explicit and local. Use a fixed Tesseract binary, never a shell command read from a PDF.
export async function recognize(dir,binary,onlyKey) {
  const { spawnSync }=await import('node:child_process')
  const { PDFParse }=await import('pdf-parse')
  let count=0
  for(const name of readdirSync(dir).filter(f=>/^(?:us-doe|related)-[0-9a-f]{12}\.json$/.test(f))) {
    if(onlyKey && name!==onlyKey+'.json')continue
    const file=json(dir,name),key=name.slice(0,-5)
    const related=key.startsWith('related-')
    if((related?file.total<1||file.total>6:file.total!==4) ||
       (related ? file.pages.length!==file.total || file.pages.every(p=>p.trim()) : file.pages.join('').trim()) ||
       (existsSync(join(dir,'scan1-'+name)) && existsSync(join(dir,'scan2-'+name))))continue
    check(publisher(file.url)==='US Department of Energy','Untrusted scan')
    const raw=readFileSync(join(dir,key+'-orig.pdf'))
    check(sha(raw)===file.hash,'Scan hash mismatch')
    const parser=new PDFParse({data:Uint8Array.from(raw),isEvalSupported:false,verbosity:0})
    try {
      const pagesNeeded=related?file.pages.flatMap((p,i)=>p.trim()?[]:[i+1]):null
      for (const [prefix,scale,psm,pages] of [['scan1-',2.8,3,pagesNeeded??[1,2,3]],['scan2-',3.55,6,pagesNeeded??[1,3]]]) {
        if(existsSync(join(dir,prefix+name)))continue
        const output=related?[...file.pages]:Array(3).fill('')
        for (const n of pages) {
          const [image]=(await parser.getScreenshot({partial:[n],scale,imageDataUrl:false,imageBuffer:true})).pages
          const result=spawnSync(binary,['stdin','stdout','-l','eng','--psm',String(psm),'--dpi',String(Math.round(scale*72))],
            {input:image.data,encoding:'utf8',windowsHide:true,timeout:28000,env:{...process.env,OMP_THREAD_LIMIT:'1',OMP_NUM_THREADS:'1'}})
          check(!result.error && result.status===0,'OCR failed '+key)
          output[n-1]=result.stdout.normalize('NFKC').replace(/[ \t]+/g,' ').trim()
        }
        put(dir,prefix+name,JSON.stringify({...file,pages:output}))
      }
      count++
    } finally {await parser.destroy()}
  }
  return {scans:count}
}
