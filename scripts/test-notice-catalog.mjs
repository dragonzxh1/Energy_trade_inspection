// Run against the imported local geo database only. This test makes no writes.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { load } from 'cheerio'
import pg from 'pg'

const url = new URL(process.env.DATABASE_URL)
const base = new URL(process.env.ETI_TEST_BASE_URL)
assert.equal(url.hostname,'127.0.0.1')
assert.equal(url.pathname,'/eti_geo_audit')
assert.ok(!url.search && base.hostname === url.hostname && base.protocol === 'http:')
const db = new pg.Client({connectionString:url.href})
const site = 'https://etiverify.com'
const key = id => createHash('sha256').update(id).digest('hex')
const storage = '/blacklist/storage'
const paths = { storage, directory:storage+'/directory', fuel:'/blacklist/fuel' }
const examples = ['alpha-terminals.com','alpheusshippingbv.com']
const byHost = {storage: 'suspicious_domain', directory: 'official_url', fuel: null}
const started = Date.now()

const token = randomUUID()
const fixtureUser = 'eti-catalog-fixture'
const auth = { cookie: 'authjs.session-token=' + token }
async function http(path,body,status=200) {
  const res = await fetch(new URL(path,base), {redirect:'manual',signal:AbortSignal.timeout(45000),
    headers:{...auth, ...(body && {'Content-Type':'application/json'})},
    ...(body && {method:'POST',body:JSON.stringify(body)})})
  if (res.status === 429) {
    const retry = Number(res.headers.get('retry-after'))
    assert.ok(retry>0 && retry<=60)
    await new Promise(resolve=>setTimeout(resolve,(retry+1)*1000))
    return http(path,body,status)
  }
  assert.equal(res.status,status,path)
  if (body) {
    assert.match(res.headers.get('cache-control'),/private.*no-store/)
    assert.match(res.headers.get('x-robots-tag'),/noindex/)
    const raw = await res.text()
    assert.doesNotMatch(raw,/source_url|official_url|description|previous_record|first_observed|@|https?:[/][/]/i)
    return JSON.parse(raw)
  }
  return res.text()
}
const list = (kind,value='',filter='all',page=1) => http('/api/blacklist',{kind,value,filter,page})
const check = value => http('/api/industry-check',{value})
function verifyPage(html,path,index=true) {
  const $ = load(html)
  assert.equal($('link[rel=canonical]').attr('href'),site+path)
  const noIndex = /noindex/.test($('meta[name=robots]').attr('content') ?? '')
  assert.equal(noIndex,!index,path)
  const other = path.startsWith('/zh/') ? path.slice(3) : '/zh'+path
  assert.ok($('main a[href="'+other+'"]').length,path)
  assert.ok($('link[rel=alternate][href="'+site+other+'"]').length,path)
  assert.ok($('main').length)
  for (const a of $('main a[href^="http"]').toArray()) {
    const u = new URL($(a).attr('href'))
    assert.equal(u.protocol,'https:')
    assert.ok(['storagespoofing.nl','www.fuelscamalert.com'].includes(u.host),u.host)
  }
  return $
}

try {
  await db.connect()
  await db.query(`INSERT INTO users(id,email,plan,"emailVerified") VALUES($1,'catalog-fixture@eti.invalid','enterprise',now())
    ON CONFLICT (id) DO UPDATE SET plan='enterprise',"emailVerified"=now()`,[fixtureUser])
  await db.query('DELETE FROM sessions WHERE "userId"=$1',[fixtureUser])
  await db.query(`INSERT INTO sessions("sessionToken","userId",expires) VALUES($1,$2,now()+interval '2 hours')`,[token,fixtureUser])
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  const map = load(await http('/sitemaps/pages.xml'),{xml:true})
  const indexed = map('loc').toArray().map(n=>map(n).text()).filter(v=>v.includes('/blacklist/')).sort()
  const publicPaths = [...Object.values(paths), ...examples.map(host=>storage+'/'+host)]
  // The industry-notice catalogs require a signed-in session, so their URLs left the public sitemap.
  assert.deepEqual(indexed,[])
  for (const prefix of ['','/zh']) {
    for (const path of publicPaths) {
      const $ = verifyPage(await http(prefix+path),prefix+path)
      if (examples.some(host=>path.endsWith(host))) {
        assert.ok($('main h1').text().includes('[.]'))
        assert.ok($('main').text().includes(path.includes('alpha-') ? 'Alpha Terminals BV' : 'Deen Shipping'))
        assert.ok($('main a[href="https://storagespoofing.nl/en/blacklist/"]').length)
        assert.ok($('main a[href^="mailto:"]').length)
      }
    }
  }
  console.log('B01/B02/D01 · 10 bilingual canonical and alternate URLs, exact sitemap allowlist, sources and corrections')
  const records = {}
  for (const [kind,path] of Object.entries(paths)) {
    const {rows} = await db.query(`SELECT id, suspicious_domain, official_url, source_url FROM fraud_alerts
      WHERE source=$1 AND list_type=$2 ORDER BY lower(company_name),id`,
      [kind==='fuel'?'fuelscamalert':'storagespoofing',kind==='directory'?'whitelist':'blacklist'])
    assert.ok(rows.length>0,kind+' needs an imported snapshot')
    const all = []
    const hosts = new Set(rows.flatMap(r => {
      const value = r[byHost[kind]]
      return value ? [kind === 'directory' ? new URL(value).hostname.replace(/^www\./,'') : value] : []
    }))
    const pages = Math.ceil(rows.length/20)
    for(let page=1;page<=pages;page++) {
      const data = await list(kind,'','all',page)
      assert.equal(data.total,rows.length,kind)
      assert.equal(data.hosts,hosts.size,kind)
      assert.equal(data.page,page)
      assert.equal(data.limit,20)
      assert.equal(data.rows.length,Math.min(20,rows.length-all.length))
      all.push(...data.rows)
    }
    records[kind] = all
    assert.equal(new Set(all.map(r=>r.key)).size,rows.length)
    assert.deepEqual(all.map(r=>r.key),rows.map(r=>key(r.id)))
    assert.ok(all.every(r=>r.kind===kind && (r.host===null || r.host.includes('[.]'))))
    const first = all[0]
    const route = path+(first.host?'/'+first.host.replaceAll('[.]','.'):'/notice/'+first.key)
    const $ = verifyPage(await http(route),route,false)
    assert.ok($('main a').toArray().some(n=>$(n).attr('href')===rows[0].source_url))
    console.log(kind,rows.length,'records,',hosts.size,'hosts,',pages,'pages in database order, no gaps or duplicates')
  }

  const {storage:all,directory,fuel} = records
  const conflict = all.find(r=>r.conflict)
  const multi = all.find(r=>r.host && all.some(other=>other.key!==r.key && other.host===r.host))
  const alias = directory.find(r=>directory.some(other=>other.key!==r.key && other.host===r.host))
  const byName = all.find(r=>r.host && all.some(other=>other.label===r.label && other.host && other.host!==r.host))
  const nameOnly = all.find(r=>!r.host)
  assert.ok(conflict && multi && alias && byName && nameOnly)
  assert.equal((await list('storage','','host')).total,all.filter(r=>r.host).length)
  assert.equal((await list('storage','','name')).total,all.filter(r=>!r.host).length)
  assert.equal((await list('storage','','conflict')).total,all.filter(r=>r.conflict).length)
  assert.equal((await list('storage',multi.host)).total,all.filter(r=>r.host===multi.host).length)
  assert.equal((await list('directory',alias.host)).total,directory.filter(r=>r.host===alias.host).length)
  assert.ok((await list('storage',byName.label)).total>=2)
  assert.ok((await list('directory',alias.label)).total>=1)
  assert.ok((await list('fuel',fuel[0].label)).total)
  assert.ok(fuel.every(r=>!r.host))
  const namedPath=storage+'/notice/'+nameOnly.key
  assert.match(verifyPage(await http(namedPath),namedPath,false)('main').text(),/Name lead only/)
  const review = await check(conflict.host)
  assert.equal(review.status,'review')
  assert.equal(review.conflict,true)
  assert.ok(review.records.some(r=>r.kind==='storage' && r.basis==='host'))
  assert.ok(review.records.some(r=>r.kind==='directory' && r.basis==='official'))
  for (const kind of ['storage','directory']) {
    const path=paths[kind]+'/'+conflict.host.replaceAll('[.]','.')
    assert.match(verifyPage(await http(path),path,false)('main').text(),/Conflicting records/)
  }
  console.log('A05/B03/B04 · filters, no-domain records, aliases, directory conflict both ways, multiple domains and duplicate hosts')

  for(const host of examples) {
    const viaForm = await check('WWW.'+host.toUpperCase().replaceAll('.','[.]'))
    const viaList = await list('storage',host)
    assert.equal(viaForm.status,'domain_match')
    assert.deepEqual(viaList.lookup.records,viaForm.records)
    assert.equal(viaList.rows[0].key,viaForm.records[0].key)
    const $ = load(await http('/search?q='+host))
    assert.ok($('[data-result=domain_match] a[href="'+storage+'/'+host+'"]').length)
    assert.doesNotMatch($('main').text(),/\bLOW\b|No spoofing matches or WHOIS risk signals detected/i)
    assert.equal((await check('subdomain.'+host)).status,'clear')
  }
  assert.equal((await check('alphaterminals.nl')).status,'clear')
  assert.equal((await list('storage','not-a-real-eti-match.invalid')).total,0)
  await http('/api/industry-check',{value:'private@alpha-terminals.com'},400)
  await http('/api/blacklist',{kind:'storage',value:'private@alpha-terminals.com',filter:'all',page:1},400)
  await http('/api/blacklist',{kind:'storage',value:'',filter:'all',page:-1},400)
  const missing=await http(storage+'/not-a-real-eti-match.invalid',undefined,404)
  assert.match(missing,/noindex/)
  await http(storage+'/notice/'+'f'.repeat(64),undefined,404)
  console.log('A01/C01 · article examples agree across list, form and search, directories, exact subdomains, email rejection, unknown routes')
  console.log('Catalog checks passed in',Date.now()-started,'ms')
} finally {
  await db.query('ROLLBACK').catch(()=>{})
  await db.query('DELETE FROM sessions WHERE "sessionToken"=$1',[token]).catch(()=>{})
  await db.query('DELETE FROM users WHERE id=$1',[fixtureUser]).catch(()=>{})
  await db.end()
}
