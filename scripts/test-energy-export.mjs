// Offline check of a fresh export. Scored observations belong in a different CSV.
import fs from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import {parse} from 'csv-parse/sync'
import {score} from './lib/energy-geo-results.mjs'
import {audit,benchmark} from './lib/energy-benchmark.mjs'
const out=process.argv[2]
if (!out || process.argv.length!==3) throw Error('Use node scripts/test-energy-export.mjs EXPORT_DIRECTORY')
const readOut=name=>fs.readFileSync(join(out,name),'utf8')
const exported=await benchmark(), summary=audit(exported)
assert.deepEqual(JSON.parse(readOut('audit.json')),summary)
const readTable=name=>parse(readOut(name+'.csv'),{columns:true,bom:true})
const facts=readTable('facts'),q=readTable('questions'),all=readTable('catalog'), prompts=readTable('blind'), key=readTable('answer-key'),meas=readTable('measurements')
assert.equal(facts.length,summary.totals.facts); assert.equal(q.length,summary.totals.questions);assert.equal(all.length,summary.totals.events)
assert.equal(meas.length,2*prompts.length)
assert.throws(()=>score(readOut('measurements.csv'),exported.blind,summary.testDigest),/No observations/)
const byFact=new Map(facts.map(f=>[f.event+'#'+f.evidence_id,f]))
assert.equal(byFact.size,facts.length)
for (const item of exported.items) {
  for (const fact of item.facts) {
    const source=item.sources.find(s=>s.id===fact.ref)
    const record=byFact.get(item.event+'#'+fact.id)
    assert.equal(record.fact,fact.fact)
    assert.equal(record.locator,fact.locator)
    assert.equal(record.source_date,source.date)
    assert.equal(record.official_url,source.url)
    assert.equal(record.source_record,source.key||'')
    assert.equal(record.record_fingerprint,source.fingerprint||'')
    assert.equal(record.original_sha256,source.sha256||'')
  }
}
const byPath=new Map(q.map(i=>[i.draft_path,i]))
assert.equal(byPath.size,q.length)
assert.equal(new Set(facts.map(f=>f.official_url)).size,summary.totals.documents)
for(const [n,item] of exported.items.entries()) {
  assert.equal(all[n].event,item.event)
  assert.equal(all[n].draft_path,'/case/'+item.path)
  assert.equal(all[n].title,item.title)
  assert.equal(all[n].summary,item.summary)
  for(const [pos,qa] of item.questions.entries()) {
    const row=byPath.get('/case/'+item.path+'#question-'+(pos+1))
    assert.equal(row.event,item.event)
    assert.equal(row.question,qa.question)
    assert.equal(row.answer,qa.answer)
    assert.equal(row.evidence_ids,[qa.evidence,...qa.support||[]].join(' | '))
  }
}
for(const row of q) {
 const refs=row.evidence_ids.split(' | ').map(id=>byFact.get(row.event+'#'+id))
 for(let k of ['locator','source_date','official_url'])assert.equal(row[k],refs.map(r=>r[k]).join(' | '))
}
for(const [n,i] of exported.blind.entries()){
 assert.deepEqual(prompts[n],{id:i.id,en:i.en,zh:i.zh})
 assert.equal(key[n].id,i.id)
 assert.equal(key[n].event,i.event)
 assert.equal(key[n].reference_answer,byPath.get(i.path).answer)
 assert.equal(key[n].urls,byPath.get(i.path).official_url)
}
const probes=readTable('discovery'),probeKey=readTable('discovery-key'), probeMeas=readTable('discovery-measurements')
assert.equal(probes.length,summary.discovery.pairs)
assert.equal(probeKey.length,probes.length)
assert.equal(probeMeas.length,2*probes.length)
assert.throws(()=>score(readOut('discovery-measurements.csv'),exported.discovery,summary.discoveryDigest),/No observations/)
for(const [n,p] of exported.discovery.entries()) {
  assert.deepEqual(probes[n],{id:p.id,en:p.en,zh:p.zh})
  assert.equal(probeKey[n].guide_en,p.path)
  assert.equal(probeKey[n].guide_zh,'/zh'+p.path)
  assert.equal(probeKey[n].related_cases_after_review,p.examples.map(x=>x.path).join(' | '))
  for(const e of p.examples)assert.equal(byPath.get(e.path).question,e.en)
}
for (const [table,tests,hash] of [[meas,exported.blind,summary.testDigest],[probeMeas,exported.discovery,summary.discoveryDigest]]) {
  for(const [i,row] of table.entries()) {
    assert.equal(row.id,tests[Math.floor(i/2)].id)
    assert.equal(row.language,i%2?'en':'zh')
    assert.equal(row.test_digest,hash)
    assert.ok(Object.values(row).slice(3).every(s=>!s))
  }
}
console.log("PASS discovery blind",probes.length,"pairs",probeMeas.length,"rows")
console.log("PASS CSV roundtrip",q.length,"Q&A",facts.length,"claims",key.length,"bilingual pairs",meas.length,"blank result slots, no measurements")
