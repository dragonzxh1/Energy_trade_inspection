import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { load } from 'cheerio'

const url = new URL(process.env.DATABASE_URL)
const base = new URL(process.env.ETI_TEST_BASE_URL)
assert.equal(url.hostname, '127.0.0.1')
assert.equal(url.pathname, '/eti_geo_audit')
assert.ok(!url.search && base.hostname === url.hostname && base.protocol === 'http:')
const db = new pg.Client({ connectionString: url.href })
const key = 'geo-' + randomUUID()
const fixtureHash = randomUUID().replaceAll('-','').slice(0,24)
const fixtureIds = [`storagespoofing:blacklist:${fixtureHash}`, `storagespoofing:whitelist:${fixtureHash}`,
  `fuelscamalert:blacklist:${fixtureHash}`, `storagespoofing:whitelist:${fixtureHash}:real.invalid`]
const site = 'https://etiverify.com'
const token = randomUUID()
const fixtureUser = 'eti-geo-fixture'
const auth = { cookie: 'authjs.session-token=' + token }
const get = async (path, status = 200) => {
  const response = await fetch(new URL(path,base), {redirect:'manual', headers: auth})
  assert.equal(response.status, status, path)
  return response.text()
}
const locs = async path => {
  const $ = load(await get(path), {xml:true})
  return $('loc').toArray().map(n => {
    const u = new URL($(n).text())
    assert.ok(u.origin === site && !u.search)
    return u.pathname
  })
}
const check = async value => {
  const response = await fetch(new URL('/api/industry-check', base), {
    method:'POST', headers:{'Content-Type':'application/json', ...auth}, body:JSON.stringify({value}),
  })
  assert.match(response.headers.get('cache-control'),/no-store/)
  const data = await response.json()
  assert.ok(!JSON.stringify(data).includes(value))
  return data.status
}

const guidance = new Map([
  // topic, authority, related guide, localized result that must be readable without JS
  ['jet-a1-supplier-check', ['www.iata.org','company-blacklist','delivery into an aircraft','机场加注']],
  ['fake-proof-of-product', ['www.sgs.com','fake-sgs-report','A17','A17']],
  ['fake-sgs-report', ['www.sgs.com','fake-bill-of-lading','sampling date','取样日期']],
  ['fake-bill-of-lading', ['iccwbo.org','oil-trade-screening','carrier','承运人']],
  ['fake-supplier', ['storagespoofing.nl','fake-proof-of-product','allocation','配额']],
  ['fake-trading-company', ['www.fbi.gov','refinery-email-impersonation','beneficiary','收款人']],
])
const notices = new Map([
  ['refinery-email-impersonation', ['anpz.kz', 'commercial offers by email', '商业报价']],
  ['fake-supplier', ['www.petronas.com', 'Philippines', '菲律宾']],
  ['fake-trading-company', ['www.kmg.kz', 'authority', '授权范围']],
])

function verifyNotice($, path) {
  const expected = notices.get(path.split('/').pop())
  const notice = $('article #issuer-notice')
  assert.equal(notice.length, expected ? 1 : 0, path)
  if (!expected) return
  const [host, en, zh] = expected
  assert.ok(notice.text().includes(path.startsWith('/zh/') ? zh : en), path)
  const url = notice.find('a').attr('href')
  assert.equal(new URL(url).hostname, host, path)
  const schema = JSON.parse($('main script[type="application/ld+json"]').text())
  assert.ok(schema.citation.includes(url), path)
}

function verifyEvidence($, path, routes) {
  const slug = path.split('/').pop()
  const check = guidance.get(slug)
  if (!check) return
  const [host,next,en,zh] = check
  const isZh = path.startsWith('/zh/')
  const block = $('#evidence-check')
  assert.equal(block.length,1,path)
  assert.ok(block.find('h2').text().endsWith(isZh?'？':'?'),path)
  assert.ok(block.text().includes(isZh?zh:en),path)
  const source = block.find('a[href^="https://"]').attr('href')
  assert.equal(new URL(source).hostname,host,path)
  const schema = JSON.parse($('main script[type="application/ld+json"]').text())
  assert.ok(schema.citation.includes(source),path)
  assert.equal(new Set(schema.citation).size,schema.citation.length,path)
  for (const url of schema.citation) assert.ok($('main a').toArray().some(el=>$(el).attr('href')===url),path)
  const link = block.find('a[href^="/"]').last().attr('href')
  assert.ok(routes.includes(link) && link.endsWith('/'+next),path)
  assert.equal(link.startsWith('/zh/'),isZh,path)
  if (slug==='jet-a1-supplier-check') {
    assert.match(schema.description,/Jet A-1/)
    assert.ok($('article').text().includes(isZh?'油库':'terminal'))
  }
}

await db.connect()
try {
  await db.query(`INSERT INTO users(id,email,plan,"emailVerified") VALUES($1,'geo-fixture@eti.invalid','enterprise',now())
    ON CONFLICT (id) DO UPDATE SET plan='enterprise',"emailVerified"=now()`,[fixtureUser])
  await db.query('DELETE FROM sessions WHERE "userId"=$1',[fixtureUser])
  await db.query(`INSERT INTO sessions("sessionToken","userId",expires) VALUES($1,$2,now()+interval '2 hours')`,[token,fixtureUser])
  await db.query(`INSERT INTO entities(id,entity_type,name,normalized_name,slug,country,jurisdiction_flag,
      sanction_status,authenticity_score,risk_level,score_breakdown_json,last_verified)
    SELECT $1::text||i,'company','Geo Test','geo test',$1::text||i,'sg','sg','not_listed',65,'medium','{}',now()
    FROM generate_series(1,10001) AS i`,[key])
  await db.query(`INSERT INTO seo_content(content_type,slug,title,verified_facts,source_urls,risk_types,entities,published,internal_only)
    SELECT 'case_study',$1::text||i,'Geo Test','[{"fact":"Test"}]','{}','{}','{}',i<>3,i=2
    FROM generate_series(1,3) AS i`,[key])
  for (const path of ['/company/arabian-gulf-trading','/company/'+key,'/terminal/'+key,'/vessel/'+key]) {
    const response = await fetch(new URL(path,base), { redirect:'manual' })
    assert.equal(response.status,404,path)
    const $ = load(await response.text())
    const robots = [response.headers.get('x-robots-tag'), ...$('meta[name=robots]').map((_,e)=>$(e).attr('content')).get()].join(',')
    assert.match(robots,/\bnoindex\b/i)
    assert.doesNotMatch(robots,/\bindex\b/i)
  }
  await db.query("UPDATE entities SET name='Arabian Gulf Trading Co LLC', normalized_name='arabian gulf trading co' WHERE id=$1",[key+'1'])
  const real = load(await get('/company/'+key+'1'))
  assert.match(real('title').text(), /Arabian Gulf Trading/)
  assert.ok(real('link[rel=canonical]').attr('href')?.endsWith(key+'1'))
  assert.doesNotMatch(real('meta[name=robots]').attr('content') ?? '', /noindex/)
  const index = await locs('/sitemap.xml')
  const pages = await locs('/sitemaps/pages.xml')
  // Company, vessel and terminal profiles now require a signed-in session.
  assert.ok(!index.some(p=>/^\/sitemaps\/(company|vessel|terminal)-/.test(p)))
  const cases = await locs('/sitemaps/case-1.xml')
  assert.deepEqual(cases.filter(p=>p.includes(key)), ['/case/'+key+'1'])
  await get('/case/'+key+'2',404)
  await get('/case/'+key+'3',404)
  const article = load(await get('/case/'+key+'1'))
  assert.equal(article('#fact-1').length,1)
  assert.match(article('#fact-1').text(),/Test/)
  assert.doesNotMatch(article('body').text(),/Civil Penalty/)
  assert.equal(JSON.parse(article('script[type="application/ld+json"]').first().text())['@type'],'Article')
  await get('/sitemaps/unknown-1.xml',404)
  console.log('Passed: sitemap excludes gated entity profiles, public case, private and draft exclusion, unknown section')
  const routes = pages.filter(p=>/^\/(zh\/)?(guides|check)\//.test(p))
  assert.equal(routes.length,28)
  assert.equal(new Set(routes).size,28)
  for (const slug of guidance.keys()) {
    for (const prefix of ['', '/zh']) assert.ok(routes.includes(prefix+'/guides/'+slug))
  }
  for (const path of routes) {
    const $ = load(await get(path))
    assert.equal($('link[rel="canonical"]').attr('href'),site+path)
    assert.equal($('link[hreflang="zh-Hans"]').attr('href'),site+'/zh'+path.replace(/^\/zh/,''))
    assert.equal($('main h1').text(),JSON.parse($('main script[type="application/ld+json"]').text()).headline)
    assert.equal($('main ol li').length,3)
    assert.equal($('main form').length,1)
    const schema = JSON.parse($('main script[type="application/ld+json"]').text())
    const topic = path.replace(/^\/zh/,'')
    const changed = ['/guides/fake-trading-company','/guides/fake-supplier','/guides/oil-trade-screening',
      '/check/tank-storage-blacklist','/guides/tank-storage-spoofing-2026-12'].includes(topic)
    if (changed) {
      assert.match(schema.description,/ETI Verify/)
      assert.equal($('meta[name=description]').attr('content'),schema.description)
      assert.equal($('article > p').first().text(),schema.description)
      assert.equal($('article time').first().attr('datetime'),schema.dateModified)
      assert.equal($('article a[href="'+(topic.endsWith('oil-trade-screening')?'/trade':'#industry')+'"]').length,1)
    }
    verifyEvidence($,path,routes)
    verifyNotice($,path)
    if (path.endsWith('/oil-trade-screening')) {
      for (const imo of ['9678771','9569671','9251951']) assert.equal($('a[href="/vessel/'+imo+'"]').length,1)
      assert.match($('main').text(),/PSC/)
      assert.ok($('main a[href="/trade"]').length && $('main a[href="/pricing"]').length)
    }
    if (/fake-(sgs-report|proof-of-product|bill-of-lading)$/.test(path)) {
      assert.ok($('main a[href="/screen"]').length)
      if (!path.endsWith('/fake-bill-of-lading')) assert.ok($('main a[href^="https://www.sgs.com/"]').length)
    }
    if (path.endsWith('/tank-storage-spoofing-2026-12')) {
      assert.match(schema.description,/13 December 2026|2026 年 12 月 13 日/)
      const file = $('a[download]').attr('href')
      assert.equal(file,'/research/storage-warnings-2026-12-13.json')
      const snapshot = JSON.parse(await get(file))
      assert.equal(snapshot.entriesWithHost + snapshot.entriesWithoutHost, snapshot.warningEntries)
      assert.equal(snapshot.hostsAlsoInDirectory,1)
      assert.equal(snapshot.importedAt,'2026-12-13T04:45:00Z')
      assert.equal(snapshot[path.startsWith('/zh/') ? 'studyZh':'study'],site+path+'#study-heading')
      assert.ok(snapshot.sources.every(s => schema.citation.includes(s)))
      assert.deepEqual([snapshot.warningEntries,snapshot.entriesWithHost,snapshot.uniqueWarningHosts],
        $('dd').toArray().map(e=>Number($(e).text().replaceAll(',',''))))
      assert.deepEqual($('dd').toArray().map(e=>$(e).text()),['1,504','1,480','1,422'])
      for (const host of ['alpha-terminals.com','alpheusshippingbv.com']) {
        const href=(path.startsWith('/zh/') ? '/zh' : '')+'/blacklist/storage/'+host
        assert.equal($('main a[href="'+href+'"]').length,1,path)
        assert.equal($('a').toArray().some(el=>new URL($(el).attr('href'),site).hostname===host),false)
      }
      assert.ok($('a[href$="/check/tank-storage-blacklist"]').length)
    }
    assert.equal($('main').attr('lang'),path.startsWith('/zh/')?'zh-Hans':'en')
  }
  const $ = load(await get('/'))
  assert.equal(new URL($('link[rel="canonical"]').attr('href')).href,site+'/')
  assert.ok($('a[href="/check/company-blacklist"]').length)
  const search = load(await get('/search?q=geo-verification'))
  assert.match(search('meta[name="robots"]').attr('content'),/noindex/)
  assert.ok(!search('title').text().includes('geo-verification'))
  const pricing = load(await get('/pricing'))
  const free = pricing('body').text().split('Starter')[0]
  assert.ok(free.includes('5 sanction checks per month') && !free.includes('Unlimited queries'))
  console.log('Passed: 28 localizations, 12 sourced answers, canonical, language links, article, homepage, search privacy and Free')
  const domain = key+'.invalid'
  await db.query(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name,suspicious_domain)
    VALUES ($1,'storagespoofing','Fixture','https://storagespoofing.nl/en/blacklist/','Wexleria','wexleria',$2)`, [fixtureIds[0],domain])
  assert.equal(await check('Wexleria Trading'),'review')
  assert.equal(await check(domain),'domain_match')
  await db.query(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name,list_type,official_url)
    VALUES ($1,'storagespoofing','Fixture','https://storagespoofing.nl/en/whitelist/','Wexleria','wexleria','whitelist',$2)`,[fixtureIds[1],'https://'+domain])
  assert.equal(await check(domain),'review')
  const unknown = 'unseen-'+domain
  const { rows: [coverage] } = await db.query("SELECT count(*) > 0 AS fuel FROM fraud_alerts WHERE source='fuelscamalert' AND list_type='blacklist'")
  assert.equal(await check(unknown),coverage.fuel ? 'clear' : 'incomplete')
  await db.query(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name)
    VALUES ($1,'fuelscamalert','Fixture','https://www.fuelscamalert.com/scam-tank-farms-terminals/fixture','Fuel Example','fuel example')`,[fixtureIds[2]])
  assert.equal(await check(unknown),'clear')
  await db.query(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name,list_type,official_url)
    VALUES ($1,'storagespoofing','Fixture','https://storagespoofing.nl/en/whitelist/','Real terminal','real terminal','whitelist',$2)`,[fixtureIds[3],'https://www.real-'+domain])
  assert.equal(await check('real-'+domain),'clear')
  assert.equal(await check('test@'+domain),'invalid')
  console.log('Passed: industry name, exact domain, directory conflict, absent domain, rejected email')
} finally {
  await db.query('DELETE FROM entities WHERE id LIKE $1',[key+'%'])
  await db.query('DELETE FROM seo_content WHERE slug LIKE $1',[key+'%'])
  await db.query('DELETE FROM fraud_alerts WHERE id IN ($1,$2,$3,$4)',fixtureIds)
  await db.query('DELETE FROM sessions WHERE "sessionToken"=$1',[token]).catch(()=>{})
  await db.query('DELETE FROM users WHERE id=$1',[fixtureUser]).catch(()=>{})
  await db.end()
}
