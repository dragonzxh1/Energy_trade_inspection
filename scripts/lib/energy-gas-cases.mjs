import { holderKey } from './energy-order-parser.mjs'
import { digest, publisher, validDate } from './energy-sources.mjs'

const and = list=>new Intl.ListFormat('en',{type:'conjunction'}).format(list)
const number = n=>n.toLocaleString('en-US',{maximumFractionDigits:9})
const amount = r=>number(r.cap)+' Bcf'
const route = r=>and(r.areas)
const products = r=>and(r.products)
const form = r=>r.products.includes('LNG')?'LNG':r.products.includes('CNG')?'CNG':'natural gas'
const orderName = r=>'Order '+r.order
const sourceID = r=>'doe-'+r.order.toLowerCase()
const scope = r=>[...r.products,...r.direction,...r.areas].join('|')
const stamp = r=>r.issued+'-'+r.order
const check=(ok,message)=>{if(!ok)throw Error(message)}

const isDate=s=>typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s))
  && new Date(s).toISOString().slice(0,10)===s
const validSet=(values,allowed,min=1)=>Array.isArray(values) && values.length>=min &&
  values.length===new Set(values).size && values.every(x=>allowed.includes(x))

export function gasCases(records,supplements=[]) {
  const hashes=new Set(), numbers=new Set(), dockets=new Set()
  for (const r of records) {
    check(publisher(r.url)==='US Department of Energy' && /^[a-f0-9]{64}$/.test(r.sha256) &&
      /^[a-f0-9]{64}$/.test(r.clauseHash) && !hashes.has(r.sha256) && !numbers.has(r.order),
      'Repeated or invalid DOE order '+r.order)
    check(validDate(r.issued) && /^\d\d-\d{1,3}-(?:NG|LNG|CNG)$/.test(r.docket) &&
      /^\d{4}(-A)?$/.test(r.order) && holderKey(r.holder).length>=4,'Invalid order header '+r.order)
    if (r.scanHashes) check(Array.isArray(r.scanHashes) && r.scanHashes.length===2 &&
      r.scanHashes.every(h=>/^[0-9a-f]{64}$/.test(h)), 'Invalid OCR record '+r.order)
    if (r.vacated) check(/^\d{4}$/.test(r.vacated), 'Invalid prior authority '+r.order)
    if (r.effective) {
      check(isDate(r.effective) && r.order===r.vacated+'-A','Invalid vacatur '+r.order)
    } else {
      check(/^\d{4}$/.test(r.order) && isDate(r.from) && isDate(r.through),'Invalid grant dates '+r.order)
      const days=(Date.parse(r.through)-Date.parse(r.from))/86400000+1
      check(days>=729 && days<=732 && Math.abs(Date.parse(r.from)-Date.parse(r.issued))<366*86400000,
        'Unconfirmed effective period '+r.order)
      check(validSet(r.products,['natural gas','LNG','CNG']) && validSet(r.areas,['Mexico','Canada','international sources']) &&
        validSet(r.modes,['rail','truck','vessel','pipeline'],0) && validSet(r.direction,['import','export']),
        'Invalid gas trade scope '+r.order)
      const docket=r.docket.replace(/-0+(\d)/,'-$1')
      check(!dockets.has(docket) && Number.isFinite(r.cap) && r.cap>0 && r.cap<=100000, 'Conflicting docket or scope '+r.docket)
      dockets.add(docket)
    }
    hashes.add(r.sha256)
    numbers.add(r.order)
  }
  const items=Object.entries(Object.groupBy(records,r=>holderKey(r.holder)))
    .sort(([a],[b])=>a.localeCompare(b,'en')).map(([key,series])=>gasCase(key,series))
  return applySupplements(items,records,supplements)
}

function gasCase(key,series) {
  const history=series.toSorted((a,b)=>stamp(b).localeCompare(stamp(a),'en'))
  const grants=history.filter(r=>!r.effective)
  const [r,prior]=grants
  check(r,'Missing original grant '+key)
  const latest=history[0], holder=r.holder
  const id=digest(key).slice(0,12)
  const label=holder.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,65).replace(/^-|-$/g,'')
  const titleName=orderName(r)
  const source=sourceID(r)
  const event='us-doe-gas-'+id
  const tags=['Counterparty authority','Gas trade authorization']
  const sources=history.map(x=>({id:sourceID(x),date:x.issued,url:x.url,sha256:x.sha256,docket:x.docket}))
  const facts=[],questions=[]
  function fact(order,field,locator,body) {
    facts.push({id:sourceID(order)+'-'+field,ref:sourceID(order),locator:orderName(order)+' · '+locator,fact:body})
  }
  function qa(field,question,answer,...support) {
    questions.push({question,answer,evidence:source+'-'+field,...(support.length?{support}:{})})
  }

  for (const x of history) {
    if (x.effective) {
      check(grants.some(g=>g.order===x.vacated && g.docket===x.docket && g.issued<=x.issued),'Unlinked vacatur '+x.order)
      fact(x,'vacated','operative paragraph',
        `DOE issued ${orderName(x)} on ${x.issued} in docket ${x.docket}. It vacated ${orderName({order:x.vacated})} effective ${x.effective}.`)
      continue
    }
    const n=orderName(x)
    fact(x,'holder','cover, caption and issuance date',
      `The US Department of Energy issued ${n} to ${x.holder} on ${x.issued} under docket ${x.docket}.`)
    fact(x,'route','cover, scope of blanket authorization',
      `${n} identifies ${and(x.direction)} authority for ${products(x)}. The locations or source categories in the heading are ${route(x)}.`)
    fact(x,'term','ordering paragraph A, term',
      `The original term written in ${n} runs from ${x.from} through ${x.through}.`)
    fact(x,'cap','ordering paragraph A, volume',
      `${n} specifies a volume of ${amount(x)} (billion cubic feet of natural gas equivalent).`)
    if (x.modes.length) fact(x,'transport','ordering paragraph A, transport terms',
      `The activities in paragraph A of ${n} refer to transport by ${and(x.modes)}.`)
    if (x.vacated) fact(x,'prior','cover and paragraph vacating prior authority',
      `${n} also vacates the earlier authority under Order ${x.vacated}.`)
  }
  const cancellation=history.find(v=>v.effective&&v.vacated===r.order)
  const heading = `${holder} and the scope of US gas ${titleName}`
  const term = `${r.from} through ${r.through}`
  const capChange = prior && r.cap!==prior.cap
  const routeChange=prior && scope(r)!==scope(prior)
  const context = cancellation ? `DOE later vacated this authority effective ${cancellation.effective}.` :
    r.vacated ? `This document also vacates Order ${r.vacated}.` :
    capChange ? `The volume in ${orderName(prior)} was ${amount(prior)}.` :
    routeChange ? `The scope differs from ${orderName(prior)}. Verify which order covers the proposed movement.` :
    prior ? `Compare the original dates with those in ${orderName(prior)} before relying on an older copy.` :
    `The original dates are ${term}.`
  const summary=`${titleName} identifies ${holder} and specifies ${amount(r)} for ${products(r)}. ${context} This historical filing does not establish a shipment or an agent’s appointment.`
  const checklist=[]
  if (cancellation || r.vacated) {
    tags.push('Vacated authority')
    checklist.push('Compare the effective date of the vacating provision with the proposed delivery date.')
  }
  if (capChange) {
    tags.push('Volume change')
    checklist.push(`Keep the ${amount(prior)} and ${amount(r)} figures tied to their respective orders. Ask for the shipper’s allocation and remaining balance.`)
  }
  if (routeChange || r.areas.length>1 || r.products.length>1) {
    tags.push('Route verification')
    checklist.push('Read the permitted product, direction and delivery point together for each leg. Do not combine permissions from different legs.')
  }
  if (!checklist.length) {
    checklist.push(`Obtain the signed copy of ${titleName}, check later docket entries and confirm the seller’s mandate directly with ${holder}.`)
  }
  checklist.push('Use current records for a live trade. A grant of authority is a neutral regulatory event.')

  qa('holder',`Which US gas trade filing can I compare with a purported ${titleName} from ${holder}?`,
    `Compare the named party with ${holder}, docket ${r.docket}, issued ${r.issued}. Confirm the individual’s signing authority independently with the company.`)
  if (r.direction.length===1) {
    const opposite=r.direction[0]==='import'?'export':'import'
    qa('route',`Does ${titleName} establish permission to ${opposite} ${form(r)} for ${holder}?`,
      `The heading of ${titleName} covers ${and(r.direction)} authority and names ${route(r)}. Ask for separate evidence of the proposed ${opposite} authority. Check the commodity, route and date in that document.`)
  } else if (r.areas.length>1||r.products.length>1) {
    qa('route',`Which markets and products should I check on ${holder}’s ${titleName}?`,
      `The heading of ${titleName} names ${route(r)} and covers ${products(r)}. It refers to imports and exports. Match each proposed leg to paragraph A before assuming a specific combination is covered.`)
  } else {
    qa('route',`Does ${titleName} cover both directions of ${holder}’s ${form(r)} trade involving ${route(r)}?`,
      `Yes. The heading of ${titleName} identifies both import and export authority for ${products(r)} involving ${route(r)}. Check the actual border point, transport terms and shipment date in the operative text before accepting a nomination.`)
  }
  if (cancellation) {
    qa('term',`Could I rely on the printed end date of ${holder}’s ${titleName}?`,
      `The original document says ${r.through}. DOE’s ${orderName(cancellation)} vacated that authority effective ${cancellation.effective}. Ask for the authority covering the actual delivery date.`,sourceID(cancellation)+'-vacated')
  } else {
    qa('term',`What dates did ${titleName} originally set for ${holder}?`,
      `${titleName} gives ${term}. The issue date was ${r.issued}. Check the docket for later changes or cancellation before using this period to clear a trade.`,source+'-holder')
  }
  qa('cap',`Can ${holder} use the ${amount(r)} figure in ${titleName} as proof of available gas?`,
    `The ${number(r.cap)} billion cubic feet figure describes regulatory volume. Ask for a separate position statement, allocation and transport confirmation for the quantity offered under docket ${r.docket}.`,source+'-holder')
  if (r.modes.length) qa('transport',`Which delivery methods appear in paragraph A of ${titleName} for ${holder}?`,
    `Paragraph A of ${titleName} refers to ${and(r.modes)} transport. Match the proposed movement to its specific route and obtain the carrier or terminal confirmation separately.`)
  if (r.vacated) qa('prior',`What happened to the authority in Order ${r.vacated} when DOE issued ${titleName}?`,
    `${titleName} expressly vacates the earlier authority in Order ${r.vacated}. Record the effective date from the vacating clause before reconciling nominations against either order.`)
  if (prior) {
    const older=sourceID(prior)
    if (capChange) qa('cap',`How do the quantities in Orders ${prior.order} and ${r.order} for ${holder} compare?`,
      `${orderName(prior)} states ${amount(prior)}. ${titleName} states ${amount(r)}, ${number(Math.abs(r.cap-prior.cap))} Bcf ${r.cap>prior.cap?'more':'less'}. Check the period and scope of each order before comparing them with a cargo claim.`,older+'-cap')
    if (routeChange) qa('route',`Can I reuse the trade scope from ${orderName(prior)} for ${titleName}?`,
      `${orderName(prior)} names ${products(prior)} for ${and(prior.direction)} involving ${route(prior)}. ${titleName} names ${products(r)} for ${and(r.direction)} involving ${route(r)}. Reconcile each leg against the corresponding filing.`,older+'-route')
    if (!routeChange && !capChange) qa('term',`How can I tell ${holder}’s Orders ${prior.order} and ${r.order} apart if the volumes match?`,
      `Compare the original periods. Order ${prior.order} gives ${prior.from} through ${prior.through}. Order ${r.order} gives ${term}. Verify which document the counterparty attached to the offer.`,
      older+'-term',older+'-cap',source+'-cap')
  }
  return {event,path:'gas-order-'+label+'-'+id,occurred:latest.issued,region:'United States',
    product:form(r)==='LNG'?'LNG':'Natural gas',stage:cancellation||r.vacated?'Authorization change':'Trade authorization',
    tags,entities:[holder],title:heading,summary,check:checklist.join(' '),sources,facts,questions}
}

// Editorial supplements stay on the original event and keep existing question and fact anchors.
// Join on order AND docket. The index sometimes reuses an order number for a different filing.
function applySupplements(items,records,supplements) {
  const originals=new Map(records.filter(r=>!r.effective).map(r=>[r.order,r]))
  if (!supplements.length) return items
  const byOrder=new Map(items.flatMap(item=>item.sources.map(src=>[src.id,item])))
  const used=new Set(records.map(r=>r.sha256)), numbers=new Set(records.map(r=>r.order))
  const grouped=new Map()
  for(const change of supplements) {
    const {order,issued,docket,action,holder,effective,url,sha256}=change
    const base=order.split('-')[0], original=originals.get(base)
    const item=byOrder.get('doe-'+base)
    check(original && item && original.docket===docket && /^\d{4}-[A-Z]$/.test(order) &&
      !numbers.has(order) && original.issued<=issued && validDate(issued) && isDate(effective) &&
      effective>=original.from && effective<=original.through && holderKey(holder).length>=4,
      'Unmatched amendment '+order)
    check(publisher(url)==='US Department of Energy' && /^[\da-f]{64}$/.test(sha256) && !used.has(sha256),
      'Invalid amendment document '+order)
    check(action==='rename' && !change.replacement && !change.scope && !change.paragraph && !change.newDocket ||
      action==='vacate' && /^[A-Z]$/.test(change.paragraph) && /^\d{4}$/.test(change.replacement) &&
      !numbers.has(change.replacement) && /^\d\d-\d{1,3}-(?:NG|LNG|CNG)$/.test(change.newDocket) &&
      change.scope?.startsWith('Order '+change.replacement+' '),'Incomplete amendment '+order)
    numbers.add(order)
    if(change.replacement)numbers.add(change.replacement)
    used.add(sha256)
    if(!grouped.has(original))grouped.set(original,[])
    grouped.get(original).push(change)
  }
  for(const [original,changes] of grouped) {
    const id=sourceID(original)
    const item=byOrder.get(id)
    const amendments=changes.toSorted((a,b)=>stamp(a).localeCompare(stamp(b),'en'))
    const vacatur=amendments.find(x=>x.action==='vacate')
    check((!vacatur || vacatur===amendments.at(-1)) && !item.facts.some(f=>f.id===id+'-a-vacated'),
      'Conflicting amendment '+original.order)
    const latest=amendments.at(-1)
    const header=orderName(original)
    const relevant=item.sources.find(s=>/^doe-\d{4}$/.test(s.id))?.id===id
    for(const a of amendments) {
      const ref=sourceID(a)
      const rename=a.action==='rename'
      item.sources.push({id:ref,date:a.issued,url:a.url,sha256:a.sha256,docket:a.docket,
        ...(a.replacement?{replacement:{number:a.replacement,docket:a.newDocket}}:{})})
      if(!item.entities.includes(a.holder))item.entities.push(a.holder)
      const add=(kind,locator,fact)=>item.facts.push({id:ref+'-'+kind,ref,locator,fact})
      const caption=orderName(a)+' · '
      if(rename) {
        add('name',caption+'background and ordering paragraphs A–B',
          `In ${orderName(a)} dated ${a.issued}, DOE recorded a corporate name change effective ${a.effective} and named ${a.holder} as the holder responsible for obligations under ${header}.`)
      } else {
        add('vacated',caption+'ordering paragraph '+a.paragraph,
          `The joint decision dated ${a.issued} vacated ${header} effective ${a.effective} under ${orderName(a)}.`)
        add('replacement',caption+'cover and ordering paragraphs A–B',
          `The signed cover identifies ${a.holder} and docket ${a.newDocket}. ${a.scope}`)
      }
      const support=[id+'-holder']
      if(!rename)support.push(ref+'-replacement',id+'-cap')
      if(rename && vacatur)support.push(sourceID(vacatur)+'-vacated')
      item.questions.push({question:a.question,answer:a.answer,evidence:ref+(rename?'-name':'-vacated'),support})
    }
    if(!relevant)continue
    item.stage='Authorization change'
    item.occurred=[item.occurred,latest.issued].sort().at(-1)
    const change=vacatur
      ? `${orderName(vacatur)} vacated that authority effective ${vacatur.effective}. Check Order ${vacatur.replacement} for ${vacatur.holder} and verify any later changes.`
      : `${orderName(latest)} amended the holder name to ${latest.holder} after a corporate name change.`
    item.summary=`${header} originally named ${original.holder} in docket ${original.docket}. ${change} Verify the seller’s mandate and the cargo separately.`
    item.check='Reconcile the signed amendment with the original docket and the proposed delivery date. Use current records to verify the counterparty, payee and any agent.'
    const holderQ=item.questions.find(q=>q.evidence===id+'-holder')
    holderQ.answer=`The original named ${original.holder} under docket ${original.docket} on ${original.issued}. ${change}`
    holderQ.support=vacatur?[sourceID(vacatur)+'-vacated',sourceID(vacatur)+'-replacement']:[sourceID(latest)+'-name']
    if(vacatur) {
      if(!item.tags.includes('Vacated authority'))item.tags.push('Vacated authority')
      const termQ=item.questions.find(q=>q.evidence===id+'-term')
      termQ.question=`Did the printed expiry of ${header} for ${original.holder} survive the later decision?`
      termQ.answer=`The original period was ${original.from} through ${original.through}. ${change}`
      termQ.support=[...holderQ.support]
      // Quoting any original scope in isolation can mislead a reader about a vacated grant.
      for(const q of item.questions.filter(q=>item.facts.some(f=>f.ref===id && f.id===q.evidence) && q!==termQ && q!==holderQ)) {
        q.answer+=` ${header} was vacated effective ${vacatur.effective}.`
        q.support=[...q.support||[],sourceID(vacatur)+'-vacated']
      }
    }
  }
  return items
}
