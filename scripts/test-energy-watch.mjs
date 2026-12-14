import { industryReview } from './lib/energy-inbox.mjs'
import { singaporePress,euPress,dutchPress } from './lib/energy-news.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { searchDaily, searchStatus, feedHealth, watchFeeds, settlementLeads, settlementIndexes, authorizationLeads } from './lib/energy-watch.mjs'
import { isIMO, ukShips, canadianShips, treasuryShips } from './lib/energy-registers.mjs'
import { UK_SHIPS, CANADA_SHIPS, US_TANKERS } from './lib/energy-endpoints.mjs'
import { digest } from './lib/energy-sources.mjs'
import { decide, stage, transact, queue } from './lib/energy-review.mjs'

for (const id of ['9678771','9569671','9251951']) assert.ok(isIMO(id))
for (const id of [null,0,'9678772','0000000','1e6',' 9678771']) assert.ok(!isIMO(id))
const ship = `<Designation><UniqueID>RUS1234</UniqueID><Name6>IMO 9678771 ("Demo")</Name6>
<IndividualEntityShip>Ship</IndividualEntityShip><IMONumber>IMO9678771</IMONumber>
<IMONumber>IMO9678771</IMONumber><DateDesignated>31/07/2024</DateDesignated>
<UKStatementofReasons>carrying oil from Russia to a third country</UKStatementofReasons><LastUpdated>01/08/2024</LastUpdated></Designation>`
const xml = '<Designations><DateGenerated>02/08/2024</DateGenerated>'+ship+'</Designations>'
const [record] = ukShips(xml)
assert.equal(record.row.name,'Demo')
assert.equal(record.url,UK_SHIPS)
assert.equal(record.row.cargo,'Petroleum')
assert.equal(ukShips(xml.replace('from Russia to a third country','elsewhere'))[0].row.cargo,null)
assert.equal(record.fingerprint, ukShips(xml.replace('02/08','03/08'))[0].fingerprint)
assert.notEqual(record.fingerprint, ukShips(xml.replace('Demo','Renamed'))[0].fingerprint)
assert.throws(()=>ukShips(xml.replace('IMO9678771','IMO9569671')))
assert.throws(()=>ukShips(xml.replace(ship,ship+ship)))
assert.throws(()=>ukShips(xml.replace('31/07','31/06')))
assert.throws(()=>ukShips(xml.slice(0,-3)))
const ca = '<p>Total number of ships listed as of June 12, 2026: 1</p><table><tr><th>Ship IMO number</th></tr><tr><td>Other</td><td>9678771</td><td>Tanker</td><td>2012</td></tr></table>'
assert.equal(canadianShips(ca)[0].url,CANADA_SHIPS)
assert.throws(()=>canadianShips(ca.replace(': 1',': 2')))
assert.throws(()=>canadianShips(ca.replace('9678771','9678772')))
const release = '<time datetime="2025-01-10"></time><p>A is the manager of the Panama-flagged crude oil tanker Demo (IMO 9678771).</p>'
assert.equal(treasuryShips(release)[0].row.flag,'Panama')
assert.equal(treasuryShips(release)[0].url,US_TANKERS)
const epa = '<a href="/enforcement/2026-caa-fuels-administrative-settlements">2026</a>'
assert.equal(settlementIndexes(epa).length,1)
assert.equal(settlementIndexes(epa.replace('/enforcement','//evil.invalid/enforcement')).length,0)
const agreement = '<meta property="article:modified_time" content="2025-06-01"><li><a href="/system/files/documents/2025-02/demo.pdf">Company (pdf)</a></li>'
assert.equal(settlementLeads(agreement,2025)[0].title,'Company (index update only)')
assert.equal(settlementLeads(agreement.replace('</li>',' March 1, 2025</li>'),2025)[0].date,'2025-03-01')
const table = '<table><tr><td><a href="/sites/default/files/2025-01/order.pdf">1234</a></td><td>24-12-NG</td><td>1/22/2025</td><td>Trader</td><td>Import natural gas</td></tr></table>'
assert.equal(authorizationLeads(table,2025)[0].date,'2025-01-22')
assert.equal(authorizationLeads(table.replace('/sites','//other.example/sites'),2025).length,0)
assert.equal(authorizationLeads(table.replace('1/22','1/42'),2025).length,0)
assert.equal(authorizationLeads(table,2024).length,0)
const posted='2025-02-03'
const records=[{id:'/press-room/one',title:'Oil tanker',date:'$D'+posted+'T00:00:00.000Z'},
  {id:'/press-room/two',title:'Other case',date:'$D'+posted+'T00:00:00.000Z'}]
const flight=entries=>'<script>self.__next_f.push('+JSON.stringify([1,'2:'+JSON.stringify(entries)])+')</script>'
assert.equal(singaporePress(flight(records)).examined,2)
assert.equal(singaporePress(flight(records)).rows.length,1)
assert.throws(()=>singaporePress('<script>junk()</script>'),/incomplete/)
const article='<article class="ecl-content-item"><a href="/media/news/test-2025-02-03_en">Disputed invoices</a><div class="ecl-content-block__description">Diesel</div></article>'
assert.equal(euPress(article).rows[0].date,posted)
const noFuel=euPress(article.replace('Diesel','Textiles'))
assert.equal(noFuel.examined,1)
assert.equal(noFuel.rows.length,0)
assert.throws(()=>euPress(article.replace('/media','//example.org/media')),/incomplete/)
const indexItem=(slug,stamp='2025-02-03T00:00:00.000Z')=>'<url><loc>https://www.om.nl/actueel/nieuws/2025/01/30/'+slug+'</loc><lastmod>'+stamp+'</lastmod></url>'
const nlIndex='<urlset>'+indexItem('verboden-verkoop-niet-bestaande-olie')+indexItem('beroepszaak')+'</urlset>'
const nl=dutchPress(nlIndex)
assert.equal(nl.examined,2)
assert.equal(nl.rows.length,1)
assert.equal(nl.rows[0].date,'2025-01-30')
assert.equal(nl.date,'2025-02-03')
assert.notEqual(nl.rows[0].fingerprint,dutchPress(nlIndex.replace('00:00','09:00')).rows[0].fingerprint)
assert.equal(dutchPress(nlIndex.replace('olie','textiel')).rows.length,0)
assert.throws(()=>dutchPress(nlIndex.replace('www.om.nl','www.om.nl.example.org')),/Invalid Dutch/)
assert.throws(()=>dutchPress(nlIndex.slice(0,-3)),/Incomplete Dutch/)
assert.throws(()=>dutchPress('<urlset></urlset>'),/Empty Dutch/)
const health=feedHealth([
  {feed:'recent',ok:true,last_success:'2026-01-02T00:00:00Z',latest_source_date:'2019-01-01'},
  {feed:'missed',ok:true,last_success:'2025-12-29T00:00:00Z'},
  {feed:'broken',ok:false,last_success:'2026-01-02T00:00:00Z'},
],['recent','missed','broken','new'],new Date('2026-01-03T00:00:00Z'))
assert.deepEqual(health.map(r=>r.state),['ok','overdue','failed','never'])
assert.equal(health[0].latest_source_date,'2019-01-01')
assert.deepEqual(watchFeeds([],undefined,new Date('2027-01-01')).filter(f=>f.name.startsWith('us-gas-')).map(f=>f.name),
  ['us-gas-2026','us-gas-2027'])
const cron = await readFile(new URL('../scripts/setup-crontab.sh',import.meta.url),'utf8')
assert.equal((cron.match(/^TASKS\["case-search"\]="45 3 \* \* \* \$RUNNER case-search # ETI_TASK:case-search"\r?$/gm)||[]).length,1)
assert.match(cron,/^TASK_KEYS=.* case-search /m)
const runner = await readFile(new URL('../scripts/cron-runner.sh',import.meta.url),'utf8')
const action = runner.match(/^  case-search\)([\s\S]*?);;/m)[1]
assert.match(action,/energy-cases\.mjs daily/)
assert.match(action,/energy-cases\.mjs digest/)
assert.match(action,/energy-auto-review\.mjs run "\$ETI_CASE_REVIEW_CACHE"/)
assert.match(action,/test "\$CASE_RC" -eq 0/)
assert.doesNotMatch(action,/publish|telegram|stage|send|agent|MINIMAX/)
console.log('PASS official hosts, date parsing, IMO identity, count guards, record fingerprints and daily entry')

if (process.argv[2] === '--postgres') {
  const dest=new URL(process.env.DATABASE_URL)
  assert.ok(dest.hostname==='127.0.0.1' && /^\/eti_\w*(test|audit)\w*$/.test(dest.pathname) && !dest.search)
  const db=new pg.Client({connectionString:dest.href})
  const second=new pg.Client({connectionString:dest.href})
  await db.connect()
  await second.connect()
  // Session-local tables shadow every write target. Exercise production-shaped SQL without replacing any real observations.
  try {
    for (const table of ['case_register_versions','case_search_runs','case_events','case_revisions','seo_content','case_leads','fraud_sync_log','fraud_alerts','fraud_alert_withdrawals']) {
      await db.query('CREATE TEMP TABLE '+table+' (LIKE public.'+table+' INCLUDING ALL)')
    }
    const baseline=await industryReview(db)
    assert.deepEqual(baseline.map(r=>r.health),['never','never'])
    await db.query(`INSERT INTO fraud_sync_log(source,status,synced_at) VALUES
      ('storagespoofing','success',now()-interval '3 days'),('storagespoofing','success',now()),
      ('fuelscamalert','success',now()-interval '2 days')`)
    await db.query(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name,list_type,suspicious_domain,first_observed_at)
      SELECT n::text, 'storagespoofing','Fixture','https://example.org/','Fixture','fixture',
        CASE WHEN n=3 THEN 'whitelist' ELSE 'blacklist' END,'example.org',
        CASE WHEN n=1 THEN now()-interval '4 days' ELSE now() END FROM generate_series(1,3) n`)
    await db.query(`INSERT INTO fraud_alert_withdrawals(source,previous_record)
      VALUES ('storagespoofing','{"list_type":"blacklist"}'),('storagespoofing','{"list_type":"whitelist"}')`)
    const [fuel,storage]=await industryReview(db)
    assert.equal(fuel.health,'overdue')
    assert.deepEqual([storage.health,storage.warnings,storage.domains,storage.first_seen_after_baseline_7d,storage.withdrawals_7d],['ok',2,1,1,1])
    await db.query("INSERT INTO fraud_sync_log(source,status) VALUES('storagespoofing','error')")
    const failure=(await industryReview(db))[1]
    assert.equal(failure.health,'failed')
    assert.ok(failure.last_success)
    console.log('PASS separate industry warning totals, baseline, new observations, removals and missed sync')
    const news={name:'news',read:async()=>noFuel}
    const zero=(await searchDaily(db,[news]))[0]
    assert.equal(zero.ok,true)
    assert.equal(zero.seen,1)
    assert.equal(zero.matched,0)
    assert.equal((await searchDaily(db,[{...news,read:async()=>({...noFuel,examined:0})}]))[0].ok,false)
    const feed={name:'test-register',register:record.url,read:async()=>[record]}
    const observe = async f=>(await searchDaily(db,[{...feed, ...f}]))[0]
    await second.query('SELECT pg_advisory_lock(402673)')
    await assert.rejects(observe(),/already running/)
    await second.query('SELECT pg_advisory_unlock(402673)')
    const seed=JSON.parse(await readFile(new URL('../data/energy-cases.json',import.meta.url),'utf8'))[0]
    const item={...seed,event:'trial-'+randomUUID(),sources:seed.sources.map((s,i)=>i?s:{...s,url:record.url,date:record.date,key:record.key,fingerprint:record.fingerprint})}
    const propose = async()=> (await transact(db,()=>stage(db,[item])))[0]
    const publish = async rev=>transact(db,()=>decide(db,'publish',item.event,rev.digest,'test','fixture only'))
    await assert.rejects(publish(await propose()),/Register entry missing/)
    assert.equal((await observe()).added,1)
    assert.equal((await observe()).added,0)
    const original=await propose()
    const good={...feed,name:'second',read:async()=>[record]}
    const result=await searchDaily(db,[{...feed,read:async()=>{throw Error('offline')}},good])
    assert.deepEqual(result.map(x=>x.ok),[false,true])
    const status=(await searchStatus(db)).find(r=>r.feed===feed.name)
    assert.equal(status.ok,false)
    assert.ok(status.last_success)
    assert.equal((await observe({read:async()=>[]})).ok,false)
    assert.equal((await observe({read:async()=>[{...record,date:'2020-01-01'}]})).ok,false)
    assert.equal((await propose()).digest,original.digest)
    const updated={...record,fingerprint:digest('change')}
    assert.equal((await observe({read:async()=>[updated]})).changed,1)
    await assert.rejects(publish(original),/Source changed/)
    const outdated=await propose()
    await assert.rejects(publish(outdated),/Register entry missing/)
    assert.ok((await queue(db)).revisions[0].source_changed)
    const list=['9678771','9569671','9251951'].map(key=>({...updated,key}))
    assert.equal((await observe({read:async()=>list})).added,2)
    assert.deepEqual((await queue(db)).registerCandidates.map(r=>r.key).sort(),list.slice(1).map(r=>r.key).sort())
    assert.equal((await observe({read:async()=>[updated]})).ok,false)
    assert.equal((await observe({read:async()=>list.slice(1)})).missing,1)
    assert.equal((await observe({read:async()=>list.slice(1)})).missing,0)
    assert.equal((await observe({read:async()=>list})).changed,1)
    assert.equal((await db.query('SELECT count(*) FROM seo_content')).rows[0].count,'0')
    console.log('PASS isolated PostgreSQL lock, partial failure, dated history, missing entries and stale publication protection')
  } finally {
    await second.end()
    await db.end()
  }
}
