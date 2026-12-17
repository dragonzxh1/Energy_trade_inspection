// Run without credentials against the public site with --live, or against a
// disposable loopback PostgreSQL/Next pair. Only loopback simulates bot UAs.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { load } from 'cheerio'
import pg from 'pg'
import { readCorpus } from './lib/energy-corpus.mjs'
import { decide, stage, transact } from './lib/energy-review.mjs'

const live = process.argv[2] === '--live'
const site = 'https://etiverify.com'
const base = live ? new URL(site) : new URL(process.env.ETI_TEST_BASE_URL)
if (!live) {
  assert.equal(base.protocol, 'http:')
  assert.equal(base.hostname, '127.0.0.1')
  assert.ok(!base.username && !base.password && !base.search)
}
const reader = 'ETI-GEO-Verification/1.0'
const clients = live ? ['public'] : [
  'PerplexityBot','Perplexity-User','OAI-SearchBot','ChatGPT-User',
  'Claude-SearchBot','Claude-User','Bingbot','Googlebot','ExaSearchBot',
  'AzureAI-SearchBot','DuckDuckBot','Applebot',
]
const read = async (path, client, status=200) => {
  const url = new URL(path, base)
  assert.equal(url.origin, base.origin)
  const response = await fetch(url, { redirect:'error', signal:AbortSignal.timeout(20000),
    headers:{ 'user-agent':!live && client ? reader+' ('+client+'/1.0)' : reader } })
  assert.equal(response.status,status,client+' '+path)
  const text=await response.text()
  if (status===200) assert.doesNotMatch(response.headers.get('x-robots-tag')||'', /noindex|nosnippet|none/i)
  return text
}
const page = async(path, client='') => {
  const html=await read(path,client)
  const end=html.indexOf('</head>')
  assert.ok(end>0,path)
  const head=load(html.slice(0,end))
  assert.ok(head('title').text() && head('meta[name=description]').attr('content'),client+' '+path)
  assert.equal(new URL(head('link[rel=canonical]').attr('href')).href,site+path,path)
  for (const meta of head('meta[name=robots], meta[name=bingbot], meta[name=googlebot]').toArray())
    assert.doesNotMatch(head(meta).attr('content')||'',/noindex|nosnippet|none/i,path)
  const $=load(html)
  assert.ok($('h1').first().text().trim(),path)
  return $
}
const schemaOf = $ => JSON.parse($('script[type="application/ld+json"]').first().text())
const slugs = [
  'en590-diesel-physical-order-or-commodity-swap',
  'erbil-exclusive-jet-fuel-access-claims',
  'freepoint-confidential-cargo-tender-information',
  'fuel-family-warehouse-control-and-invoices',
  'jet-a1-transport-records-after-discharge',
  'marine-fuel-false-invoices-phantom-costs',
  'mina-red-star-jet-fuel-ownership',
  'rotterdam-false-oil-tank-sampling-reports',
  'sgs-light-cycle-oil-test-method',
  'sgs-santiago-oil-sample-seal-dispute',
  'uk-oil-company-tanker-sanctions-october-2026',
]
const seedSlug=slugs[2]
const samplePath='/guides/fake-supplier'
const exampleLink='/case/'+seedSlug+'#question-2'

async function checkDiscovery() {
  const robots=await read('/robots.txt')
  // There is one policy. Specific groups replace wildcard rules on many engines.
  assert.deepEqual(robots.match(/^User-agent: .+$/gmi)?.map(x=>x.trim().toLowerCase()),['user-agent: *'])
  const rules=robots.split(/\r?\n/).map(s=>s.trim().toLowerCase())
  assert.ok(rules.includes('allow: /') && rules.includes('sitemap: '+site+'/sitemap.xml'))
  for (const path of ['/api/','/account','/watchlist','/sign-in','/upgrade']) assert.ok(rules.includes('disallow: '+path))
  for (const line of rules.filter(x=>x.startsWith('disallow: '))) {
    const path=line.substring(10)
    // For intentional changes (e.g. new wildcard rules), re-review access instead of
    // treating this smoke test as a general-purpose robots parser.
    assert.doesNotMatch(path, /[*$]/)
    for (const route of ['/guides','/check/company-blacklist','/zh/guides','/zh/check/company-blacklist','/case']) {
      assert.ok(!route.startsWith(path),line+' '+route)
    }
  }
  const parts=load(await read('/sitemap.xml'),{xml:true})
  for (const part of ['pages','case-1'])
    assert.ok(parts('loc').toArray().some(e=>parts(e).text()===site+'/sitemaps/'+part+'.xml'))
  const sm=load(await read('/sitemaps/pages.xml'),{xml:true})
  assert.equal(sm('urlset').attr('xmlns:xhtml'),'http://www.w3.org/1999/xhtml')
  const entries=new Map(sm('url').toArray().map(el=>[sm(el).children('loc').text(),sm(el)]))
  const home=await page('/')
  assert.ok(home('a[href="/guides"]').length && home('a[href="/zh/guides"]').length)
  let guideCount=0, examples=0
  const answers=new Map()
  const courtRecords=new Set()
  for (const prefix of ['', '/zh']) {
    const route=prefix+'/guides'
    const hub=await page(route)
    const data=schemaOf(hub)
    assert.equal(data['@type'],'CollectionPage')
    assert.equal(data.url,site+route)
    assert.equal(data.name,hub('main h1').text())
    const items=data.mainEntity.itemListElement
    assert.equal(items.length,14)
    assert.equal(new Set(items.map(x=>x.url)).size,14)
    assert.equal(data.mainEntity.numberOfItems,items.length)
    assert.equal(hub('main section').length,5)
    for (const src of data.citation) assert.ok(hub('main a').toArray().some(el=>hub(el).attr('href')===src))
    for (const [i,item] of items.entries()) {
      assert.equal(item.position,i+1)
      const href=new URL(item.url)
      assert.ok(href.origin===site && href.pathname.startsWith(prefix+'/') && !href.hash && !href.search)
      assert.equal(hub('main li a[href="'+href.pathname+'"]').text(),item.name)
    }
    for (const u of [site+route,...items.map(x=>x.url)]) {
      const path=new URL(u).pathname, en=path.replace(/^\/zh\//,'/')
      const entry=entries.get(u)
      assert.ok(entry && entry.children('lastmod').text(),path)
      const $=path===route ? hub : await page(path)
      const structured=schemaOf($)
      assert.equal(structured.inLanguage,prefix ? 'zh-Hans':'en')
      assert.equal(entry.children('lastmod').text().slice(0,10),structured.dateModified)
      const alternate=entry.children().toArray().filter(el=>el.name==='xhtml:link')
      assert.equal(alternate.length,3,path)
      for (const lang of ['en','zh-Hans','x-default']) {
        const href=site+(lang==='zh-Hans'?'/zh':'')+en
        assert.equal($('head link[hreflang="'+lang+'"]').attr('href'),href)
        assert.ok(alternate.some(el=>el.attribs.rel==='alternate' && el.attribs.hreflang===lang && el.attribs.href===href))
      }
      if (path===route) continue
      guideCount++
      assert.ok($('main nav a[href="'+route+'"]').length)
      const refs=$('#case-examples h3 a[href^="/case/"]').toArray()
      assert.ok(refs.length>=1 && refs.length<=2,path)
      for (const a of refs) {
        const [casePath,id]=$(a).attr('href').split('#')
        assert.match(id,/^question-[1-9]\d*$/)
        if (!answers.has(casePath)) answers.set(casePath,await page(casePath))
        const article=answers.get(casePath)
        const q=schemaOf(article).hasPart.find(x=>x.url===site+casePath+'#'+id)
        assert.ok(q,path+' '+casePath+' '+id)
        assert.ok(article('#'+id).text().includes(q.name))
        const card=$(a).closest('div')
        assert.equal(card.find('p[lang=en]').text(),q.acceptedAnswer.text)
        const sources=card.find('a[href^="https://"]:not([type="application/xml"])').toArray().map(el=>$(el).attr('href'))
        const alternateUrls=card.find('a[type="application/xml"]').toArray().map(el=>$(el).attr('href'))
        const official=sources.filter(href=>new URL(href).hostname==='uitspraken.rechtspraak.nl')
        assert.equal(official.length,alternateUrls.length)
        for(const src of official) {
          const ecli=new URL(src).searchParams.get('id')
          const xml='https://data.rechtspraak.nl/uitspraken/content?id='+ecli
          assert.ok(alternateUrls.includes(xml))
          assert.ok(article('a[type="application/xml"][href="'+xml+'"]').length)
          assert.ok(!structured.citation.includes(xml))
          assert.ok(!schemaOf(article).citation.includes(xml))
          courtRecords.add(ecli)
        }
        assert.deepEqual(sources,[q.acceptedAnswer.citation].flat())
        for (const src of sources) assert.ok(structured.citation.includes(src))
        examples++
      }
    }
  }
  assert.ok(courtRecords.size>0)
  console.log('PASS discovery', {guideCount, examples, distinctCases:answers.size, localizedUrls:guideCount+2, courtRecords:courtRecords.size})
  let baseline
  for (const client of clients) {
    const actual=[]
    for (const route of ['/guides','/zh/guides','/check/company-blacklist','/zh'+samplePath,'/case/'+seedSlug]) {
      const $=await page(route,client)
      actual.push([$('h1').first().text(),schemaOf($),$('main article').text(),
        $('main section').text(), $('#case-examples').text(),
        $('main a').toArray().map(a=>$(a).attr('href'))])
    }
    if (!baseline) baseline=actual
    else assert.deepEqual(actual,baseline,client)
    if (!live) {
      const miss=load(await read('/case/geo-does-not-exist',client,404))
      assert.ok(miss('meta[name=robots][content*="noindex"]').length)
    }
  }
  console.log('PASS raw HTML without JavaScript',clients.join(', '))
}

async function local() {
  const url=new URL(process.env.DATABASE_URL)
  assert.ok(url.hostname==='127.0.0.1' && url.pathname==='/eti_geo_audit' && !url.search)
  const db=new pg.Client({connectionString:url.href})
  await db.connect()
  const prefix='geo-'+randomUUID()+'-'
  const items=(await readCorpus()).filter(item=>slugs.includes(item.path)).map(item=>({...item,event:prefix+item.event}))
  const tx=fn=>transact(db,fn)
  const hidden=async()=>{
    const $=await page(samplePath)
    assert.equal($('#case-examples a[href="'+exampleLink+'"]').length,0)
    assert.ok(!schemaOf($).citation.some(x=>items.find(i=>i.path===seedSlug).sources.some(s=>s.url===x)))
  }
  try {
    assert.equal(items.length,slugs.length)
    assert.equal((await db.query('SELECT 1 FROM seo_content WHERE slug=ANY($1)',[slugs])).rowCount,0)
    await db.query('CREATE TEMP TABLE case_register_versions (LIKE public.case_register_versions INCLUDING ALL)')
    const sources=items.flatMap(i=>i.sources.filter(s=>s.key).map(s=>({...s,title:i.title})))
    await db.query(`INSERT INTO case_register_versions(url,record_key,title,source_date,fingerprint,present)
      SELECT url,key,title,date,fingerprint,true FROM jsonb_to_recordset($1::jsonb)
        AS x(url text,key text,title text,date date,fingerprint text)`,[JSON.stringify(sources)])
    const revisions=await tx(()=>stage(db,items))
    await hidden()
    await tx(async()=>{
      for (const r of revisions) await decide(db,'publish',r.event,r.digest,'local-test','Isolated discovery fixture')
    })
    await checkDiscovery()
    const translated = async () => (await page('/zh'+samplePath))('#case-examples').text().includes('掌握装船信息')
    assert.ok(await translated())
    assert.equal((await page(samplePath))('#case-examples a[href="'+exampleLink+'"]').length,1)
    const clean=(await db.query('SELECT * FROM seo_content WHERE slug=$1',[seedSlug])).rows[0]
    const court='https://uitspraken.rechtspraak.nl/details?id=ECLI:NL:GHAMS:2025:3803'
    await db.query('UPDATE seo_content SET source_urls=$2 WHERE id=$1',[clean.id,[
      court+'&next=untrusted',court.replace('.nl/', '.nl.invalid/'),court.replace('https:', 'http:'),court+'#extra',
    ]])
    assert.equal((await page('/case/'+seedSlug))('a[type="application/xml"]').length,0)
    await db.query('UPDATE seo_content SET source_urls=$2 WHERE id=$1',[clean.id,clean.source_urls])
    for (const change of [
      "faq=jsonb_set(faq::jsonb,'{1,answer}',to_jsonb('Unapproved text'::text))",
      "verified_facts='[]'", "source_urls='{}'", "internal_only=true", "review_status='draft'",
    ]) {
      await db.query('UPDATE seo_content SET '+change+' WHERE id=$1',[clean.id])
      await hidden()
      assert.equal(await translated(),false)
      await db.query(`UPDATE seo_content SET faq=$2,verified_facts=$3,source_urls=$4,
        internal_only=false,review_status='published' WHERE id=$1`,
        [clean.id,JSON.stringify(clean.faq),JSON.stringify(clean.verified_facts),clean.source_urls])
      assert.equal((await page(samplePath))('#case-examples a[href="'+exampleLink+'"]').length,1)
    }
    const sample=revisions.find(r=>r.event===items.find(i=>i.path===seedSlug).event)
    await tx(()=>decide(db,'withdraw',sample.event,sample.digest,'local-test','Withdrawal regression'))
    await hidden()
    await read('/case/'+seedSlug,undefined,404)
    console.log('PASS pending, changed answer, missing evidence, private, draft and withdrawn suppression')
  } finally {
    await tx(async()=>{
      const keys=items.map(i=>i.event)
      await db.query('DELETE FROM case_revisions WHERE event_key=ANY($1)',[keys])
      const removed=await db.query('DELETE FROM case_events WHERE event_key=ANY($1) RETURNING page_id',[keys])
      await db.query('DELETE FROM seo_content WHERE id=ANY($1) AND slug=ANY($2)',[removed.rows.map(r=>r.page_id),slugs])
    })
    await db.end()
  }
}

if (live) await checkDiscovery()
else await local()
