import { setTimeout as wait } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'cheerio'
import { courtLead, digest, publisher, validDate } from './energy-sources.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const normalized=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim()
const terms=s=>new Set(s.toLowerCase().match(/[a-z]{6,}|[0-9]{2,}/g)||[])
const binding=(item,s)=>digest({s,claims:item.facts.filter(f=>f.ref===s.id)})
const subject=(item,s)=>item.facts.filter(f=>f.ref===s.id).map(f=>f.fact).join(' ')

function hasDate(full,date) {
  if (full.includes(date) || full.includes(date.split('-').reverse().join('-'))) return true
  const value=new Date(date)
  const text=full.toLowerCase().replace(/,|\./g,'')
  for (const locale of ['en-US','en-GB']) for (const month of ['long','short']) {
    const label=value.toLocaleDateString(locale,{day:'numeric',month,year:'numeric',timeZone:'UTC'})
    if (text.includes(label.replace(/,|\./g,'').toLowerCase())) return true
  }
  return false
}

// A document receipt records identity, date and origin. Word overlap is a weak
// topic check, never proof of a judgment, statement or legal status.
export function matchesAnchors(plain,terms) {
  if (!Array.isArray(terms) || terms.length<2 || terms.length>8 || new Set(terms).size!==terms.length) return false
  const text=normalized(plain).toLowerCase().replace(/(\d) (?=\d)/g,'$1|').replace(/\s+/g,'')
  return terms.every(cue=>{
    if (typeof cue!=='string' || !cue.trim() || cue.length>64) return false
    const token=normalized(cue).toLowerCase().replace(/(\d) (?=\d)/g,'$1|').replace(/\s+/g,'')
    let i=text.indexOf(token)
    while (i>=0) {
      const left=/^\d/.test(token) && /\d/.test(text[i-1]||'')
      const right=/\d$/.test(token) && /\d/.test(text[i+token.length]||'')
      if (!left && !right) return true
      i=text.indexOf(token,i+1)
    }
    return false
  })
}

export function identify(item,s,body,method='html',bytesHash,anchors) {
  const agency=publisher(s.url)
  if (!agency || !validDate(s.date) || body.length<260 ||
      /triggerInterstitialChallenge|<title>[^<]*(?:Access denied|page not found|captcha|just a moment)/i.test(body)) throw Error('source_unavailable')
  let text,identity,observed
  if (agency==='Rechtspraak') {
    const record=courtLead(body,s.url)
    identity=record.date===s.date
    observed=record.fingerprint
    method='judgment_xml'
    text=record.title+' '+record.date
  } else if (method==='pdf') {
    text=normalized(body)
    if (agency==='US EPA') {
      const docket=item.facts.find(f=>f.ref===s.id).locator.split(' · ')[0]
      identity=bytesHash===s.sha256 && text.replace(/\s/g,'').includes(docket)
    } else identity=agency==='US Court of Appeals, Third Circuit' && /\b24-2111\b/.test(text) && /\bTHIRD CIRCUIT\b/i.test(text)
  } else {
    const $=load(body)
    $('script,style,svg,noscript,nav,footer').remove()
    const dates=$('time[datetime],meta[property="article:published_time"],meta[name="date"]').map((_,el)=>
      $(el).attr('datetime')||$(el).attr('content')).get()
    const article=$('article').first()
    const content=article.text().trim().length>500 ? article : $('main').first().text().trim().length>500 ? $('main').first() : $('body')
    const title=normalized($('title').first().text())
    text=normalized([title,...dates,content.text()].join(' '))
    if (!title || text.length<400) throw Error('source_unavailable')
    if (agency==='Singapore Courts') {
      const [year,court,number]=s.url.split('/').at(-1).split('_')
      identity=title.replace(/\W/g,'')===year+court+number
    } else if (agency==='Dutch Public Prosecution Service') identity=/olie/i.test(title) && /rapport/i.test(text)
    else {
      const words=terms(text)
      identity=[...terms(subject(item,s))].filter(w=>words.has(w)).length>=3
    }
  }
  if (anchors && !matchesAnchors(method==='judgment_xml'?load(body,{xml:true})('uitspraak').text():text,anchors)) throw Error('anchor_mismatch')
  if (!identity) throw Error('document_identity')
  if (!hasDate(text,s.date)) throw Error('document_date')
  return {source:hash(s.url),method,binding:binding(item,s),fingerprint:observed||digest(normalized(text)),
    ...(bytesHash?{bytesHash}:{})}
}

export function indexedReceipt(item,s,row,anchors) {
  const pool=terms(subject(item,s))
  if (!row || row.source!==hash(s.url) || row.date!==s.date || !validDate(row.retrieved) ||
      row.retrieved<s.date || row.binding!==binding(item,s) ||
      !Array.isArray(row.matches) || new Set(row.matches).size<3 || !row.matches.every(w=>pool.has(w))) throw Error('reference_missing')
  if (anchors && digest(row.anchors||null)!==digest(anchors)) throw Error('anchor_mismatch')
  return {source:row.source,binding:row.binding,method:'indexed_reference',fingerprint:digest(row),retrieved:row.retrieved}
}

async function courtPDF(bytes) {
  if (bytes.length>8800000 || !bytes.subarray(0,20).includes('%PDF-')) throw Error('source_unavailable')
  const {PDFParse}=await import('pdf-parse')
  const p=new PDFParse({data:Uint8Array.from(bytes),isEvalSupported:false,verbosity:0})
  try { return {hash:hash(bytes),text:(await p.getText({first:4})).text} } finally { await p.destroy() }
}

export async function editorialProof(dir,items,references=[],reviews={}) {
  const epa=new Map(),proof=new Map()
  for (const name of readdirSync(dir).filter(n=>/^us-epa-[\d-]+\.json$/.test(n))) {
    try {
      const f=JSON.parse(readFileSync(join(dir,name),'utf8'))
      const orig=join(dir,name.replace(/\.json$/,'-orig.pdf'))
      if (f.pages?.length && (!existsSync(orig)||hash(readFileSync(orig))===f.hash)) epa.set(f.url,f)
    } catch { /* An unusable extraction must not count as a receipt. */ }
  }
  for (const item of items) for (const s of item.sources) {
    const key=hash(s.url),stem=join(dir,'review-'+key),agency=publisher(s.url)
    const ref=references.find(r=>r.source===key)
    const anchors=reviews[item.event]?.sources?.[s.id]
    let receipt
    try {
      if (agency==='US EPA') {
        const doc=epa.get(s.url)
        if (!doc) throw Error('source_unavailable')
        receipt=identify(item,s,doc.pages.join(' '),'pdf',doc.hash,anchors)
      } else if (agency==='US Court of Appeals, Third Circuit') {
        const doc=await courtPDF(readFileSync(stem+'.pdf'))
        receipt=identify(item,s,doc.text,'pdf',doc.hash,anchors)
      } else {
        const html=existsSync(stem+'.html') ? readFileSync(stem+'.html','utf8') : ''
        if (ref && (!html || html.includes('triggerInterstitialChallenge'))) receipt=indexedReceipt(item,s,ref,anchors)
        else receipt=identify(item,s,html,'html',undefined,anchors)
      }
    } catch (e) {
      receipt={source:key,error:['document_identity','document_date','reference_missing','anchor_mismatch'].includes(e.message)?e.message:'source_unavailable'}
    }
    proof.set(item.event+'/'+s.id,receipt)
  }
  return proof
}

// Rebuild direct document receipts from the allowlisted editorial corpus in
// a separate directory. Never promote an index excerpt, follow redirects,
// overwrite an older receipt or log response bodies.
export async function captureEditorial(dir,items,pins,entries,fetcher=fetch,pause=wait) {
  const summary={added:0,cached:0,indexed:0,epa:0,errors:[]}
  let failures=0
  const tried=new Set()
  for (const item of items) for (const s of item.sources) {
    if (tried.has(s.url)) continue
    tried.add(s.url)
    const id=item.event+'/'+s.id
    const agency=publisher(s.url)
    if (!agency || s.key || agency==='US Department of Energy') throw Error('Unsupported editorial source')
    if (agency==='US EPA') { summary.epa++; continue }
    const pin=pins.documents[id]
    if (pin?.method==='indexed_reference') { summary.indexed++; continue }
    const pdf=agency==='US Court of Appeals, Third Circuit'
    const path=join(dir,'review-'+hash(s.url)+(pdf?'.pdf':'.html'))
    if (existsSync(path)) { summary.cached++; continue }
    const url=agency==='Rechtspraak'
      ? 'https://data.rechtspraak.nl/uitspraken/content?id='+new URL(s.url).searchParams.get('id')
      : s.url
    await pause(1600)
    try {
      const response=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(30000),
        headers:{'User-Agent':'ETI-CaseReview/1.0 (+https://etiverify.com)'}})
      if (!response.ok) throw Error('source_unavailable')
      const chunks=[]
      let size=0
      for await (const chunk of response.body) {
        size+=chunk.byteLength
        if (size>(pdf?8800000:6000000)) throw Error('source_too_large')
        chunks.push(chunk)
      }
      const bytes=Buffer.concat(chunks)
      const doc=pdf ? await courtPDF(bytes) : {text:bytes.toString('utf8')}
      const receipt=identify(item,s,doc.text,pdf?'pdf':'html',doc.hash,entries[item.event]?.sources?.[s.id])
      // A changed but readable document belongs in this candidate cache. It
      // cannot pass review until the draft and its independent pins agree.
      writeFileSync(path,bytes,{flag:'wx',mode:0o600})
      summary.added++
      if (!pin || digest(receipt)!==digest(pin)) summary.errors.push({id,reason:'new_or_changed_document'})
      failures=0
    } catch (e) {
      const code=['anchor_mismatch','document_date','document_identity','source_too_large'].includes(e.message)?e.message:'source_unavailable'
      summary.errors.push({id,reason:code})
      if (++failures===3) return {...summary,stopped:true}
    }
  }
  return summary
}
