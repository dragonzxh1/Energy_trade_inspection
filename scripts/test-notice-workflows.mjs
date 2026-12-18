// Use only after test:trade-screening seeds an isolated, migrated acceptance database.
// All synthetic records and credentials are local. No emails or customer documents are needed.
import assert from 'node:assert/strict'
import { randomUUID,createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { load } from 'cheerio'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import ExcelJS from 'exceljs'
import { PDFParse } from 'pdf-parse'

const url = new URL(process.env.DATABASE_URL)
const base = new URL(process.env.ETI_TEST_BASE_URL)
const mock = new URL(process.env.ETI_TEST_EXTRACTOR_URL)
assert.ok([url,base,mock].every(u=>u.hostname==='127.0.0.1' && !u.search))
assert.equal(mock.href,new URL(process.env.QWEN_BASE_URL).href)
assert.ok(/^\/eti_acceptance\w*$/.test(url.pathname) && base.protocol==='http:' && mock.protocol==='http:')
const db = new pg.Client({ connectionString:url.href })
const sql = async (query,values) => (await db.query(query,values)).rows
const uid = 'eti-notice-fixture'
const sessions = {enterprise:randomUUID(), free:randomUUID(), starter:randomUUID()}
const seller = 'Veriprobe Counterparty'
const operator = 'Meridianquay'
const vessel = 'Fixture Eclipse'
const imo = '9714379'
const host = 'published-eti.invalid'
const directory = 'https://storagespoofing.nl/en/whitelist/'
const storage = 'https://storagespoofing.nl/en/blacklist/'
const hash = id => createHash('sha256').update(id).digest('hex')
const path = '/blacklist/storage/'
const noticeId = index=>'storagespoofing:blacklist:'+hash(uid+index).slice(0,24)
const directoryId = index=>'storagespoofing:whitelist:'+hash(uid+index).slice(0,24)
const fuelId='fuelscamalert:blacklist:'+hash(uid).slice(0,24)
const publicRecord = async (i,name,domain,isDirectory=false)=>sql(
  `INSERT INTO fraud_alerts (id,source,source_name,source_url,company_name,normalized_name,list_type,suspicious_domain,official_url,description)
   VALUES ($1,'storagespoofing','Storage Spoofing',$2,$3,lower($3),$4,$5,$6,'Private note 84CC')`,
  [isDirectory?directoryId(i):noticeId(i),isDirectory?directory:storage,name,
    isDirectory?'whitelist':'blacklist',isDirectory?null:domain,isDirectory?'https://'+domain:null])
const read = async (route,body,plan='enterprise',status=200,retry=true)=>{
  const form = body instanceof FormData
  const res = await fetch(new URL(route,base),{redirect:'manual',
    headers:{ ...(sessions[plan] && {cookie:'authjs.session-token='+sessions[plan]}),
      ...(body && !form && {'Content-Type':'application/json'}) },
    ...(body && {method:'POST',body:form?body:JSON.stringify(body)}), signal:AbortSignal.timeout(90000)})
  if (retry && res.status===429) {
    const delay = Number(res.headers.get('retry-after'))
    assert.ok(delay>0 && delay<=60)
    await new Promise(resolve=>setTimeout(resolve, delay*1000+500))
    return read(route,body,plan,status,false)
  }
  assert.equal(res.status,status,route+' ('+plan+') returned '+res.status)
  return res
}
const json = async (...args)=>(await read(...args)).json()
const html = async (...args)=>(await read(...args)).text()
const check = async value=>json('/api/industry-check',{value},'enterprise')
const mapped = async ()=> (await json('/api/watchlist/trades')).items.find(t=>t.seller_name===seller)
const refresh = async ()=> { await json('/api/watchlist/trades/refresh',{}); return mapped() }
const pdf = async (route,match,ref) => {
  const response = await read(route)
  assert.match(response.headers.get('content-type'),/application\/pdf/)
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.ok(bytes.subarray(0,5).equals(Buffer.from('%PDF-')))
  if (ref) assert.ok(bytes.includes(Buffer.from('https://etiverify.com'+ref)),'missing internal PDF annotation')
  const parser = new PDFParse({data:new Uint8Array(bytes)})
  try {
    const { text } = await parser.getText()
    for (const regex of match) assert.match(text,regex)
    assert.doesNotMatch(text,/Private note 84CC|private-mailbox@/)
  } finally { await parser.destroy() }
}
const noQuery = {kind:'storage',filter:'all',page:1,value:''}

async function seed() {
  assert.equal((await sql("SELECT id FROM users WHERE id='eti-acceptance'")).length,1,'Run the trade acceptance suite first')
  assert.equal((await sql("SELECT count(*)::int n FROM fraud_alerts WHERE id NOT LIKE 'coverage-%'"))[0].n,0,'Use a fresh acceptance database')
  assert.equal((await check('never-seen.invalid')).status,'incomplete')
  assert.equal((await check('xylotank.invalid')).records.length,0)
  assert.notEqual((await check('xylotank.invalid')).status,'domain_match')
  assert.equal((await json('/api/blacklist',noQuery,'enterprise')).total,0)
  await read(path+'xylotank.invalid',null,'enterprise',404)
  await read(path+'notice/'+hash('coverage-a'),null,'enterprise',404)
  console.log('A05 · empty public catalog and internal-only domain cannot create public claims')
  const passwordHash = process.env.ETI_LOCAL_FIXTURE_PASSWORD ? await bcrypt.hash(process.env.ETI_LOCAL_FIXTURE_PASSWORD,12) : null
  for(const [plan,token] of Object.entries(sessions)) {
    await sql('INSERT INTO users(id,email,plan,password_hash,"emailVerified") VALUES($1,$2,$3,$4,now())',[uid+plan,plan+'@eti-fixture.invalid',plan,passwordHash])
    await sql('INSERT INTO sessions ("sessionToken","userId",expires) VALUES ($1,$2,now()+interval \'2 hours\')',[token,uid+plan])
  }
  await publicRecord(1,operator,host)
  await publicRecord(2,operator,'second-eti.invalid')
  await publicRecord(3,'Quasar Director','officer-eti.invalid')
  await publicRecord(4,'Harbourtrio','terminal-eti.invalid')
  await publicRecord(5,'Oceansquare','owner-eti.invalid')
  await publicRecord(6,'Directory Entity','official-eti.invalid',true)
  await publicRecord(7,operator,'second-eti.invalid',true)
  await sql(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name)
    VALUES($1,'fuelscamalert','Fuel Scam Alert','https://www.fuelscamalert.com/scam-tank-farms-terminals/fiction-b.v.','Voltexquay','voltexquay')`,[fuelId])
  for(const [slug,type,name,meta] of [
    ['notice-seller','company',seller,{directors:[],beneficial_owners:[],website:'https://'+host+'/profile'}],
    ['notice-similar','company','Published ETI',{}],
    ['notice-owner','company','Oceansquare',{directors:[{name:'Quasar Director',role:'Director'}],beneficial_owners:[{name:'Meridianquay'}],vessels:[{name:vessel,imo}]}],
    ['notice-vessel','vessel',vessel,{currentOperator:operator}],
    ['notice-terminal','terminal','Harbourtrio',{ownerCompanySlug:'notice-owner'}],
  ]) {
    await sql(`INSERT INTO entities (id,entity_type,name,normalized_name,slug,imo,country,jurisdiction_flag,
      sanction_status,authenticity_score,risk_level,score_breakdown_json,metadata_json,last_verified)
      VALUES ($1,$2,$3,lower($3),$1,$4,'sg','sg','not_listed',80,'medium','{}',$5,NOW())`,[slug,type,name,type==='vessel'?imo:null,meta])
  }
  await sql(`INSERT INTO domain_whois_cache(domain,queried_at,privacy_protected,error)
    SELECT domain,now(),false,'Simulated registration timeout' FROM unnest($1::text[]) domain ON CONFLICT DO NOTHING`,
    [[host,'second-eti.invalid','new-eti.invalid', ...Array.from({length:6},(_,i)=>'sample'+i+'.invalid')]])
  await sql(`INSERT INTO ais_cache(imo,data_json,provider,fetched_at,expires_at)
    VALUES ($1,$2,'aisstream',now(),now()+interval '2 hours')`,[imo,{
      imo,provider:'aisstream',fetchedAt:new Date().toISOString(),mmsi:null,portCalls:[],darkPeriods:[],
      position:{lat:1.2,lon:103.8,speed:8,course:12,status:'underway_engine',destination:'',eta:null,draught:5,maxDraught:10,lastUpdate:new Date(Date.now()-7200000).toISOString()}
    }])
}


async function coverage() {
  const found=await check(host)
  assert.equal(found.status,'domain_match')
  assert.equal(found.incomplete,false)
  assert.doesNotMatch(JSON.stringify(found),/Private note|:blacklist:|official_url|suspicious_domain/)
  const stale = await sql(`UPDATE fraud_alerts SET synced_at=now()-interval '40 hours' WHERE source='fuelscamalert' RETURNING id`)
  try {
    const partial = await check(host)
    assert.equal(partial.status,'domain_match')
    assert.equal(partial.incomplete,true)
    assert.equal(partial.feeds.find(f=>f.kind==='fuel').state,'stale')
    assert.equal((await check('absent.invalid')).status,'incomplete')
  } finally { await sql('UPDATE fraud_alerts SET synced_at=now() WHERE id=ANY($1)',[stale.map(r=>r.id)]) }
  const [err]=await sql("INSERT INTO fraud_sync_log(source,status) VALUES ('storagespoofing','error') RETURNING id")
  try {
    const failed = await check(host)
    assert.equal(failed.status,'domain_match')
    assert.ok(failed.incomplete)
    assert.equal(failed.feeds.filter(f=>f.state==='failed').length,2)
    assert.match(await html(path+host),/Update failed, last records retained/)
  } finally { await sql('DELETE FROM fraud_sync_log WHERE id=$1',[err.id]) }
  await sql('ALTER TABLE fraud_sync_log RENAME TO eti_fixture_coverage_unavailable')
  try {
    const partial=await check(host)
    assert.equal(partial.status,'domain_match')
    assert.ok(partial.incomplete)
    for (const target of [path+host,'/blacklist/storage']) {
      const text=load(await html(target))('main').text()
      assert.match(text,/List updates unavailable/)
      assert.match(text,/Meridianquay/)
    }
  } finally { await sql('ALTER TABLE eti_fixture_coverage_unavailable RENAME TO fraud_sync_log') }
  const clean = load(await html('/search?q='+encodeURIComponent('https://www.'+host+':8443/terms?q=secret-case-32'),null,'enterprise'))
  assert.ok(clean('main a[href="'+path+host+'"]').length)
  assert.ok(clean('[data-company-names] a[href="/company/notice-similar"]').length)
  assert.match(clean('[data-company-names]').text(),/does not establish website ownership/)
  assert.equal(clean('[data-result] a[href="/company/notice-similar"]').length,0)
  assert.ok(!clean('a').toArray().some(el=>String(clean(el).attr('href')).includes('secret-case-32')))
  const bad = load(await html('/search?q='+encodeURIComponent('https://user:secret-case-32@'+host+'/test'),null,'enterprise'))
  assert.match(bad('main').text(),/Enter a valid domain/)
  assert.ok(!bad('a').toArray().some(el=>String(bad(el).attr('href')).includes('secret-case-32')))
  const response=await read('/api/search?q='+encodeURIComponent('https://user:secret-case-32@'+host+'/test'),null,'enterprise')
  assert.match(response.headers.get('cache-control'),/no-store/)
  const blocked=await response.json()
  assert.deepEqual(blocked.results,[])
  assert.equal(blocked.query,'')
  await publicRecord(8,'Withdrawn Fiction',null)
  const archived=path+'notice/'+hash(noticeId(8))
  assert.match(await html(archived),/Withdrawn Fiction/)
  await sql(`WITH old AS (DELETE FROM fraud_alerts WHERE id=$1 RETURNING *)
    INSERT INTO fraud_alert_withdrawals(source,previous_record) SELECT source,to_jsonb(old) FROM old`,[noticeId(8)])
  await publicRecord(9,'Renamed Fiction',null)
  const tombstone=await html(archived)
  assert.match(tombstone,/No longer in the active list/)
  assert.doesNotMatch(tombstone,/Withdrawn Fiction|Private note 84CC/)
  assert.match(tombstone,/noindex/)
  assert.equal((await json('/api/blacklist',{...noQuery,value:'Withdrawn Fiction'})).total,0)
  assert.equal((await json('/api/blacklist',{...noQuery,value:'Renamed Fiction'})).total,1)
  assert.ok(!(await html('/sitemaps/pages.xml')).includes('invalid'))
  console.log('A05 · stale, update failure, retained positive evidence, corrected key, inactive notice without archived payload')
}

async function profiles() {
  const company='/company/notice-owner'
  const ship='/vessel/'+imo
  const terminal='/terminal/notice-terminal'
  await sql(`UPDATE users SET "emailVerified"=null,password_hash='verification-pending' WHERE id=$1`,[uid+'free'])
  assert.match(await html(company,null,'free'),/Verify your email to open this profile/)
  await sql(`UPDATE users SET "emailVerified"=now(), password_hash=null WHERE id=$1`,[uid+'free'])
  const $initial=load(await html(company))
  assert.match($initial('body').text(),/No regulatory warning lists have been imported/)
  for(const name of ['Oceansquare','Harbourtrio',vessel]) {
    for (const suffix of [' Holdings',' Asset']) {
      await sql(`INSERT INTO regulatory_warnings(id,source,source_name,jurisdiction,entity_name,normalized_name,list_url,warning_type)
        VALUES ($1,'fca','FCA (UK)','UK',$2,lower($2),'https://register.fca.org.uk/s/search?predefined=U','clone_firm')`,[uid+name+suffix,name+suffix])
    }
  }
  for(const [route,link] of [[company,'owner-eti.invalid'],[ship,host],[terminal,'terminal-eti.invalid']]) {
    await read(route,null,'guest',307)
    for (const plan of ['free']) {
      const locked = await html(route,null,plan)
      assert.ok(!locked.includes(path+link) && !locked.includes('officer-eti.invalid'),route+' exposed evidence while locked')
    }
    const page = await html(route)
    const $=load(page)
    // React streams some panels outside their placeholder until hydration.
    $('script,style').remove()
    assert.ok($('#panel-fraud-alerts').length)
    const content = $('body')
    assert.ok(content.find('a[href="'+path+link+'"]').length,route+' missing industry link')
    assert.ok($('details a[href^="https://register.fca.org.uk/"]').length===2, route+' regulator alternatives')
    assert.match($('body').text(),/No entity type filter applies/)
    assert.match($('body').text(),/clone_firm/)
    if(route===ship) {
      assert.ok(content.text().includes('Current operator') && content.text().includes(operator))
      assert.ok(content.find('a[href="'+path+'second-eti.invalid"]').length)
      assert.ok(content.find('a[href="'+path+'directory/second-eti.invalid"]').length)
      assert.ok($('a[href="#ais"]').length)
      assert.ok($('a[href*="vesselfinder.com"]').length)
    }
    if(route===terminal) {
      assert.match(content.text(),/Operator\s*·\s*Unknown/)
      assert.ok(content.find('a[href="'+path+'owner-eti.invalid"]').length)
      assert.ok(content.find('input#industry').length)
    }
    if(route===company) {
      assert.match(page,/officer-eti\.invalid/)
      assert.ok(page.includes('second-eti.invalid') && page.includes('Meridianquay'))
    }
  }
  await read('/api/intelligence/domain/'+host,null,'free',403)
  const [listing] = await sql("SELECT dataset,sanctions FROM sanctions_entries WHERE id='dino'")
  for(const [id,dataset] of [['candidate',listing.dataset],['excluded','US OCC Enforcement Actions']]) {
    await sql(`INSERT INTO sanctions_entries(id,schema,name,search_text,sanctions,dataset)
      VALUES ($1,'Company','Oceansquare','oceansquare',$2,$3)`,[uid+id,listing.sanctions,dataset])
  }
  const $search=load(await html('/search?q=Oceansquare',null,'enterprise'))
  assert.match($search('main details').text(),/Review candidate/)
  assert.ok($search('main details').text().includes(uid+'candidate'))
  assert.ok(!$search('main details').text().includes(uid+'excluded'))
  assert.ok($search('main a[href="/company/notice-owner"]').length)
  const guestSearch=await read('/search?q=Oceansquare',null,'guest',307)
  assert.ok(decodeURIComponent(guestSearch.headers.get('location')||'').includes('callbackUrl=/search?q=Oceansquare'))
  const $imo=load(await html('/search?q=9569671&type=vessel'))
  assert.match($imo('main details').text(),/Record\s*·\s*dino/)
  const $absent=load(await html('/search?q=NoSuchCounterpartyX'))
  assert.ok($absent('main a[href="/screen"]').length && !$absent('main a[href^="/screen?"]').length)
  assert.ok(load(await html('/search?q=Harbourtrio&type=terminal'))('main a[href*="/terminal/"]').length)
  const $vessel = load(await html('/search?q=IMO%20'+imo+'&type=vessel'))
  assert.ok($vessel('main a[href="/vessel/'+imo+'"]').length)
  console.log('B05/B06/B07/C01–C06 · guest, free and paid profiles, roles, two hosts, aliases, graph, regulator, search candidates and return paths')
}


async function trades() {
  const input = {seller,vessel,imo,date:'2026-12-14',commodity:'Diesel',loadingPort:'SGSIN'}
  for(const sellerDomain of ['bad@', 'acme..com','http://username:password@bad.invalid','https://localhost/test','example.org:99999',[]]) {
    await read('/api/trade',{...input,sellerDomain},'enterprise',400)
  }
  await read('/api/trade',input,'free',403)
  const profile = await json('/api/trade',{seller,vessel:''})
  assert.equal(profile.profileHost,host)
  assert.equal(profile.input.sellerDomain,undefined)
  assert.equal(profile.industry.status,'clear')
  const [{data_json: ais}] = await sql('SELECT data_json FROM ais_cache WHERE imo=$1',[imo])
  try {
    for (const bad of [{signalTimeKnown:false},{lastUpdate:'invalid'},{lastUpdate:'2099-01-01T00:00:00Z'}]) {
      const changed = {...ais,position:{...ais.position,...bad}}
      await sql('UPDATE ais_cache SET data_json=$2 WHERE imo=$1',[imo,changed])
      const missing = await json('/api/trade',{...input,sellerDomain:'https://'+host+':443/ref?token=drop-me'})
      assert.equal(missing.input.sellerDomain,host)
      assert.equal(missing.vessel.hasRecentAis,false)
      assert.equal(missing.vessel.lastAisUpdate,null)
      assert.ok(missing.flags.some(f=>f.code==='NO_RECENT_ACTIVITY' && f.reason.includes('time is unknown')))
      assert.doesNotMatch(JSON.stringify(missing),/drop-me|Private note 84CC/)
    }
  } finally { await sql('UPDATE ais_cache SET data_json=$2 WHERE imo=$1',[imo,ais]) }
  const report=await json('/api/trade',{...input,sellerDomain:'private-mailbox@WWW.PUBLISHED-ETI[.]INVALID'})
  assert.equal(report.profileHost,undefined)
  assert.equal(report.vessel.hasRecentAis,true)
  assert.ok(!report.flags.some(f=>f.code==='NO_RECENT_ACTIVITY'))
  assert.doesNotMatch(JSON.stringify(report),/Private note 84CC/)
  assert.equal(report.input.sellerDomain,host)
  assert.equal(report.input.imo,imo)
  assert.equal(report.input.date,input.date)
  assert.ok(!JSON.stringify(report).includes('private-mailbox'))
  assert.equal(report.industry.status,'domain_match')
  assert.ok(report.flags.some(r=>r.code==='KNOWN_FRAUD_ALERT'))
  assert.equal(report.verdict,'block')
  assert.ok((await json('/api/reports?type=trade&limit=5')).rows.some(row=>row.id===report.id))
  const original=await json('/api/trade/'+report.id)
  assert.deepEqual(original.input,report.input)
  assert.deepEqual((await json('/api/trade',original.input)).industry,report.industry)
  await read('/api/trade/'+report.id,null,'starter',404)
  await read('/api/trade/'+report.id,null,'guest',401)
  await pdf('/api/trade/'+report.id+'/report',[/Exact reported domain/,/Storage warnings/,/Current ETI record/,/submitted/,/UTC/],path+host)
  await sql("UPDATE trade_sessions SET result_json=(result_json-'industry'-'profileHost') #- '{input,imo}' #- '{input,sellerDomain}' WHERE id=$1",[profile.id])
  await pdf('/api/trade/'+profile.id+'/report',[/Not provided/])
  console.log('A03/A04/B08 · invalid hosts, technical-only profile, email stripping, saved inputs, same report recheck, cross-account denial and new/legacy PDF')
}

async function documents() {
  let mode = 'none'
  const server=createServer(async(req,res)=>{
    let body=''
    for await (const chunk of req) body+=chunk
    const trade=JSON.parse(body).messages.at(-1).content.startsWith('Extract trade parameters')
    if (!trade && mode==='failed') {
      res.writeHead(400,{'content-type':'application/json'})
      return res.end('{"error":{"message":"Simulated local extraction failure"}}')
    }
    const output = trade ? {seller:mode==='unmatched'?'Different Party':operator,vessel,imo} :
      {entities:['multiple','unmatched'].includes(mode)?[{type:'company',name:operator},{type:'vessel',name:vessel,imo}]:[]}
    res.writeHead(200,{'content-type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:JSON.stringify(output)}}]}))
  })
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(Number(mock.port),'127.0.0.1',resolve)})
  const screen=async text=>{
    const workbook = new ExcelJS.Workbook()
    workbook.addWorksheet('Trade').addRow([text])
    const type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    const data=new FormData()
    data.append('file',new Blob([await workbook.xlsx.writeBuffer()],{type}),'fixture.xlsx')
    return json('/api/screen',data)
  }
  try {
    const single = await screen('private-mailbox@'+host)
    assert.equal(single.entities.length,0)
    assert.equal(single.domains.extraction,'none')
    assert.equal(single.domains.checks[0].industry.status,'domain_match')
    assert.equal(single.domains.checks[0].technical,'unavailable')
    assert.equal(single.overallRisk,'high')
    assert.doesNotMatch(JSON.stringify(single),/private-mailbox/)
    await pdf('/api/screen/report?sessionId='+single.id,[/unassigned to any party/i,/Exact reported domain/,/Checked 1 of 1/,/unavailable/,/Current ETI record/],path+host)
    await read('/api/screen/report?sessionId='+single.id,null,'starter',404)
    await read('/api/screen/report?sessionId='+single.id,null,'free',403)
    mode='failed'
    const failed=await screen('broker@'+host)
    assert.equal(failed.domains.extraction,'failed')
    assert.equal(single.tradeAssessment,null)
    assert.equal(failed.tradeAssessment,null)
    mode='unmatched'
    const unmatched=await screen([operator,vessel,'aa@'+host,'bb@second-eti.invalid'].join(','))
    assert.equal(unmatched.domains.total,2)
    assert.equal(unmatched.tradeAssessment,null)
    assert.equal(failed.domains.checks[0].industry.status,'domain_match')
    mode='multiple'
    const extra = Array.from({length:20},(_,i)=>'agent@sample'+i+'.invalid')
    const mixed = await screen([operator,vessel,'private-mailbox@'+host,'user@'+host,'sender@second-eti.invalid','bad@invalid',...extra].join(', '))
    assert.equal(mixed.domains.total,22)
    assert.equal(mixed.domains.skipped,2)
    assert.equal(mixed.domains.invalid,1)
    assert.equal(mixed.domains.checks.filter(c=>c.technical==='not checked').length,15)
    assert.ok(mixed.domains.checks[1].industry.conflict)
    const company=mixed.entities.find(e=>e.extracted.type==='company')
    assert.ok(company.industry.records.every(r=>r.basis==='name'))
    assert.equal(company.industry.status,'review')
    assert.ok(mixed.tradeAssessment)
    assert.doesNotMatch(JSON.stringify(mixed),/Private note 84CC|private-mailbox/)
    assert.ok(!mixed.tradeAssessment.flags.some(r=>r.code==='KNOWN_FRAUD_ALERT'))
    await pdf('/api/screen/report?sessionId='+mixed.id,[/Checked 20 of 22/,/Skipped 2/,/Company name/,/Name lead/,/Conflicting records/],path+host)
    await sql("UPDATE screening_sessions SET result_json=result_json - 'domains' #- '{entities,0,industry}' WHERE id=$1",[mixed.id])
    await pdf('/api/screen/report?sessionId='+mixed.id,[/fixture\.xlsx/i])
    console.log('A02/B09 · real XLSX uploads, email only, extraction failure, multiple roles, 22 hosts, separate caps, cached timeout, PDF snapshots and account isolation')
  } finally { await new Promise(resolve=>server.close(resolve)) }
}


async function monitoring() {
  const monitored = 'new-eti.invalid'
  const trade=await json('/api/trade',{seller,vessel,sellerDomain:'https://WWW.NEW-ETI.invalid/doc?source=private'})
  assert.equal(trade.input.sellerDomain,monitored)
  assert.equal(trade.industry.status,'clear')
  assert.ok(!JSON.stringify(trade).includes('source=private'))
  const save = {sellerName:seller,vesselName:vessel,tradeSessionId:trade.id}
  await read('/api/watchlist/trades',{...save,sellerName:'Different owner'},'enterprise',400)
  await read('/api/watchlist/trades',save,'starter',404)
  await read('/api/watchlist/trades',{...save,tradeSessionId:randomUUID()},'enterprise',404)
  const saves = await Promise.all([1,2].map(()=>json('/api/watchlist/trades',save)))
  assert.deepEqual(saves.map(s=>s.existing).sort(),[false,true])
  const current = await mapped()
  assert.equal(current.last_complete_screening?.industry?.status,'clear')
  const alerts = async ()=>sql(`SELECT detail,alert_type FROM watched_trade_alerts WHERE watched_trade_id=$1 ORDER BY created_at,id`,[current.id])
  const countChanges=async()=> (await alerts()).filter(a=>a.alert_type==='industry_notice').length
  await publicRecord(20,'Wharf Alpha',monitored)
  const newHit=await refresh()
  assert.equal(newHit.last_complete_screening.industry.status,'domain_match')
  assert.equal(newHit.last_screening_attempt.verdict,'block')
  assert.match(newHit.last_screening_attempt.industryChange.detail,/Exact reported/)
  const before=await alerts()
  assert.equal((await json('/api/watchlist/trades',save)).existing,true)
  const another=await json('/api/trade',{seller,vessel,sellerDomain:host})
  assert.equal((await json('/api/watchlist/trades',{...save,tradeSessionId:another.id})).existing,true)
  const unchanged=await mapped()
  assert.equal(unchanged.id,current.id)
  assert.equal(unchanged.last_screening_attempt.sellerDomain,monitored)
  assert.deepEqual(await alerts(),before)
  await sql('UPDATE fraud_alerts SET synced_at=now() WHERE id=$1',[noticeId(20)])
  await refresh()
  assert.deepEqual(await alerts(),before)
  await publicRecord(21,'Quay Beta',monitored,true)
  const conflict=await refresh()
  assert.equal(conflict.last_screening_attempt.industry.conflict,true)
  assert.equal(conflict.last_screening_attempt.industry.records.length,2)
  assert.match(conflict.last_screening_attempt.industryChange.detail,/Conflicting/)
  assert.equal(await countChanges(),2)
  await sql('ALTER TABLE fraud_alerts RENAME TO eti_fixture_unavailable')
  try {
    const failed = await refresh()
    assert.deepEqual(failed.last_complete_screening,conflict.last_complete_screening)
    assert.match(failed.last_screening_attempt.industryChange.detail,/incomplete/)
    assert.equal(failed.last_screening_attempt.industryChange.previous.length,0)
    assert.equal(await countChanges(),3)
    await refresh()
    assert.equal(await countChanges(),3)
    const page = await html('/watchlist')
    assert.match(page,/Last complete assessment/)
    assert.ok(page.includes(path+monitored))
    assert.match(await html(path+host),/temporarily unavailable/)
    assert.match(await html('/blacklist/storage'),/temporarily unavailable/)
    assert.equal((await check(host)).status,'incomplete')
    await read('/api/blacklist',noQuery,'enterprise',503)
  } finally { await sql('ALTER TABLE eti_fixture_unavailable RENAME TO fraud_alerts') }
  await sql(`WITH old AS (DELETE FROM fraud_alerts WHERE id=$1 RETURNING *)
    INSERT INTO fraud_alert_withdrawals(source,previous_record) SELECT source,to_jsonb(old) FROM old`,[noticeId(20)])
  const cleared = await refresh()
  assert.equal(cleared.last_screening_attempt.industry.status,'clear')
  assert.equal(cleared.last_screening_attempt.industryChange.previous.length,1)
  assert.match(cleared.last_screening_attempt.industryChange.detail,/no longer match/)
  assert.equal(await countChanges(),4)
  const latestComplete = await refresh()
  assert.equal(await countChanges(),4)
  assert.match(await html(path+monitored),/No longer in the active list/)
  assert.match(await html('/watchlist'),/Previously matched records/)
  assert.deepEqual((await json('/api/trade/'+trade.id)).industry,trade.industry)
  // Coverage failure with a positive observation is not a second new
  // record when the feed recovers. A truncated page cannot prove a removal.
  await publicRecord(22,'New Wharf',monitored)
  const [outage]=await sql("INSERT INTO fraud_sync_log(source,status) VALUES ('fuelscamalert','error') RETURNING id")
  try {
    const during = await refresh()
    assert.match(during.last_screening_attempt.industryChange.detail,/new matching/)
    assert.deepEqual(during.last_complete_screening,latestComplete.last_complete_screening)
  } finally { await sql('DELETE FROM fraud_sync_log WHERE id=$1',[outage.id]) }
  const resumed = await refresh()
  assert.match(resumed.last_screening_attempt.industryChange.detail,/restored/)
  assert.doesNotMatch(resumed.last_screening_attempt.industryChange.detail,/new matching|Conflicting domain/)
  await publicRecord(23,seller,'baseline-name.invalid')
  const complete = await refresh()
  await sql(`INSERT INTO fraud_alerts (id,source,source_name,source_url,company_name,normalized_name,list_type,suspicious_domain)
    SELECT 'storagespoofing:blacklist:' || lpad(i::text,24,'0'),'storagespoofing','Storage Spoofing',$1,$2,lower($2),'blacklist','bulk-'||i||'.invalid'
    FROM generate_series(1,103) i`,[storage,seller])
  try {
    const many = await refresh()
    assert.ok(many.last_screening_attempt.industry.truncated)
    assert.deepEqual(many.last_complete_screening,complete.last_complete_screening)
    assert.doesNotMatch(many.last_screening_attempt.industryChange.detail,/no longer/)
    assert.equal(many.last_screening_attempt.industryChange.previous.length,0)
    const n = await countChanges()
    await refresh()
    assert.equal(await countChanges(),n)
  } finally { await sql("DELETE FROM fraud_alerts WHERE suspicious_domain LIKE 'bulk-%.invalid'") }
  const back = await refresh()
  assert.doesNotMatch(back.last_screening_attempt.industryChange.detail,/new matching|no longer/)
  const starter = load(await html('/watchlist',null,'starter'))
  assert.match(starter('body').text(),/Trade watchlist/)
  assert.ok(starter('a[href="/watchlist"]').length)
  assert.doesNotMatch(starter('body').text(),/Add entities|Veriprobe Counterparty/)
  await read('/api/watchlist/trades',null,'free',403)
  await read('/api/watchlist/refresh',{},'starter',403)
  console.log('B10 · concurrent and repeat saves, unchanged domain, conflict, failed refresh and recovery, last complete retained, withdrawal, truncation, historical snapshots, no duplicate alerts')
}

try {
  await db.connect()
  await seed()
  await coverage()
  await profiles()
  await documents()
  await trades()
  await monitoring()
  console.log('Notice workflow checks passed')
} finally { await db.end() }
