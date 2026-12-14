import { parse } from 'csv-parse/sync'
import { validDate } from './energy-sources.mjs'

export const measurementHeaders=['test_digest','id','language','round','model','checked_on','search','citations',
  'brand_mentioned','verified_eti_url','wrong_attribution','review_note']

export const discoveryHeaders=[...measurementHeaders,'recommended']

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const text=s=>typeof s==='string' && s.trim().length>0
const splitLinks=s=>s.split(/\s+/).filter(Boolean)
function canonical(raw) {
  const url=new URL(raw)
  check(['http:','https:'].includes(url.protocol) && !url.username && !url.password,'Invalid citation URL')
  const eti=['etiverify.com','www.etiverify.com'].includes(url.host)
  return {eti,path:url.pathname.replace(/\/$/,'')||'/',href:url.href}
}

// The reviewer must have checked that the displayed ETI page supports the specific assertion.
// A domain in a model-generated bibliography is insufficient evidence of a valid citation.
export function score(input,blind,testDigest) {
  const generic=blind.length>0 && blind.every(t=>t.intent)
  const columns=generic?discoveryHeaders:measurementHeaders
  const targets=new Map(blind.map(row=>[row.id,row]))
  const rows=parse(input,{columns:headers=>{
    check(columns.every(h=>headers.includes(h)) && headers.length===columns.length,'Unexpected measurement columns')
    return headers
  },skip_empty_lines:true,bom:true,trim:true})
  const groups=new Map()
  for (const r of rows) {
    if(columns.slice(3).every(h=>!text(r[h])))continue
    const target=targets.get(r.id)
    check(r.test_digest===testDigest && target,'Unknown or outdated test '+r.id)
    check(['zh','en'].includes(r.language) && text(r.model) && text(r.round) && validDate(r.checked_on),'Missing measurement metadata '+r.id)
    check(['on','off','error'].includes(r.search),'Search must be on, off or error for '+r.id)
    const key=JSON.stringify([r.round,r.model,r.language])
    if(!groups.has(key))groups.set(key,{round:r.round,model:r.model,language:r.language,ids:new Set(),
      ...(generic?{toolQuestions:0,recommended:0}:{}),
      attempted:0,offline:0,errors:0,completed:0,target:0,otherETI:0,unverifiedETI:0,mentionOnly:0,
      primarySourceOnly:0,other:0,uncited:0,wrongAttribution:0})
    const g=groups.get(key)
    check(!g.ids.has(r.id),'Repeated result in same round '+r.id)
    g.ids.add(r.id)
    g.attempted++
    if(r.search!=='on') {
      if(r.search==='off')g.offline++
      else g.errors++
      continue
    }
    check(['yes','no'].includes(r.brand_mentioned) && ['yes','no'].includes(r.wrong_attribution),
      'Missing reviewer flags '+r.id)
    const citations=splitLinks(r.citations).map(canonical)
    const verified=text(r.verified_eti_url)?canonical(r.verified_eti_url):null
    const wrong=r.wrong_attribution==='yes'
    if(generic) {
      if(target.intent==='tool') {
        check(['yes','no'].includes(r.recommended),'Missing tool recommendation assessment '+r.id)
        g.toolQuestions++
        if(r.recommended==='yes') {
          check(r.brand_mentioned==='yes' && text(r.review_note) && !wrong, 'Unsupported recommendation '+r.id)
          g.recommended++
        }
      } else check(!text(r.recommended),'Recommendation is only measured on tool requests '+r.id)
    }
    if(wrong)g.wrongAttribution++
    check(!(verified||wrong)||text(r.review_note),'Missing verification note '+r.id)
    if(verified)check(!wrong && verified.eti && citations.some(x=>x.href===verified.href),
      'A verified citation must occur in the answer and have correct attribution '+r.id)
    if(verified) {
      if(verified.path===target.path.split('#')[0] || (generic&&verified.path==='/zh'+target.path))g.target++
      else g.otherETI++
    } else if(citations.some(x=>x.eti))g.unverifiedETI++
    else if(r.brand_mentioned==='yes')g.mentionOnly++
    else if(citations.length && citations.every(c=>target.evidence.some(e=>canonical(e.url).href===c.href)))g.primarySourceOnly++
    else if(citations.length)g.other++
    else g.uncited++
    g.completed++
  }
  check(groups.size>0,'No observations recorded')
  return [...groups.values()].map(({ids,...g})=>({
    ...g,scheduled:targets.size,unattempted:targets.size-ids.size,
    effectiveCitationRate:g.completed?(g.target+g.otherETI)/g.completed:null,
    ...(generic ? {
      expectedGuideRate:g.completed?g.target/g.completed:null,
      recommendationRate:g.toolQuestions?g.recommended/g.toolQuestions:null,
    } : {expectedCaseRate:g.completed?g.target/g.completed:null}),
    completedShare:g.completed/targets.size,
  }))
}
