import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { holderKey } from './energy-order-parser.mjs'
import { digest, publisher, validDate } from './energy-sources.mjs'

const sha=b=>createHash('sha256').update(b).digest('hex')
const check=(condition,message)=>{ if (!condition) throw Error(message) }
const clean=t=>t.normalize('NFKC').replace(/\s+/g,' ').trim()
const docket=t=>t.toUpperCase().replace(/-0+(\d)/g,'-$1')
const label=d=>new Date(d).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'})
const fmt=x=>String(x).padStart(2,'0')
const months='january february march april may june july august september october november december'.split(' ')
function date(text) {
  const m=/^([A-Za-z]+) (\d(?: ?\d)?), (\d{4})$/.exec(text)
  check(m,'date_format')
  const iso=m[3]+'-'+fmt(months.indexOf(m[1].toLowerCase())+1)+'-'+fmt(m[2].replace(' ',''))
  check(validDate(iso),'invalid_date')
  return iso
}

// Limit automatic corrections to a single matched parent and an explicit dispositive
// clause. A new license in a joint document is never silently added to the old grant.
export function orderAction(row,grant,pages) {
  check(grant && row.review==='review_clause' && row.priority==='check_original' && row.matches.length===1 &&
    row.matches[0]===grant.order && !grant.effective && publisher(row.url)==='US Department of Energy' &&
    /^[a-f0-9]{64}$/.test(row.sha256),'identity_conflict')
  const text=clean(pages.join(' ')),cover=clean(pages[0]),parent=grant.order,order=parent+'-A'
  const m=row.date.match(/^(\d{1,2})\/(\d{1,2})\/(?:20)?(\d\d)$/)
  check(m,'index_date')
  const issued='20'+m[3]+'-'+fmt(m[1])+'-'+fmt(m[2])
  const signature=text.match(/Issued in Washington,\s*D\.C\., on ([A-Za-z]+ \d(?: ?\d)?, \d{4})\./i)
  check(validDate(issued) && issued>=grant.issued && signature && date(signature[1])===issued,'signature_date')
  check(row.id.match(/\b\d{4}-[A-Z]\b/g)?.join()===order &&
    new RegExp('\\b'+order+'\\b').test(cover) && docket(row.docket).split(/[^0-9A-Z-]/).includes(docket(grant.docket)) &&
    (cover.match(/\b\d\d-\d{1,3}-(?:NG|LNG|CNG)\b/gi)||[]).map(docket).includes(docket(grant.docket)),'order_or_docket')
  const holder=grant.holder
  const heading=cover.split(/ORDER (?:VACATING|GRANTING)/i)[0]
    .replace(/(?:FE )?DOCKET NOS?\.?\s*\d\d-\d{1,3}-(?:LNG|CNG|NG)\b/gi,'')
  const caption=holderKey(heading.replace(/\b\d\d-\d{1,3}-(?:LNG|CNG|NG)\b/gi,'')).replace(/^UNITEDSTATESOFAMERICADEPARTMENTOFENERGYOFF?ICEOFFOSSILENERGY(?:ANDCARBONMANAGEMENT)?/,'')
  const listed=clean(row.holder).replace(/\bd\/b\/a (.+) \(\1\)$/i,'d/b/a $1')
  const same=caption===holderKey(holder) && holderKey(listed)===holderKey(holder)
  const file={parent,order,docket:grant.docket,holder,issued,url:row.url,sha256:row.sha256}
  const cancel=[...text.matchAll(/\bOrder No\.?\s+(\d{4})(?: on ([A-Za-z]+ \d{1,2}, \d{4}))?,? is (?:hereby )?vacated,? effective ([A-Za-z]+ \d(?: ?\d)?, \d{4})\./gi)]
  if (cancel.length) {
    const [clause,id,original,when]=cancel[0]
    check(cancel.length===1 && id===parent && /\bvacating\b/i.test(cover),'different_parent')
    check(same && (!original || date(original)===grant.issued),'holder_or_issue')
    const effective=date(when)
    check(effective>=grant.from && effective<=grant.through && text.indexOf(clause)<text.indexOf(signature[0]),'outside_term')
    return {...file,action:'vacate',effective,clauseHash:digest(clause)}
  }
  check(row.id===order && cover.toUpperCase().includes(label(issued).toUpperCase()),'complex_decision')
  const name=text.match(/(?:A\. )?(?:Effective ([A-Za-z]+ \d{1,2}, \d{4}), )?the name of the authorization holder of DOE\/(?:FE|FECM) Order No\. (\d{4}) is amended to ([^]*?)\. (?:B\.|1 )/i)
  if (name) {
    const next=row.holder.split(/\s*\(formerly/i)[0].trim()
    const replaced=holderKey(row.holder.split(/\s*\(formerly/i)[1]||'')
    check(name[2]===parent && replaced===holderKey(holder) && holderKey(next)!==replaced &&
      holderKey(next)===holderKey(name[3]) && caption===holderKey(next)+'FORMERLY'+replaced &&
      /B\. All obligations/i.test(text) && holderKey(text.split(/B\. All obligations/i).at(-1)).includes(holderKey(next)),'name_link')
    return {...file,action:'rename',next,clauseHash:digest(name[0])}
  }
  const amount=text.match(/A\. In DOE\/(?:FE|FECM) Order No\. (\d{4}), the volume amount is amended from (\d+) Bcf to (\d+) Bcf for a term not to exceed two years\./i)
  if (amount) {
    check(same && amount[1]===parent && Number(amount[2])===grant.cap && Number(amount[3])>0 &&
      Number(amount[3])!==grant.cap && /B\. All other obligations, rights, and responsibilities/.test(text),'volume_link')
    return {...file,action:'volume',old:grant.cap,cap:Number(amount[3]),clauseHash:digest(amount[0])}
  }
  throw Error('no_supported_clause')
}

function readings(dir,row) {
  const suffix=sha(row.url).slice(0,12)
  const key=['us-doe-','related-'].map(p=>p+suffix).find(k=>existsSync(join(dir,k+'.json')))
  const load=p=>JSON.parse(readFileSync(join(dir,p+key+'.json'),'utf8'))
  const file=load(''),raw=join(dir,key+'-orig.pdf')
  check(file.url===row.url && file.hash===row.sha256 &&
    (!existsSync(raw)||sha(readFileSync(raw))===file.hash),'file_changed')
  if (file.pages.length===file.total && file.pages.every(p=>p.trim())) return [file.pages]
  check(file.pages.length===file.total,'partial_document')
  check(existsSync(raw),'scan_missing')
  return ['scan1-','scan2-'].map(p=>{
    const scan=load(p)
    check(scan.url===row.url && scan.hash===file.hash && scan.pages.length===file.total &&
      file.pages.every((p,i)=>p.trim()?scan.pages[i]===p:scan.pages[i]?.trim()),'scan_mismatch')
    return scan.pages
  })
}

export function checkRelated(dir,rows,orders) {
  const original=new Map(orders.filter(o=>!o.effective).map(o=>[o.order,o]))
  const candidates=[],held=[]
  for (const row of rows) {
    try {
      if (row.review!=='review_clause') throw Error(row.review)
      const grant=original.get(row.matches[0])
      const actions=readings(dir,row).map(pages=>orderAction(row,grant,pages))
      check(actions.every(x=>digest(x)===digest(actions[0])),'scan_mismatch')
      candidates.push(actions[0])
    } catch (error) { held.push({row,reason:error.code?'file_unavailable':/^[a-z_]{3,40}$/.test(error.message)?error.message:'invalid_archive'}) }
  }
  // A second decision for the same parent may qualify the first. Keep both out.
  const unique=candidates.filter(a=>{
    if (rows.filter(r=>r.matches.includes(a.parent)).length===1 &&
      candidates.filter(r=>r.sha256===a.sha256).length===1 && !orders.some(o=>o.order===a.order || o.sha256===a.sha256)) return true
    held.push({row:rows.find(r=>r.url===a.url),reason:'additional_decision'})
    return false
  })
  return {verified:unique.sort((a,b)=>a.order.localeCompare(b.order,'en')),held}
}

// Attach to the existing holder. Original dates and volume limits remain separately
// citable. No statement here asserts that replacement authority is valid today.
export function applyOrderActions(items,grants,actions) {
  const originals=new Map(grants.filter(o=>!o.effective).map(o=>[o.order,o]))
  const byOrder=new Map(items.flatMap(item=>item.sources.map(s=>[s.id,item])))
  const used=new Set(items.flatMap(item=>item.sources.flatMap(s=>[s.url,s.sha256,s.id])))
  for (const a of actions) {
    const original=originals.get(a.parent),id='doe-'+a.parent,ref='doe-'+a.order.toLowerCase()
    const item=byOrder.get(id)
    check(original && item && a.order===a.parent+'-A' && a.docket===original.docket && a.holder===original.holder &&
      validDate(a.issued) && a.issued>=original.issued && publisher(a.url)==='US Department of Energy' &&
      [a.sha256,a.clauseHash].every(s=>/^[a-f0-9]{64}$/.test(s)) &&
      ![a.url,a.sha256,ref].some(v=>used.has(v)),'unmatched_followup')
    for (const v of [a.url,a.sha256,ref]) used.add(v)
    const change='Order '+a.order, grant='Order '+a.parent
    const start=change+', issued on '+a.issued+', '
    let detail,locator,question,support,advice,tag
    if (a.action==='vacate') {
      check(validDate(a.effective) && a.effective>=original.from && a.effective<=original.through,'outside_term')
      detail=start+'vacated '+grant+' effective '+a.effective+'.'
      locator='operative vacatur and signature'
      question='Could '+a.holder+' rely on the original expiry of '+grant+' after the later decision?'
      support=id+'-term'
      advice='The original end date was '+original.through+'. Verify the separate authority for the proposed movement date.'
      tag='Vacated authority'
    } else if (a.action==='rename') {
      check(a.next?.length>=4 && holderKey(a.next)!==holderKey(a.holder),'invalid_holder_update')
      detail=start+'amended the holder name on '+grant+' to '+a.next.replace(/\.$/,'')+'.'
      question='Which record updates the holder named in '+grant+' for '+a.holder+'?'
      locator='holder and obligations, paragraphs A and B'
      support=id+'-holder'
      advice='Check the effective terms and business identifiers before relying on the changed name.'
      tag='Holder change'
      if (!item.entities.includes(a.next)) item.entities.push(a.next)
    } else {
      check(a.action==='volume' && a.old===original.cap && Number.isFinite(a.cap) && a.cap>0 && a.cap!==a.old,'invalid_volume_update')
      detail=start+'amended the authorized volume under '+grant+' from '+a.old+' Bcf to '+a.cap+' Bcf.'
      question='Which volume replaced the original figure in '+grant+' for '+a.holder+'?'
      locator='ordering paragraph A, amended volume'
      support=id+'-cap'
      advice='The revised regulatory figure cannot establish physical inventory.'
      tag='Volume change'
    }
    const target=ref+'-'+(a.action==='vacate'?'vacated':a.action)
    item.sources.push({id:ref,url:a.url,date:a.issued,docket:a.docket,sha256:a.sha256})
    item.facts.push({ref,id:target,locator:change+' · '+locator,fact:detail})
    for (const q of item.questions) {
      if (![q.evidence,...q.support||[]].some(k=>k.startsWith(id+'-'))) continue
      if (q.evidence===support && a.action==='vacate' && q.support?.join()===id+'-holder') {
        q.answer='The order was issued on '+original.issued+'. The printed term ran from '+original.from+' through '+original.through+'. '+detail
      } else q.answer=detail+' '+q.answer.replace(/^Yes\. /,'')
      q.support=[...q.support||[],target]
    }
    item.questions.push({question,answer:detail+' '+advice,evidence:target,support:[support]})
    item.stage='Authorization change'
    if (!item.tags.includes(tag)) item.tags.push(tag)
    if (a.issued>item.occurred) item.occurred=a.issued
    item.summary=detail+' '+item.summary.replace(grant+' identifies ',grant+' originally identified ')
    if (item.sources.find(s=>/^doe-\d{4}$/.test(s.id))?.id===id) {
      item.check=advice+' Reconcile the original and later decisions against the proposed delivery date and verify the seller’s mandate independently.'
    }
  }
  return items
}
