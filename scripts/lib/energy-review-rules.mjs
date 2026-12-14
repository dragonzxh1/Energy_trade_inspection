import { digest, publisher } from './energy-sources.mjs'
import { kind } from './energy-audit-evidence.mjs'
import { prepareCase } from './energy-minimax.mjs'
import { validateReceipt } from './energy-semantic-checks.mjs'
import { CANADA_SHIPS, UK_SHIPS, US_TANKERS } from './energy-endpoints.mjs'

export const policy='energy-review-v3'
const unique=rows=>[...new Set(rows)].sort()
const feeds=new Map([
  [UK_SHIPS,'uk-ships'],[CANADA_SHIPS,'ca-ships'],[US_TANKERS,'us-tankers-2025-01'],
  ['GOV.UK','uk-news'],['Rechtspraak','nl-decisions'],['Dutch Public Prosecution Service','nl-prosecutions'],
  ['US EPA','us-fuel-settlements'],['European Public Prosecutor’s Office','eu-prosecutions'],['Singapore CPIB','sg-bunkers']
])
const restricted=new Set(['Singapore Courts','Hong Kong Customs','Press Information Bureau, India'])

const nums=t=>(t.replace(/(\d)[, ](?=\d{3}\b)/g,'$1').match(/\b\d+(?:\.\d+)?\b/g)||[]).map(Number)
function sourceNumbers(item,facts) {
  const text=facts.map(f=>f.fact).join(' ')
  const values=new Set(nums(text+' '+item.entities.join(' ')))
  for (const src of item.sources.filter(s=>facts.some(f=>f.ref===s.id))) {
    for (const n of src.date.split('-')) values.add(Number(n))
  }
  if (/\btwentieth\b/i.test(text)) values.add(20)
  const swing=text.match(/discount of USD ([\d.]+) per barrel to a premium of the same size/)
  if (swing) values.add(2*Number(swing[1]))
  const relative=text.match(/(\d+) percent of its actual value/)
  if (relative) values.add(100-Number(relative[1]))
  const delivery=text.match(/order was for (\d+) tonnes.*return (\d+) tonnes/i)
  if (delivery && Number(delivery[1])) values.add(100*Number(delivery[2])/Number(delivery[1]))
  return values
}

export function contentProblems(item) {
  const problems=[]
  const unfinished=['Civil complaint','Criminal charges','Customs seizure','Investigation','Regulatory settlement'].includes(item.stage)
  const claims=[item.title,item.summary,...item.facts.map(f=>f.fact),...item.questions.map(q=>q.answer)]
  if (unfinished && claims.some(s=>/\b(?:was|were|is|are|been|person)\s+(?:found guilty|convicted|sentenced)|\bpleaded guilty|\bthe court convicted\b/i.test(s))) {
    problems.push('stage_conflict')
  }
  const check=(label,text,facts)=>{
    const values=sourceNumbers(item,facts)
    if (nums(text).some(n=>!values.has(n))) problems.push('unsupported_number/'+label)
  }
  check('summary',item.summary,item.facts)
  for (const [i,q] of item.questions.entries()) {
    const refs=new Set([q.evidence,...q.support||[]])
    check('q'+(i+1),q.answer,item.facts.filter(f=>refs.has(f.id)))
  }
  return problems
}

export function relatedFeeds(item,health) {
  const names=item.sources.map(s=>feeds.get(s.url)||feeds.get(publisher(s.url))).filter(Boolean)
  if (kind(item)==='gas') names.push(...health.filter(h=>h.feed.startsWith('us-gas-')).map(h=>h.feed))
  return unique(names)
}

// Separate content findings from distribution conditions. Industry warnings and name-only
// leads cannot imply common identity, fraud, or a change of a sanctions designation.
export function assess(row,{trusted,evidence,semantic,alerts,health}) {
  const {item}=row.payload
  const type=kind(item)
  const problems=[],missing=[],blocks=[],hints=[]
  const record=evidence.get(row.event_key)
  const same=row.digest===digest(row.payload) && item.event===row.event_key && trusted.get(row.event_key)===digest(item)
  if (!same) problems.push('unrecognized_revision')
  if (row.source_changed) problems.push('source_changed')
  if (record?.watch) {
    const seen=new Map(row.payload.observations.map(o=>[o.url,o.fingerprint]))
    const expected=new Map(record.watch.map(o=>[o.url,o.fingerprint]))
    if (record.watch.some(o=>!seen.has(o.url))) missing.push('index_missing')
    if (row.payload.observations.some(o=>expected.get(o.url)!==o.fingerprint)) problems.push('index_changed')
  }
  if (!record || !record.inputs?.length) missing.push('archive_unavailable')
  for (const issue of record?.reasons||[]) {
    if (/^(source_unavailable|reference_missing|unverified_document)/.test(issue)) missing.push(issue)
    else problems.push(issue)
  }
  const matches=alerts.get(row.event_key)||[]
  for (const m of matches) {
    if (m.reason==='name_in_title') hints.push('name_only')
    else if (['docket_conflict','same_order','same_imo'].includes(m.reason)) problems.push(m.reason)
  }
  if (row.check_related_pages.length) blocks.push('existing_page')
  const required=relatedFeeds(item,health)
  if (type==='gas' && !required.length) missing.push('feed_unhealthy/us-gas')
  for (const k of required) if (health.find(h=>h.feed===k)?.state!=='ok') missing.push('feed_unhealthy/'+k)
  let input=null,checks
  if (type==='editorial' && same) {
    if (record?.methods?.includes('indexed_reference')) blocks.push('indexed_reference')
    if (item.sources.some(s=>restricted.has(publisher(s.url)))) blocks.push('reuse_unconfirmed')
    problems.push(...contentProblems(item))
    try {
      const packet=prepareCase(item)
      input=packet.hash
      checks=validateReceipt(semantic.get(row.digest+'/'+input),packet)
      const reading=record?.reading
      if (!checks && !reading) missing.push('semantic_pending')
      for (const [unit,code] of checks||[]) {
        if (code==='ok') continue
        // Only a missing-detail concern can be resolved with a second documented
        // source reading for this exact prompt and unit. Never waive contradictions.
        if (code==='evidence' && reading?.semanticInput===input && reading.rechecked.includes(unit)) {
          hints.push('corroborated/'+unit)
        } else problems.push('model/'+unit+'/'+code)
      }
    } catch { problems.push('unsafe_input') }
  }
  const reasons=unique([...missing,...problems])
  const result=problems.length?'hold':missing.length?'incomplete':'passed'
  const releaseBlocks=unique(blocks)
  const context=digest({policy,revision:row.digest,record:record||null,checks:checks||null,input,
    matches:matches.filter(m=>m.reason!=='name_in_title').map(m=>[m.reason,m.fingerprint]).sort(),
    related:row.check_related_pages,required,reasons,releaseBlocks})
  return {event:row.event_key,revision:row.digest,state:row.state,kind:type,context,result,reasons,
    releaseBlocks,hints:unique(hints),evidence:record?.methods||[],modelUnits:checks?.length||0,
    modelFlags:(checks||[]).filter(([,code])=>code!=='ok').map(alert=>alert.join('/')),
    reading:same && record?.reading ? {by:record.reading.by,checked:record.reading.checked,note:record.reading.note} : null,
    facts:item.facts.length,questions:item.questions.length}
}
