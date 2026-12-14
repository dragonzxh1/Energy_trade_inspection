import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readCorpus } from './lib/energy-corpus.mjs'
import { gasCases } from './lib/energy-gas-cases.mjs'
import { orderAction, applyOrderActions } from './lib/energy-order-actions.mjs'
import { digest } from './lib/energy-sources.mjs'

const read=name=>JSON.parse(readFileSync(new URL('../data/energy-evidence/'+name+'.json',import.meta.url),'utf8'))
const original={order:'1234',holder:'Example Energy LLC',issued:'2021-01-29',docket:'20-01-NG',cap:300,
  from:'2021-02-01',through:'2023-01-31'}
const row={id:'1234-A',date:'6/1/22',matches:['1234'],review:'review_clause',priority:'check_original',
  url:'https://www.energy.gov/sites/default/files/2022-06/fixture.pdf',sha256:digest('fixture'),
  docket:'20-1-NG',holder:original.holder}
const cover='Example Energy LLC FE Docket No. 20-01-NG ORDER VACATING 1234-A June 1, 2022'
const clause='Order No. 1234 is hereby vacated effective May 31, 2022.'
const signature='Issued in Washington, D.C., on June 1, 2022.'
const check=(change={},pages=[cover,clause,signature])=>orderAction({...row,...change},original,pages)
assert.equal(check().effective,'2022-05-31')
assert.throws(()=>check({holder:'Another name LLC'}),/holder_or_issue/)
assert.throws(()=>check({matches:['1234','1235']}),/identity_conflict/)
assert.throws(()=>check({docket:'20-2-NG'}),/order_or_docket/)
assert.throws(()=>check({date:'6/2/22'}),/signature_date/)
assert.throws(()=>check({},[cover,clause]),/signature_date/)
assert.throws(()=>check({},[cover,clause.replace('1234','1243'),signature]),/different_parent/)
assert.throws(()=>check({},[cover,clause,clause,signature]),/different_parent/)
assert.throws(()=>check({},[cover,clause.replace('2022','2023'),signature]),/outside_term/)
const heading=cover.replace('VACATING','GRANTING')
const amount='A. In DOE/FE Order No. 1234, the volume amount is amended from 300 Bcf to 400 Bcf for a term not to exceed two years. B. All other obligations, rights, and responsibilities remain.'
assert.equal(check({},[heading,amount,signature]).cap,400)
assert.throws(()=>check({},[heading,amount.replace('300','301'),signature]),/volume_link/)
const holder='Example Gas LLC (formerly Example Energy LLC)'
const renamed=heading.replace(original.holder,holder)
const naming='A. The name of the authorization holder of DOE/FE Order No. 1234 is amended to Example Gas LLC. B. All obligations apply to Example Gas LLC.'
assert.equal(check({holder},[renamed,naming,signature]).next,'Example Gas LLC')
assert.throws(()=>check({holder},[renamed,naming.replace('Gas','Coal'),signature]),/name_link/)
console.log('PASS holder, signature, docket, parent order, dates, clauses and original volume')

const grants=read('gas'),actions=read('order-actions'),items=await readCorpus()
const prior=gasCases(grants,read('amendments'))
const owners=new Map(items.flatMap(i=>i.sources.map(s=>[s.id,i])))
assert.ok(actions.length>=40)
for (const a of actions) {
  const id='doe-'+a.order.toLowerCase(),item=owners.get(id)
  assert.equal(item,owners.get('doe-'+a.parent))
  const old=prior.find(i=>i.event===item.event)
  assert.equal(old.path,item.path)
  const fact=item.facts.find(f=>f.ref===id)
  assert.ok(fact.fact.includes(a.order) && fact.fact.includes(a.issued))
  const q=item.questions.find(q=>q.evidence===fact.id)
  assert.ok(q.support.some(key=>key.startsWith('doe-'+a.parent+'-')))
  assert.ok(item.summary.includes(a.order))
  for (const prev of old.questions) {
    const refs=[prev.evidence,...prev.support||[]]
    if (!refs.some(r=>r.startsWith('doe-'+a.parent+'-'))) continue
    const next=item.questions.find(n=>n.question===prev.question)
    assert.ok(next.support.includes(fact.id) && next.answer.includes(a.order))
    if (refs.some(r=>r.endsWith('-term') && !r.startsWith('doe-'+a.parent+'-'))) {
      assert.ok(next.answer.includes(prev.answer))
    }
  }
  if (a.action==='rename') assert.ok(item.entities.includes(a.next))
  if (a.action==='vacate') assert.ok(q.answer.includes(a.effective))
  if (a.action==='volume') assert.ok(q.answer.includes(a.old+' Bcf to '+a.cap+' Bcf'))
}
const [a]=actions
assert.throws(()=>applyOrderActions(structuredClone(prior),grants,[a,a]),/unmatched_followup/)
assert.throws(()=>applyOrderActions(structuredClone(prior),grants,[{...a,docket:'20-02-NG'}]),/unmatched_followup/)
console.log('PASS sourced amendments update earlier answers on the same event and preserve comparisons')
