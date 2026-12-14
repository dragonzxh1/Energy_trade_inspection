import { readFileSync, readdirSync } from 'node:fs'
import { digest, validDate } from './energy-sources.mjs'
import { readCorpus } from './energy-corpus.mjs'
import { editorial } from './energy-semantic-checks.mjs'
import { reconcileGas, reconcileShips, relatedDecisions, verifyAmendment } from './energy-archive.mjs'
import { checkRelated } from './energy-order-actions.mjs'
import { shipCase } from './energy-ship-cases.mjs'
import { editorialProof } from './energy-editorial-proof.mjs'

const read=name=>JSON.parse(readFileSync(new URL('../../data/energy-evidence/'+name+'.json',import.meta.url),'utf8'))
export const kind=item=>item.stage==='Ship specification' ? 'vessel' :
  ['Trade authorization','Authorization change'].includes(item.stage) ? 'gas' : 'editorial'

// Produce metadata for pinning a known snapshot. Never replace pins during collection or review.
export async function snapshotPins(dir) {
  const cases=await editorial()
  const proofs=await editorialProof(dir,cases,read('indexed-references'))
  for (const [key,receipt] of proofs) if (receipt.error) throw Error(key+' '+receipt.error)
  const changes=relatedDecisions(dir,read('gas'),read('amendments'))
  return {documents:Object.fromEntries(proofs),related:digest(changes)}
}

export function compareProof(receipt,pin) {
  if (!receipt || receipt.error) return receipt?.error||'source_unavailable'
  if (!pin) return 'unverified_document'
  if (digest(receipt)!==digest(pin)) return 'document_changed'
}

function checkVessels(dir,items,evidence) {
  const replay=new Map(reconcileShips(dir).map(group=>{
    const item=shipCase(group)
    return [item.event,digest(item)]
  }))
  for (const item of items) {
    const fingerprint=replay.get(item.event)
    evidence.set(item.event,{inputs:[fingerprint||null],reasons:fingerprint===digest(item)?[]:['vessel_mismatch']})
  }
}

function checkGas(dir,items,evidence,pins) {
  const orders=read('gas'),changes=read('amendments')
  const expected=new Map(orders.map(o=>[o.url,digest(o)]))
  const replay=new Map(reconcileGas(dir).orders.map(o=>[o.url,digest(o)]))
  for (const change of changes) {
    expected.set(change.url,digest(change))
    try {
      verifyAmendment(dir,change)
      replay.set(change.url,digest(change))
    } catch { /* Keep this document unverified. */ }
  }
  const leads=relatedDecisions(dir,orders,changes)
  const actions=read('order-actions')
  const {verified}=checkRelated(dir,leads,orders)
  for (const a of actions) expected.set(a.url,digest(a))
  for (const a of verified) replay.set(a.url,digest(a))
  const related=digest(leads)
  const byOrder=new Map()
  for (const row of leads) for (const n of row.matches) {
    if (expected.has(row.url) && replay.get(row.url)===expected.get(row.url)) continue
    if (!byOrder.has(n)) byOrder.set(n,[])
    byOrder.get(n).push(row.review)
  }
  for (const item of items) {
    const reasons=new Set(),inputs=[related]
    if (related!==pins.related) reasons.add('related_index_changed')
    for (const s of item.sources) {
      const file=replay.get(s.url)
      inputs.push(file||null)
      if (!file || file!==expected.get(s.url)) reasons.add('order_mismatch')
      for (const r of byOrder.get(s.id.slice(4))||[]) {
        reasons.add(r==='review_clause'?'later_order_unresolved':'order_identity_conflict')
      }
    }
    evidence.set(item.event,{inputs,reasons:[...reasons]})
  }
}

// An independent source comparison is scoped to a frozen item and its exact document
// receipts. A lexical match alone can never manufacture a review for a new draft.
export function matchReading(review,item,inputs,reasons) {
  const entry=review?.entries?.[item.event]
  if (reasons.length || !entry || typeof review.reviewer!=='string' || !review.reviewer.trim() || !validDate(review.checked) ||
      item.sources.some(s=>s.date>review.checked) || entry.draft!==digest(item) ||
      entry.documents!==digest(inputs) || typeof entry.note!=='string' || entry.note.trim().length<12 ||
      (entry.rechecked!==undefined && (!Array.isArray(entry.rechecked) || !/^[a-f0-9]{64}$/.test(entry.semanticInput))) ||
      !item.sources.every(s=>Array.isArray(entry.sources?.[s.id]) && entry.sources[s.id].length>=2 &&
        entry.sources[s.id].every(c=>typeof c==='string' && c.trim()))) return
  return {by:review.reviewer,checked:review.checked,note:entry.note,comparison:digest(entry),
    rechecked:entry.rechecked||[],semanticInput:entry.semanticInput||null}
}

// Missing or corrupted inputs for one family do not grant approval or invalidate unrelated families.
export async function auditEvidence(dir) {
  const items=await readCorpus()
  const trusted=new Map(items.map(item=>[item.event,digest(item)]))
  const pins=read('review-pins'),index=read('watched-index')
  const groups=Object.groupBy(items,kind),evidence=new Map(),errors=[]
  try {
    readdirSync(dir)
  } catch { return {trusted,evidence,errors:['cache_unavailable']} }
  try { checkVessels(dir,groups.vessel,evidence) } catch { errors.push('vessel_archive_unavailable') }
  try { checkGas(dir,groups.gas,evidence,pins) } catch { errors.push('gas_archive_unavailable') }
  try {
    const review=read('review-notes')
    const docs=await editorialProof(dir,groups.editorial,read('indexed-references'),review.entries)
    for (const item of groups.editorial) {
      const inputs=[],reasons=[],methods=[]
      for (const s of item.sources) {
        const key=item.event+'/'+s.id
        const r=docs.get(key)
        const error=compareProof(r,pins.documents[key])
        if (error) reasons.push(error+'/'+s.id)
        methods.push(r?.method||'missing')
        inputs.push(r||null)
      }
      const reading=matchReading(review,item,inputs,reasons)
      evidence.set(item.event,{inputs,reasons,methods,...(reading?{reading}:{})})
    }
  } catch { errors.push('editorial_archive_unavailable') }
  // Pin the source index independently from the text. A restage may take a
  // fresh observation even when the underlying case has not been rewritten.
  for (const item of items) {
    const r=evidence.get(item.event)
    if (!r || kind(item)==='vessel') continue
    r.watch=item.sources.flatMap(s=>{
      const key=item.event+'/'+s.id
      return Object.hasOwn(index,key)?[{url:s.url,fingerprint:index[key]}]:[]
    })
  }
  return {trusted,evidence,errors}
}
