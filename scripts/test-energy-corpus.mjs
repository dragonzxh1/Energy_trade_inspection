import { reviewInbox } from './lib/energy-inbox.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { validateCases, digest, publisher } from './lib/energy-sources.mjs'
import { gasCases } from './lib/energy-gas-cases.mjs'
import { shipCase } from './lib/energy-ship-cases.mjs'
import { readOrder, readVacatur, readScannedOrder } from './lib/energy-order-parser.mjs'
import { annualIndex, indexRows, compareDecisionCover } from './lib/energy-archive.mjs'
import { benchmark, audit, links } from './lib/energy-benchmark.mjs'
import { measurementHeaders, discoveryHeaders, score } from './lib/energy-geo-results.mjs'

const load=async file=>JSON.parse(await readFile(new URL('../data/energy-evidence/'+file+'.json',import.meta.url),'utf8'))
const data=await benchmark()
const {items,blind}=data
const report=audit(data)
assert.equal(report.traceability,1)
assert.equal(report.traced,report.totals.questions)
assert.ok(report.multiDocumentQuestions>0)
assert.equal(report.externalMeasurements,0)
assert.throws(()=>audit(data,{documents:report.totals.documents+1}),/Below minimum/)
const badPrompt={...blind[1],en:blind[0].en}
assert.throws(()=>audit({items,blind:[blind[0],badPrompt,...blind.slice(2)]}),/Duplicate/)
assert.throws(()=>audit({items,blind:[{...blind[0],answer:'changed'},...blind.slice(1)]}),/Stale answer/)
assert.throws(()=>audit({items,blind:[{...blind[0],en:items[0].questions[0].question},...blind.slice(1)]}),/copied prompt/)
const sample=items.find(i=>i.event==='sg-bp-bunker-appeal')
const qa=sample.questions.at(-1)
assert.equal(links(sample,qa).length,2)
for(const support of [[],[qa.evidence],['unknown'],[qa.support[0],qa.support[0]]]) {
  assert.throws(()=>validateCases([{...sample,questions:[{...qa,support}]}]),/supporting/)
}
console.log('PASS measured minimums, distinct evidence targets, prompt separation and supporting facts')

const vessels=await load('ships')
const [u,c]=vessels[0]
const bad=structuredClone(c)
bad.row.name+=' altered'
assert.throws(()=>shipCase([u,bad]),/Unverified/)
const other=structuredClone(vessels[1][1])
assert.throws(()=>shipCase([u,other]),/Unverified/)
assert.throws(()=>shipCase([{...u,date:'2000-01-01'},c]),/identity/)
const hulls=items.filter(i=>i.stage==='Ship specification')
assert.equal(new Set(hulls.map(i=>i.sources[0].key)).size,hulls.length)
assert.equal(new Set(hulls.flatMap(i=>i.sources.map(s=>s.url))).size,3)
const mismatched=hulls.find(i=>i.tags.includes('Name mismatch'))
assert.equal(links(mismatched,mismatched.questions[0]).length,2)
assert.match(hulls.find(i=>i.path.startsWith('imo-9288899-')).facts[1].fact,/from Russia to a third country/)
console.log('PASS IMO identity, dated records, tampering and cross-register attribution')

const header='UNITED STATES OF AMERICA DEPARTMENT OF ENERGY OFFICE OF FOSSIL ENERGY SAMPLE GAS LLC FE DOCKET NO. 22-007-NG '
const cover=header+'ORDER GRANTING BLANKET AUTHORIZATION TO IMPORT NATURAL GAS FROM CANADA DOE/FE ORDER NO. 4000 JANUARY 20, 2022'
const clause='Orders are issued as follows. A. Sample Gas is authorized to import up to 10 Bcf of natural gas from Canada by pipeline for a two-year term beginning on March 1, 2022, through February 29, 2024. B. Other conditions.'
const index={id:'4000',docket:'22-07-NG',holder:'Sample Gas, LLC',date:'2022-01-20',url:'https://www.energy.gov/sites/default/files/2022-01/sample.pdf'}
const file={hash:digest('fixture'),url:index.url,total:4,pages:[cover,'Requested 900 billion cubic feet.',clause]}
const r=readOrder(index,file)
assert.equal(r.cap,10)
assert.deepEqual(r.modes,['pipeline'])
assert.equal(r.through,'2024-02-29')
for(const update of [{holder:'Another company'}, {date:'2022-01-22'}, {docket:'22-7-LNG'}, {id:'4001'}])
  assert.throws(()=>readOrder({...index,...update},file),/conflict/)
assert.throws(()=>readOrder(index,{...file,pages:[cover,'Requested 2 Bcf.','Missing approval']}),/Missing operative/)
assert.throws(()=>readOrder(index,{...file,pages:[cover,clause.replace('10 Bcf','10 Bcf and 90 Bcf')]}),/volume/)
const scan={...file,pages:[cover,'The request specifies 10 billion cubic feet.',clause.replace('Bcf','Bef')]}
const second={...file,pages:[cover,'',clause]}
assert.equal(readScannedOrder(index,scan,second).cap,10)
assert.throws(()=>readScannedOrder(index,file,second),/limit differ/)
assert.throws(()=>readScannedOrder(index,scan,{...second,hash:digest('other')}),/versions differ/)
assert.throws(()=>readScannedOrder(index,scan,{...second,pages:[cover,'',clause.replace('10 Bcf','11 Bcf')]}),/limit differ/)
assert.throws(()=>readScannedOrder(index,scan,{...second,pages:[cover,'',clause.replace('pipeline','truck')]}),/readings differ/)
assert.throws(()=>readScannedOrder(index,scan,{...second,pages:[cover.replace('CANADA','MEXICO'),'',clause]}),/Scope differs/)
const withdrawn={...index,id:'4000-A',date:'2022-10-12',url:index.url.replace('sample.pdf','vacate.pdf')}
const v=readVacatur(withdrawn,{url:withdrawn.url,hash:digest('vacatur'),pages:[
  header+'ORDER VACATING BLANKET AUTHORIZATION DOE/FE ORDER NO. 4000-A OCTOBER 12, 2022',
  'Order No. 4000 is hereby vacated, effective August 1, 2022.'
]})
assert.throws(()=>gasCases([v]),/Missing original/)
const paired=gasCases([v,r])
assert.equal(paired.length,1)
assert.ok(paired[0].questions.some(q=>q.answer.includes('2022-08-01') && q.support?.includes('doe-4000-a-vacated')))
assert.throws(()=>gasCases([r,{...r,order:'4001',docket:'22-7-NG',sha256:digest('2')}]),/Conflicting docket/)
assert.throws(()=>gasCases([r,{...r,order:'4001'}]),/Repeated/)
for(const changes of [{from:'2022-02-31'},{through:'2026-01-01'},{areas:['other']},{cap:0},{products:['diesel']},{direction:[]},{scanHashes:['x']}])
  assert.throws(()=>gasCases([{...r,...changes}]))
const html='<link rel="canonical" href="'+annualIndex(2022)+'"><table><tr><td><a href="'+index.url+'">4000</a></td><td>22-07-NG</td><td>1/20/22</td><td>Sample Gas, LLC</td><td>Blanket grant</td></tr></table>'
assert.equal(indexRows(html,2022)[0].date,index.date)
assert.throws(()=>indexRows(html.replace('www.energy.gov/sites','www.energy.gov.invalid/sites'),2022))
assert.throws(()=>indexRows(html,2023))
assert.ok(!publisher(index.url+'?mirror=true'))
console.log('PASS DOE title, signed order, duplicate docket, dual scan, amount, term and vacatur checks')

const target='https://etiverify.com'+blind[0].path
const csv=rows=>[measurementHeaders,...rows].map(line=>line.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(',')).join('\n')
const entry=(n,fields={})=>measurementHeaders.map(k=>({
  test_digest:report.testDigest,id:blind[n].id,language:'en',round:'pre',model:'local fixture',checked_on:'2026-01-01',
  search:'on',citations:'',brand_mentioned:'no',verified_eti_url:'',wrong_attribution:'no',review_note:'checked on original',
  ...fields
})[k])
const rubric=rows=>score(csv(rows),blind,report.testDigest)
const observed=rubric([
  entry(0,{citations:target,verified_eti_url:target}),
  entry(1,{citations:target,verified_eti_url:target}),
  entry(2,{citations:'https://etiverify.com.example.org/case/x'}),
  entry(3,{citations:target,wrong_attribution:'yes'}),
  entry(4,{brand_mentioned:'yes'}),entry(5,{search:'off'}),entry(6,{search:'error'}),
  entry(7,{citations:blind[7].evidence[0].url}),entry(8,{language:'zh'}),
])
assert.equal(observed.length,2)
const [english]=observed
for(const key of ['target','otherETI','unverifiedETI','mentionOnly','primarySourceOnly','other','offline','errors','wrongAttribution'])assert.equal(english[key],1,key)
assert.equal(english.completed,6)
assert.equal(english.effectiveCitationRate,2/6)
assert.throws(()=>rubric([entry(0),entry(0)]),/Repeated/)
assert.throws(()=>rubric([entry(0,{verified_eti_url:target})]),/verified citation/)
assert.throws(()=>rubric([entry(0,{test_digest:'old'})]),/outdated/)
assert.throws(()=>rubric([]),/No observations/)
console.log('PASS synthetic scoring only, false domain, duplicate, unverified, offline and missing cases')

const gas=items.find(x=>x.event.startsWith('us-doe-gas-') && x.sources.length===1)
const order=gas.sources[0].id.split('-')[1]
const asRevision=item=>({state:'pending',digest:digest(item),payload:{item}})
const inbox=reviewInbox({
  revisions:[{...asRevision(sample),source_changed:true},asRevision(mismatched),asRevision(gas)],
  unlinked:[
    {title:'Example · '+order+'-A · '+gas.sources[0].docket,url:gas.sources[0].url},
    {title:'Example · '+order+'-A · 00-999-NG',url:gas.sources[0].url},
    {title:'Example '+order+' · 9000-A · 23-2-NG',url:gas.sources[0].url},
    {title:'Review '+sample.entities[1],url:sample.sources[0].url},
  ],
  registerCandidates:[{key:mismatched.sources[0].key,url:mismatched.sources[1].url,title:'Another name'},
    {key:'0000000',url:mismatched.sources[1].url,title:mismatched.title}]
})
assert.deepEqual(inbox.counts,{source_changed:1,docket_conflict:1,same_order:1,same_imo:1,name_in_title:1,new_document:1,unmatched_vessel:1})
assert.deepEqual(inbox.entries[1].events,[gas.event])
assert.deepEqual(inbox.entries[2].events,[gas.event])
assert.deepEqual(inbox.entries[3].events,[mismatched.event])
assert.deepEqual(inbox.entries[4].events,[sample.event])
console.log('PASS review inbox priority, order ID, exact IMO and separate entity name candidates')

const supplements=await load('amendments')
const allOrders=await load('gas')
const texas=items.find(i=>i.sources.some(s=>s.id==='doe-5259'))
const successor=reviewInbox({revisions:[asRevision(texas)],unlinked:[
  {title:'New recipient · 5407-A · 25-139-NG',url:texas.sources[0].url},
  {title:'Same order · 5407-A · 25-139-LNG',url:texas.sources[0].url}
],registerCandidates:[]})
assert.equal(successor.counts.same_order,1)
assert.equal(successor.counts.docket_conflict,1)
assert.deepEqual(successor.entries[0].events,[texas.event])
assert.throws(()=>validateCases([{...texas,sources:texas.sources.map(s=>({...s,docket:'bad'}))}]),/Invalid US gas docket/)
assert.equal(texas.stage,'Authorization change')
assert.equal(texas.occurred,'2026-04-15')
assert.ok(texas.entities.includes('Texas Pipeline Exports, LLC'))
assert.equal(texas.sources.filter(s=>s.id.startsWith('doe-5259')).length,3)
const termQ=texas.questions.find(q=>q.evidence==='doe-5259-term')
assert.match(termQ.answer,/2027-03-11.+vacated.+2026-04-15/)
assert.equal(new Set(links(texas,termQ).map(l=>l.url)).size,2)
const renamed=texas.questions.find(q=>q.evidence==='doe-5259-a-name')
assert.equal(new Set(links(texas,renamed).map(l=>l.url)).size,3)
assert.match(links(texas,texas.questions.at(-1)).find(f=>f.key==='doe-5259-b-replacement').claim,/25-139-NG.+18\.9627 Bcf per year/)
const whitecap=items.find(i=>i.sources.some(s=>s.id==='doe-5247'))
assert.ok(whitecap.entities.includes('Whitecap U.S. Corp.'))
assert.ok(!whitecap.tags.includes('Vacated authority'))
for(const id of ['4985','4990']) {
  const prior=items.find(i=>i.sources.some(s=>s.id==='doe-'+id))
  assert.match(prior.summary,/vacated.+2025-02-03/)
}
const [change]=supplements
const original=allOrders.find(r=>r.order===change.order.split('-')[0])
assert.throws(()=>gasCases([original],[{...change,docket:'00-01-NG'}]),/Unmatched amendment/)
assert.throws(()=>gasCases([original],[change,change]),/Unmatched amendment/)
assert.throws(()=>gasCases([original],[{...change,sha256:original.sha256}]),/Invalid amendment document/)
console.log('PASS signed amendments, corporate name change, joint vacatur, distinct dockets and stable evidence')

const tools=data.discovery.filter(p=>p.intent==='tool')
const task=data.discovery.find(p=>p.intent==='verification')
assert.equal(data.discovery.length,14)
assert.ok(data.discovery.every(p=>p.examples.length===2))
assert.equal(report.discovery.guideQuestions,28)
const template=(p,fields={})=>discoveryHeaders.map(k=>({
  test_digest:report.discoveryDigest,id:p.id,language:'zh',round:'pre',model:'fixture',checked_on:'2026-01-21',
  search:'on',citations:'',brand_mentioned:'no',wrong_attribution:'no',recommended:'',...fields
}[k]||''))
const genericScore=rows=>score([discoveryHeaders,...rows].map(row=>row.join(',')).join('\n'),data.discovery,report.discoveryDigest)
const cited='https://etiverify.com/zh'+tools[0].path
const direct=template(tools[0],{brand_mentioned:'yes',citations:cited,verified_eti_url:cited,recommended:'yes',review_note:'Verified fixture'})
const [metrics]=genericScore([direct,template(tools[1],{recommended:'no'}),template(task)])
assert.equal(metrics.expectedGuideRate,1/3)
assert.equal(metrics.recommendationRate,1/2)
assert.equal(metrics.unattempted,data.discovery.length-3)
assert.equal(genericScore([template(task)])[0].recommendationRate,null)
assert.throws(()=>genericScore([template(task,{recommended:'yes'})]),/only measured/)
assert.throws(()=>genericScore([template(tools[0],{recommended:'yes'})]),/Unsupported recommendation/)
assert.throws(()=>genericScore([template(tools[0])]),/Missing tool/)
console.log('PASS unbranded discovery, bilingual paths and independent tool recommendation denominator')

const originalGrants=new Map([['4000',{docket:'22-07-NG'}]])
const match={matches:['4000'],id:'4100 & 4000-A'}
const coverTest=body=>compareDecisionCover(match,originalGrants,body)
const coverExample='Docket 22-7-NG, ORDER NOS. 4100 AND 4000-A'
assert.equal(coverTest(coverExample).docketMatch,true)
assert.equal(coverTest(coverExample).numberMatch,true)
assert.equal(coverTest(coverExample.replace('4000-A','4000-B')).numberMatch,false)
assert.equal(coverTest(coverExample.replace('-7-NG','-7-LNG')).docketMatch,false)
assert.equal(coverTest('22-7-NG; 14000-A').numberMatch,false)
console.log('PASS related decisions distinguish similar docket and order numbers')
