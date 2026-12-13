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
const site = 'https://etiverify.com'
const get = async (path, status = 200) => {
  const response = await fetch(new URL(path,base), {redirect:'manual'})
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
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({value}),
  })
  assert.match(response.headers.get('cache-control'),/no-store/)
  const data = await response.json()
  assert.ok(!JSON.stringify(data).includes(value))
  return data.status
}

await db.connect()
try {
  await db.query(`INSERT INTO entities(id,entity_type,name,normalized_name,slug,country,jurisdiction_flag,
      sanction_status,authenticity_score,risk_level,score_breakdown_json,last_verified)
    SELECT $1::text||i,'company','Geo Test','geo test',$1::text||i,'sg','sg','not_listed',65,'medium','{}',now()
    FROM generate_series(1,10001) AS i`,[key])
  await db.query(`INSERT INTO seo_content(content_type,slug,title,verified_facts,source_urls,risk_types,entities,published,internal_only)
    SELECT 'case_study',$1::text||i,'Geo Test','[{"fact":"Test"}]','{}','{}','{}',i<>3,i=2
    FROM generate_series(1,3) AS i`,[key])
  const index = await locs('/sitemap.xml')
  const pages = await locs('/sitemaps/pages.xml')
  assert.ok(index.includes('/sitemaps/company-2.xml'))
  const all = (await Promise.all(index.filter(p=>p.includes('/company-')).map(locs))).flat()
  assert.equal(new Set(all.filter(p=>p.includes(key))).size,10001)
  assert.ok(!all.some(p=>p.includes('demo-')))
  const cases = await locs('/sitemaps/case-1.xml')
  assert.deepEqual(cases.filter(p=>p.includes(key)), ['/case/'+key+'1'])
  await get('/case/'+key+'2',404)
  await get('/case/'+key+'3',404)
  const article = load(await get('/case/'+key+'1'))
  assert.equal(JSON.parse(article('script[type="application/ld+json"]').first().text())['@type'],'Article')
  await get('/sitemaps/unknown-1.xml',404)
  console.log('Passed: 10,001 company URLs, public case, private and draft exclusion, unknown section')
  const routes = pages.filter(p=>/^\/(zh\/)?(guides|check)\//.test(p))
  assert.equal(routes.length,22)
  for (const path of routes) {
    const $ = load(await get(path))
    assert.equal($('link[rel="canonical"]').attr('href'),site+path)
    assert.equal($('link[hreflang="zh-Hans"]').attr('href'),site+'/zh'+path.replace(/^\/zh/,''))
    assert.equal($('main h1').text(),JSON.parse($('main script[type="application/ld+json"]').text()).headline)
    assert.equal($('main ol li').length,3)
    assert.equal($('main form').length,1)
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
  console.log('Passed: 22 localizations, canonical, language links, article, homepage, search privacy and Free')
  const domain = key+'.invalid'
  await db.query(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name,suspicious_domain)
    VALUES ($1,'storagespoofing','Fixture','https://example.invalid','Wexleria','wexleria',$2)`, [key,domain])
  assert.equal(await check('Wexleria Trading'),'review')
  assert.equal(await check(domain),'domain_match')
  await db.query(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name,list_type,official_url)
    VALUES ($1,'storagespoofing','Fixture','https://example.invalid','Wexleria','wexleria','whitelist',$2)`,[key+'w','https://'+domain])
  assert.equal(await check(domain),'review')
  assert.equal(await check('unseen-'+domain),'clear')
  assert.equal(await check('test@'+domain),'invalid')
  console.log('Passed: industry name, exact domain, directory conflict, absent domain, rejected email')
} finally {
  await db.query('DELETE FROM entities WHERE id LIKE $1',[key+'%'])
  await db.query('DELETE FROM seo_content WHERE slug LIKE $1',[key+'%'])
  await db.query('DELETE FROM fraud_alerts WHERE id IN ($1,$2)',[key,key+'w'])
  await db.end()
}
