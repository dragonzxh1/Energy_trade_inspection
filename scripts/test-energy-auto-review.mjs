import assert from 'node:assert/strict'
import pg from 'pg'
import { autoReview, publishReviewed } from './lib/energy-auto-review.mjs'
import { assess, contentProblems } from './lib/energy-review-rules.mjs'
import { assistanceBatch, auditDrafts, editorial } from './lib/energy-semantic-checks.mjs'
import { identify, indexedReceipt, matchesAnchors } from './lib/energy-editorial-proof.mjs'
import { compareProof, matchReading } from './lib/energy-audit-evidence.mjs'
import { digest } from './lib/energy-sources.mjs'
import { prepareCase, model } from './lib/energy-minimax.mjs'
import { watchFeeds } from './lib/energy-watch.mjs'
import { decide, observe, stage, transact } from './lib/energy-review.mjs'

const cases=await editorial()
const first=cases[0],second=cases.find(i=>i.event==='uk-fcdo-2026-10-08')
const amsterdam=cases.find(i=>i.event==='nl-ghams-2022-3246')
assert.equal(amsterdam.occurred,'2022-09-27')
assert.equal(amsterdam.sources[0].date,'2022-10-06')
assert.equal(cases.find(i=>i.event==='it-fuel-family-2025').stage,'Mixed proceedings')
assert.equal(cases.find(i=>i.event==='us-misulovin-diesel-1996').questions[2].support[0],'record')
const correction=structuredClone(cases.find(i=>i.event==='it-milan-warehouse-2026'))
correction.questions[2].answer=correction.questions[2].answer.replace('23.5','235')
assert.deepEqual(contentProblems(correction),['unsupported_number/q3'])
correction.summary='The company was convicted. This paragraph overstates the stage.'
assert.ok(contentProblems(correction).includes('stage_conflict'))
assert.throws(()=>identify(first,first.sources[0],'<title>Just a moment</title>'+'x'.repeat(2000)),/unavailable/)
assert.throws(()=>identify(first,first.sources[0],'<title>Olie</title><body>rapport '+'x'.repeat(480)+'</body>'),/document_date/)
assert.throws(()=>indexedReceipt(first,first.sources[0],{}),/reference_missing/)
assert.equal(compareProof({fingerprint:'new'},{fingerprint:'old'}),'document_changed')
assert.equal(compareProof(undefined,{}),'source_unavailable')
console.log('PASS judgment vs record date, investigation vs conviction, question sources, amounts, missing or changed documents')

const packet=prepareCase(first)
const payload={item:first,observations:[]}
const draft={payload,event_key:first.event,digest:digest(payload),state:'pending',source_changed:false,check_related_pages:[]}
const health=watchFeeds([]).map(({name})=>({feed:name,state:'ok'}))
const mockSnapshot=items=>({trusted:new Map(items.map(item=>[item.event,digest(item)])),
  evidence:new Map(items.map(item=>[item.event,{inputs:[digest(item.sources)],methods:['html'],reasons:[]}])),errors:[]})
const answers=packets=>packets.map(p=>({checks:p.ids.map(id=>[id,'ok']),hash:p.hash,model}))
const semantic=new Map([[draft.digest+'/'+packet.hash,{input_hash:packet.hash,...answers([packet])[0]}]])
const baseline={...mockSnapshot([first]),semantic,health,alerts:new Map()}
assert.equal(assess(draft,baseline).result,'passed')
const needsModel=assess(draft,{...baseline,semantic:new Map()})
assert.equal(needsModel.result,'incomplete')
assert.deepEqual([...assistanceBatch([needsModel])],[draft.digest])
for (const omit of [{state:'published'},{kind:'gas'},{result:'hold'},{reasons:['semantic_pending','source_unavailable']},
  {releaseBlocks:['reuse_unconfirmed']},{reasons:['source_changed']}]) {
  assert.equal(assistanceBatch([{...needsModel,...omit}]).size,0)
}
assert.equal(assess(draft,{...baseline,evidence:new Map()}).result,'incomplete')
assert.equal(assess({...draft,source_changed:true},baseline).result,'hold')
assert.equal(assess({...draft,digest:digest('stale')},baseline).result,'hold')
assert.equal(assess(draft,{...baseline,health:[]}).result,'incomplete')
for (const reason of ['same_order','same_imo','docket_conflict','name_in_title']) {
  const outcome=assess(draft,{...baseline,alerts:new Map([[draft.event_key,[{reason,fingerprint:'v1'}]]])})
  assert.equal(outcome.result,reason==='name_in_title'?'passed':'hold')
}
const adverse=structuredClone(semantic)
adverse.values().next().value.checks[1][1]='stage'
assert.deepEqual(assess(draft,{...baseline,semantic:adverse}).reasons,['model/q1/stage'])
assert.equal(matchesAnchors('Order 5088-A used 400 Bcf', ['5088-A','400']),true)
assert.equal(matchesAnchors('Order 5088-A used 4000 Bcf', ['5088-A','400']),false)
assert.equal(matchesAnchors('The quantity was 1800 barrels', ['quantity','800']),false)
assert.equal(matchesAnchors('Evenement: gasolie gelost', ['gasolie','gelost']),true)
assert.equal(matchesAnchors('The same word is repeated', ['word','word']),false)
const evidence=baseline.evidence.get(first.event)
const comparison={reviewer:'Test service',checked:new Date().toISOString().slice(0,10),entries:{
  [first.event]:{draft:digest(first),documents:digest(evidence.inputs),sources:Object.fromEntries(
    first.sources.map(s=>[s.id,['verified','evidence']])),note:'Test comparison tied to this text.',
    rechecked:['q1'],semanticInput:packet.hash}}}
const reading=matchReading(comparison,first,evidence.inputs,[])
assert.ok(reading)
assert.equal(matchReading(comparison,first,evidence.inputs,['document_changed']),undefined)
assert.equal(matchReading(comparison,first,['new_receipt'],[]),undefined)
assert.equal(matchReading(comparison,{...first,title:first.title+' changed'},evidence.inputs,[]),undefined)
assert.equal(matchReading({...comparison,checked:'2000-01-01'},first,evidence.inputs,[]),undefined)
const compared=structuredClone(baseline)
compared.evidence.get(first.event).reading=reading
assert.equal(assess(draft,{...compared,semantic:new Map()}).result,'passed')
assert.equal(assess(draft,{...compared,semantic:adverse}).result,'hold')
const detail=structuredClone(adverse)
detail.values().next().value.checks[1][1]='evidence'
assert.deepEqual(assess(draft,{...compared,semantic:detail}).hints,['corroborated/q1'])
compared.evidence.get(first.event).reading.semanticInput=digest('different')
assert.equal(assess(draft,{...compared,semantic:detail}).result,'hold')
const watched={url:first.sources[0].url,fingerprint:digest('v1')}
compared.evidence.get(first.event).watch=[watched]
const staged=observations=>{
  const next={...payload,observations}
  return assess({...draft,payload:next,digest:digest(next)},compared)
}
assert.equal(staged([watched]).result,'passed')
assert.deepEqual(staged([]).reasons,['index_missing'])
assert.deepEqual(staged([{...watched,fingerprint:digest('v2')}]).reasons,['index_changed'])
assert.deepEqual(staged([watched,{url:'new',fingerprint:'unseen'}]).reasons,['index_changed'])
console.log('PASS numeric anchors, source reading scope, non-waivable contradictions and index changes after restaging')
const indexed=mockSnapshot([first])
indexed.evidence.get(first.event).methods=['indexed_reference']
assert.deepEqual(assess(draft,{...baseline,...indexed}).releaseBlocks,['indexed_reference'])
console.log('PASS source, version, feed and model gates, name-only leads, conflicts and distribution boundaries')

if (process.argv[2]==='--postgres') {
  const dest=new URL(process.env.DATABASE_URL)
  assert.ok(dest.hostname==='127.0.0.1' && /^\/eti_\w*(test|audit)\w*$/.test(dest.pathname) && !dest.search)
  const db=new pg.Client({connectionString:dest.href})
  const other=new pg.Client({connectionString:dest.href})
  await db.connect()
  await other.connect()
  try {
    for (const table of ['case_register_versions','case_search_runs','case_events','case_revisions','seo_content','case_leads',
      'case_semantic_checks','case_auto_reviews']) await db.query('CREATE TEMP TABLE '+table+' (LIKE public.'+table+' INCLUDING ALL)')
    const items=[first,second]
    const snapshot=mockSnapshot(items)
    const verify=()=>autoReview(db,snapshot,{record:true})
    const check=()=>autoReview(db,snapshot)
    const count=async name=>Number((await db.query('SELECT count(*) FROM pg_temp.'+name)).rows[0].count)
    for (const {feed} of health) await db.query('INSERT INTO case_search_runs(feed,ok,seen) VALUES ($1,true,12)',[feed])
    await transact(db,()=>stage(db,items))
    assert.equal((await verify()).summary.results.incomplete,2)
    await other.query('SELECT pg_advisory_lock(402674)')
    try { await assert.rejects(auditDrafts(db,{audit:answers}),/Another case review is running/) }
    finally { await other.query('SELECT pg_advisory_unlock(402674)') }
    const unused=await auditDrafts(db,{audit:()=>assert.fail('Unexpected usage')},undefined,new Set())
    assert.equal(unused.remaining,0)
    const invalid=await auditDrafts(db,{audit:async()=>[]})
    assert.equal(invalid.stopped,'incomplete_response')
    assert.equal(await count('case_semantic_checks'),0)
    const unavailable=await auditDrafts(db,{audit:async()=>{throw Error('quota_reserve')}})
    assert.equal(unavailable.stopped,'quota_reserve')
    assert.equal(await count('case_semantic_checks'),0)
    const widths=[]
    const restored=await auditDrafts(db,{audit:async packets=>{
      widths.push(packets.length)
      if (packets.length>1) throw Error('incomplete_response')
      return answers(packets)
    }})
    assert.deepEqual(widths,[2,1,1])
    assert.equal(restored.saved,2)
    assert.equal((await auditDrafts(db,{audit:()=>assert.fail('Unexpected second model call')})).reused,2)
    assert.equal((await check()).releaseHash,null)
    const report=await verify()
    assert.equal(report.summary.eligible,2)
    assert.equal(assistanceBatch(report.rows).size,0)
    const hash=report.releaseHash
    assert.equal((await verify()).releaseHash,hash)
    assert.equal(await count('case_auto_reviews'),4)
    assert.equal(await count('seo_content'),0)
    await assert.rejects(publishReviewed(db,snapshot,digest('different')),/No matching/)
    for (const id of [402673,402674]) {
      await other.query('SELECT pg_advisory_lock($1)',[id])
      try { await assert.rejects(publishReviewed(db,snapshot,hash),/still running/) }
      finally { await other.query('SELECT pg_advisory_unlock($1)',[id]) }
    }
    const broken=structuredClone(snapshot)
    broken.evidence.get(first.event).reasons.push('document_changed')
    await assert.rejects(publishReviewed(db,broken,hash),/No matching/)
    await assert.rejects(publishReviewed(db,{...snapshot,errors:['cache_unavailable']},hash),/No matching/)
    await db.query("UPDATE case_auto_reviews SET checked_at=now()+interval '2 days'")
    await assert.rejects(publishReviewed(db,snapshot,hash),/No matching/)
    await db.query("UPDATE case_auto_reviews SET checked_at=now()-interval '2 days'")
    await assert.rejects(publishReviewed(db,snapshot,hash),/No matching/)
    await verify()
    await db.query("INSERT INTO case_search_runs(feed,ok,error_message) VALUES('uk-news',false,'fixture')")
    await assert.rejects(publishReviewed(db,snapshot,hash),/No matching/)
    await db.query("INSERT INTO case_search_runs(feed,ok,seen) VALUES('uk-news',true,12)")
    await db.query(`CREATE FUNCTION pg_temp.simulate_write_fault() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.slug='${second.path}' THEN RAISE EXCEPTION 'fixture fault'; END IF; RETURN NEW; END; $$`)
    await db.query('CREATE TRIGGER fixture BEFORE INSERT ON pg_temp.seo_content FOR EACH ROW EXECUTE FUNCTION pg_temp.simulate_write_fault()')
    await assert.rejects(publishReviewed(db,snapshot,hash),/fixture fault/)
    assert.equal(await count('seo_content'),0)
    assert.equal((await check()).summary.eligible,2)
    await db.query('DROP TRIGGER fixture ON pg_temp.seo_content')
    assert.equal((await publishReviewed(db,snapshot,hash)).published,2)
    assert.equal(await count('seo_content'),2)
    await assert.rejects(publishReviewed(db,snapshot,hash),/No matching/)
    const row=report.rows.find(r=>r.event===first.event)
    await transact(db,()=>decide(db,'withdraw',row.event,row.revision,'test','fixture'))
    await transact(db,()=>stage(db,[first]))
    assert.equal((await verify()).summary.total,1)
    const lead={url:first.sources[0].url,title:'Test record',date:first.sources[0].date,fingerprint:digest('v2')}
    await transact(db,async()=>{await observe(db,[lead]);await stage(db,[first])})
    const drift=await auditDrafts(db,{audit:async packets=>{
      await transact(db,()=>observe(db,[{...lead,fingerprint:digest('v3')}]))
      return answers(packets)
    }})
    assert.equal(drift.saved,0)
    assert.equal((await check()).summary.reasons.source_changed,1)
    assert.equal(await count('case_semantic_checks'),2)
    console.log('PASS PostgreSQL lock, failed batch isolation, bounded split, receipt reuse, stale proofs, atomic release, withdrawal and source race')
  } finally { await other.end(); await db.end() }
}
