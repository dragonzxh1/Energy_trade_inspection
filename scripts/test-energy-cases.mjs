import assert from 'node:assert/strict'
import { readCorpus } from './lib/energy-corpus.mjs'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { load } from 'cheerio'
import { digest, publisher, validateCases, ukLeads, courtLead } from './lib/energy-sources.mjs'
import { decide, observe, stage, queue, transact } from './lib/energy-review.mjs'

const items = await readCorpus()
const barrel = items.find(x=>x.event==='nl-rotterdam-barrel')
assert.equal(barrel.stage,'Mixed verdict')
assert.match(barrel.facts.at(-1).fact,/acquitted/)
assert.match(items.find(x=>x.event==='sg-ma-9228-2024').facts.at(-1).fact,/13 years/)
const diesel = items.find(x=>x.event==='eu-eppo-water-into-wine')
assert.equal(diesel.stage, 'Mixed proceedings')
assert.deepEqual(diesel.sources.map(s=>s.date), ['2026-06-29','2026-11-16','2026-12-04','2026-12-10'])
assert.equal(diesel.facts.find(f=>f.id==='sentence').ref,'judgment')
assert.match(diesel.facts.find(f=>f.id==='sentence').fact,/one trader/)
assert.deepEqual(diesel.questions.at(-1).support,['sentence'])
const en590=items.find(x=>x.event==='nl-rotterdam-licorne-en590')
assert.equal(en590.sources.length,2)
assert.equal(en590.facts.at(-1).ref,en590.sources.at(-1).id)
assert.throws(()=>validateCases([{...en590,sources:en590.sources.map(s=>({...s,date:'2020-01-01'}))}]),/Dutch judgment year mismatch/)
for (const tag of ['EN590','Jet A-1','SGS reports']) {
  assert.ok(items.some(item=>item.tags.includes(tag)))
  assert.throws(()=>validateCases([{...barrel,tags:[tag]}]),/Unsupported evidence tag/)
}
for (const url of [
  'https://www.cftc.gov.example.com/PressRoom/PressReleases/8834-23',
  'https://www.justice.gov/archives/opa/pr/../fake',
  'https://www.justice.gov/archive/usao/fls/PressReleases/2011/111028-01.html?next=bad',
]) assert.ok(!publisher(url))
const id='ECLI:NL:RBROT:2022:6007'
const xml = '<root><dcterms:identifier>'+id+'</dcterms:identifier><dcterms:date>2022-07-20</dcterms:date><uitspraak>'+'a'.repeat(110)+' diesel EN590</uitspraak></root>'
assert.equal(courtLead(xml,en590.sources[1].url).date,'2022-07-20')
assert.throws(()=>courtLead(xml.replace('diesel EN590','other goods'),en590.sources[1].url))
assert.throws(()=>validateCases([{...diesel,sources:diesel.sources.map(s=>({...s,date:'2026-01-01'}))}]), /EPPO date mismatch/)
assert.equal(items.find(x=>x.event==='us-fl-butler-fuel-2026').sources.length,2)
assert.equal(items.find(x=>x.event==='us-sdny-tank-farm-2019').stage,'Criminal charges')
assert.match(items.find(x=>x.event==='sg-sgca-2025-33').facts.at(-1).fact,/neither false nor fraudulent/)
assert.equal(items.find(x=>x.event==='us-edca-jet-notes-2024').product,'Jet fuel')
assert.ok(!publisher('https://www.mpa.gov.sg/media-centre/details/example'))
for (const event of ['hk-customs-lok-ma-chau-2022','in-dri-chennai-diesel-2018','eu-eppo-palermo-fuels-2022']) {
  const [source] = items.find(item=>item.event===event).sources
  assert.ok(publisher(source.url))
  assert.ok(!publisher(source.url + '&next=bad'))
  assert.ok(!publisher(source.url.replace('.gov.', '.gov.example.').replace('.europa.eu/', '.europa.eu.example/')))
}
const invalid = [
  { questions:[{...barrel.questions[0],guide:{path:'//example.org',zh:'invalid'}}] },
  { questions:[{...barrel.questions[0],evidence:'wrong'}] },
  { questions:[barrel.questions[0],barrel.questions[0]] },
  { product:'Copper' }, { sources:[{...barrel.sources[0],url:'https://www.om.nl.example.org/'}] },
  { sources:barrel.sources.map(s=>({...s,date:'2025-02-31'})) },
  { facts:barrel.facts.map(f=>({...f,ref:'missing'})) }, { facts:[barrel.facts[0],barrel.facts[0]] },
  { facts:barrel.facts.map(f=>({...f,locator:''})) }, {stage:'Unknown'},
]
for (const change of invalid) assert.throws(()=>validateCases([{...barrel,...change}]))
assert.throws(()=>validateCases([barrel,barrel]))
assert.throws(()=>validateCases([barrel,{...barrel,event:'copy',path:'other'}]))
const row = {title:'Sanctions on oil tankers',link:'/government/news/oil-test',public_timestamp:'2025-02-01T00:00:00Z'}
assert.equal(ukLeads({results:[row,{...row,title:'New train service'},{...row,link:'//example.org/test'}]}).length,1)
assert.throws(()=>ukLeads({results:[]}))
assert.throws(()=>courtLead('<xml/>',barrel.sources[1].url))
assert.equal(digest({a:2,b:1}),digest({b:1,a:2}))
console.log('PASS source validation, energy scope, evidence mapping, appeal and mixed verdict')

if (process.argv[2] === '--postgres') {
  const target = new URL(process.env.DATABASE_URL)
  assert.ok(['127.0.0.1','localhost'].includes(target.hostname) && /^\/eti_\w*(test|audit)\w*$/.test(target.pathname) && !target.search)
  const client = new pg.Client({connectionString:target.href})
  await client.connect()
  const prefix = 'qa-'+randomUUID()
  const trials = items.map(i=>({...i,tags:[...i.tags,prefix],event:prefix+'-'+i.event,path:prefix+'-'+i.path}))
  const trial = trials.find(x=>x.event.endsWith(barrel.event))
  const args = ['local-test','Automated test only']
  const inspect = async () => (await client.query('SELECT * FROM seo_content WHERE slug=$1',[trial.path])).rows[0]
  const tx = fn=>transact(client,fn)
  try {
    // Local test inventory pinned to the fixture. This must also work on a database with no live feed history.
    await client.query('CREATE TEMP TABLE case_register_versions (LIKE public.case_register_versions INCLUDING ALL)')
    const records=items.flatMap(i=>i.sources.filter(s=>s.key).map(s=>({...s,title:i.title})))
    await client.query(`INSERT INTO case_register_versions(url,record_key,title,source_date,fingerprint,present)
      SELECT url,key,title,date,fingerprint,true FROM jsonb_to_recordset($1::jsonb)
        AS x(url text,key text,title text,date date,fingerprint text)`,[JSON.stringify(records)])
    // Exercise failure paths in a rollback-only transaction, including source drift.
    await client.query('BEGIN')
    try {
      const lead = {url:trial.sources[1].url,title:'Test record',date:'2026-03-13',fingerprint:digest(prefix)}
      await observe(client,[lead])
      assert.equal((await observe(client,[lead])).added,0)
      const [old] = await stage(client,[trial])
      assert.equal((await stage(client,[trial]))[0].digest,old.digest)
      assert.equal(await inspect(),undefined)
      assert.equal((await observe(client,[{...lead,fingerprint:digest(prefix+'change')}])).changed,1)
      assert.ok((await queue(client)).revisions.find(x=>x.event_key===trial.event).source_changed)
      await assert.rejects(decide(client,'publish',trial.event,old.digest,...args),/Source changed/)
      const [rev] = await stage(client,[trial])
      await assert.rejects(decide(client,'publish',trial.event,old.digest,...args),/stale/)
      await assert.rejects(decide(client,'publish',trial.event,rev.digest,'',''),/Reviewer/)
      const [reopened] = await stage(client,[{...trial,title:trial.title+' revision'}])
      assert.equal((await stage(client,[trial]))[0].state,'pending')
      await assert.rejects(decide(client,'publish',trial.event,reopened.digest,...args),/stale/)
      await decide(client,'publish',trial.event,rev.digest,...args)
      const first = await inspect()
      assert.equal(first.verified_facts[1].source_index,1)
      assert.equal(first.published,true)
      const [fix] = await stage(client,[{...trial,title:trial.title+' amended'}])
      assert.equal((await inspect()).title,trial.title)
      await decide(client,'publish',trial.event,fix.digest,...args)
      assert.equal((await inspect()).id,first.id)
      assert.equal((await inspect()).title,trial.title+' amended')
      await decide(client,'withdraw',trial.event,fix.digest,...args)
      assert.equal((await inspect()).published,false)
      const [next] = await stage(client,[{...trial,title:trial.title+' rejected'}])
      await decide(client,'reject',trial.event,next.digest,...args)
      assert.equal((await stage(client,[{...trial,title:trial.title+' rejected'}]))[0].state,'rejected')
      await assert.rejects(decide(client,'publish',trial.event,next.digest,...args),/stale/)
      await assert.rejects(stage(client,[{...trial,path:trial.path+'-moved'}]),/immutable/)
    } finally { await client.query('ROLLBACK') }
    assert.equal(await inspect(),undefined)
    console.log('PASS PostgreSQL dedup, source change, digest, correction, rejection, withdrawal and rollback')
    if (process.env.ETI_TEST_BASE_URL) {
      const base = new URL(process.env.ETI_TEST_BASE_URL)
      assert.ok(['127.0.0.1','localhost'].includes(base.hostname))
      const get = async(path,status=200)=>{
        const r = await fetch(new URL(path,base),{redirect:'error'})
        assert.equal(r.status,status,path)
        return load(await r.text())
      }
      const route='/case/'+trial.path
      const pending = await tx(()=>stage(client,trials))
      await get(route,404)
      const pendingGuide=await get('/guides/fake-proof-of-product')
      assert.equal(pendingGuide('#case-examples a[href^="'+route+'#"]').length,0)
      await tx(async()=>{
        for (const rev of pending) await decide(client,'publish',rev.event,rev.digest,...args)
      })
      for (const i of trials) {
        const $ = await get('/case/'+i.path)
        assert.equal($('h1').first().text(),i.title)
        assert.equal($('li[id^="fact-"] a').length,i.facts.length)
        i.facts.forEach((fact,j)=>{
          const a = $('#fact-'+(j+1)+' a')
          assert.equal(a.attr('href'),i.sources.find(s=>s.id===fact.ref).url)
          assert.ok(a.text().includes(fact.locator))
        })
        assert.ok($('body').text().includes(i.check))
        const article = JSON.parse($('script[type="application/ld+json"]').first().text())
        assert.equal(article.hasPart.length,i.questions.length)
        i.questions.forEach((q,j)=>{
          const panel = $('#question-'+(j+1))
          const n = i.facts.findIndex(f=>f.id===q.evidence)+1
          if(q.guide)assert.equal($('section[aria-label="Related verification guides"] a[href="'+q.guide.path+'"]').length,1)
          assert.ok(panel.text().includes(q.answer))
          assert.equal(panel.find('a').attr('href'),'#fact-'+n)
          assert.equal(article.hasPart[j].acceptedAnswer.text,q.answer)
          const indexes = [n,...(q.support||[]).map(id=>i.facts.findIndex(f=>f.id===id)+1)]
          assert.deepEqual(panel.find('a').toArray().map(a=>$(a).attr('href')),indexes.map(k=>'#fact-'+k))
          const links = [...new Set(indexes.map(k=>$('#fact-'+k+' a').attr('href')))]
          assert.deepEqual(article.hasPart[j].acceptedAnswer.citation,links.length===1 ? links[0] : links)
        })
        assert.deepEqual(JSON.parse($('script[type="application/ld+json"]').first().text()).citation,i.sources.map(s=>s.url))
        const alternatives = i.sources.filter(s=>new URL(s.url).hostname==='uitspraken.rechtspraak.nl')
          .map(s=>'https://data.rechtspraak.nl/uitspraken/content?id='+new URL(s.url).searchParams.get('id'))
        assert.deepEqual($('a[type="application/xml"]').toArray().map(a=>$(a).attr('href')),alternatives)
      }
      const examples=trials.flatMap(i=>i.questions.flatMap((q,n)=>q.guide?[{
        path:q.guide.path, href:'/case/'+i.path+'#question-'+(n+1), en:q.question, zh:q.guide.zh
      }]:[]))
      const guidePaths=[...new Set(examples.map(x=>x.path))]
      assert.equal(guidePaths.length,14)
      for(const path of guidePaths) {
        for(const [prefix,lang] of [['','en'],['/zh','zh']]) {
          const guide=await get(prefix+path)
          const links=guide('#case-examples a[href^="/case/"]')
          const expected=examples.filter(x=>x.path===path)
          assert.equal(links.length,Math.min(2,expected.length),path)
          for(const a of links.toArray()) {
            const row=expected.find(x=>x.href===guide(a).attr('href'))
            assert.ok(row,prefix+path+' '+guide(a).attr('href'))
            assert.equal(guide(a).text().trim(),row[lang],row.href)
            const card=guide(a).closest('div')
            const item=trials.find(t=>row.href.startsWith('/case/'+t.path+'#'))
            const q=item.questions.find(x=>x.question===row.en)
            assert.equal(card.find('p[lang="en"]').text(),q.answer)
            const records=[q.evidence,...(q.support||[])].map(id=>item.sources.find(s=>s.id===item.facts.find(f=>f.id===id).ref))
            const evidence=[...new Set(records.map(r=>new URL(r.url).href))]
            assert.deepEqual(card.find('a[href^="https://"]:not([type="application/xml"])').toArray().map(x=>guide(x).attr('href')),evidence)
            const schema=JSON.parse(guide('main script[type="application/ld+json"]').text())
            for (const src of evidence) assert.ok(schema.citation.includes(src),row.href)
          }
        }
      }
      console.log('PASS localized guide examples, approved revision and exact answer anchors')
      const index=await get('/case')
      const picks=index('section[aria-label="Energy trade questions"] a[href*="#question-1"]')
      assert.equal(picks.length,6)
      for (const anchor of picks.toArray()) {
        const href=index(anchor).attr('href')
        const page=await get(href.split('#')[0])
        assert.ok(page('#question-1').text().includes(index(anchor).text()))
      }
      const sitemap=await get('/sitemaps/case-1.xml')
      const mapped=new Set(sitemap('loc').toArray().map(el=>new URL(sitemap(el).text()).pathname))
      for (const item of trials) assert.ok(mapped.has('/case/'+item.path))
      console.log('PASS public question shortcuts and case sitemap')
      // The dedicated tag isolates these records from other local cases.
      const paths = new Set()
      let path = '/case?risk_type='+prefix+'&order=year&dir=DESC'
      assert.ok(trials.length>20, 'Need enough events to cross the 20-record boundary')
      for (let page=1; paths.size<trials.length; page++) {
        const $ = await get(path)
        const cards = $('article')
        assert.ok($('nav[aria-label="Case pages"] a').length<=7)
        assert.equal($('nav[aria-label="Case pages"] a[aria-current=page]').text().trim(),String(page))
        assert.equal(cards.length,Math.min(20,trials.length-paths.size))
        for (const card of cards) {
          const href = $(card).find('a').first().attr('href')
          assert.ok(!paths.has(href))
          paths.add(href)
          const trialItem = trials.find(t=>'/case/'+t.path===href)
          assert.ok(trialItem)
          assert.equal($(card).find('a[href*="#question-"]').length,trialItem.questions.length)
        }
        if (paths.size<trials.length) {
          path = $('a').filter((_,a)=>$(a).text().trim()===String(page+1)).attr('href')
          assert.ok(path?.startsWith('/case?'))
          const q = new URL(path,base).searchParams
          assert.equal(q.get('risk_type'),prefix)
          assert.equal(q.get('page'),String(page+1))
        }
      }
      console.log('PASS filtered pagination and question links for',paths.size,'events')
      const vessel=trials.find(t=>t.event.includes('-uk-ship-'))
      const permit=trials.find(t=>t.event.includes('-us-doe-gas-'))
      const search=async(q,group)=>get('/case?'+new URLSearchParams({q,group,risk_type:prefix}))
      const defaultOptions=await get('/case?'+new URLSearchParams({
        q:'IMO'+vessel.sources[0].key,group:'ships',dir:'DESC',risk_type:'',year:'',order:'year'
      }))
      assert.equal(defaultOptions('a[href="/case/'+vessel.path+'"]').length,1)
      const hull=await search('IMO'+vessel.sources[0].key,'ships')
      assert.equal(hull('article').length,1)
      assert.match(hull('body').text(),/1 matching record containing/)
      assert.equal(hull('article a').first().attr('href'),'/case/'+vessel.path)
      assert.equal(hull('input[name=q]').val(),'IMO'+vessel.sources[0].key)
      assert.equal((await search(vessel.sources[0].key,'gas'))('article').length,0)
      const docket=permit.facts.find(f=>f.id.endsWith('-holder')).fact.match(/docket (\d+-\d+-[A-Z]+)/)[1]
      const filing=await search(docket.toLowerCase(),'gas')
      assert.equal(filing('article a').first().attr('href'),'/case/'+permit.path)
      const decisions=await search('KGTA','decisions')
      assert.ok(decisions('article a').first().attr('href').includes('kgta'))
      assert.equal((await search("%' OR true --",'decisions'))('article').length,0)
      const results=await search('tanker','ships')
      assert.equal(results('article').length,20)
      const next=new URL(results('a').filter((_,a)=>results(a).text().trim()==='2').attr('href'),base)
      assert.equal(next.searchParams.get('q'),'tanker')
      assert.equal(next.searchParams.get('group'),'ships')
      assert.equal(next.searchParams.get('risk_type'),prefix)
      assert.equal((await get(next))('article').length,20)
      console.log('PASS literal case search, IMO, company, docket, group and filtered links')
      const list = await get('/case?risk_type=Tank+storage&year=2026')
      assert.equal(list('a[href="'+route+'"]').length,1)
      assert.equal(list('a[href="'+route+'#question-2"]').length,1)
      assert.ok(list('select[name=year] option').text().includes('2026'))
      assert.equal(list('a[href="/case/'+trials[1].path+'"]').length,0)
      await tx(()=>decide(client,'withdraw',trial.event,pending.find(r=>r.event===trial.event).digest,...args))
      await get(route,404)
      const withdrawnGuide=await get('/zh/check/tank-storage-blacklist')
      assert.equal(withdrawnGuide('#case-examples a[href^="'+route+'#"]').length,0)
      const afterWithdrawal=await get('/sitemaps/case-1.xml')
      assert.ok(!afterWithdrawal('loc').toArray().some(el=>new URL(afterWithdrawal(el).text()).pathname===route))
      const afterIndex=await get('/case')
      assert.equal(afterIndex('a[href="'+route+'#question-1"]').length,0)
      console.log('PASS application case pages, source links, Article citations, year/risk filter and withdrawal')
    }
  } finally {
    await tx(async()=>{
      const keys=trials.map(t=>t.event)
      await client.query('DELETE FROM case_revisions WHERE event_key=ANY($1)',[keys])
      const removed=await client.query('DELETE FROM case_events WHERE event_key=ANY($1) RETURNING page_id',[keys])
      await client.query('DELETE FROM seo_content WHERE id=ANY($1) AND slug=ANY($2)',[removed.rows.map(r=>r.page_id),trials.map(t=>t.path)])
    })
    await client.end()
  }
}
