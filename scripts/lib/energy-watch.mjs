import { singaporePress, euPress, dutchPress } from './energy-news.mjs'
import { load } from 'cheerio'
import { setTimeout as wait } from 'node:timers/promises'
import { digest, download, publisher, validDate, courtLead, ukLeads } from './energy-sources.mjs'
import { CANADA_SHIPS, UK_SHIPS, US_TANKERS, EPA_FUELS, DOE, doeIndex } from './energy-endpoints.mjs'
import { canadianShips, ukShips, treasuryShips } from './energy-registers.mjs'
import { observe, transact } from './energy-review.mjs'

const text = s => s.replace(/\s+/g,' ').trim()
const day = (date = new Date()) => date.toISOString().slice(0,10)
const assert = (ok,message) => { if (!ok) throw Error(message) }
const dedup = rows => [...new Map(rows.map(r=>[r.url,r])).values()]

export function authorizationLeads(html,year) {
  const $ = load(html)
  const rows = []
  for (const tr of $('tr').toArray()) {
    const row = $(tr).find('th,td').toArray().map(el=>text($(el).text()))
    const [order,docket,when,holder,description] = row
    const href = $(tr).find('a[href]').first().attr('href')
    if (!href || !holder || !/natural gas|LNG|CNG|vacat/i.test(description)) continue
    const url = new URL(href,DOE).href
    if (publisher(url) !== 'US Department of Energy') continue
    const m = when.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
    if (!m || Number(m[3]) !== year || !/\d/.test(docket)) continue
    const date = m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0')
    if (validDate(date)) rows.push({url,title:holder+' · '+order+' · '+docket,date,fingerprint:digest(row)})
  }
  return dedup(rows)
}

// Follow only year indexes on the specified EPA host. PDF links are observations, never crawl targets.
export function settlementIndexes(html) {
  const $ = load(html)
  const years = new Map()
  for (const el of $('a[href]').toArray()) {
    const url = new URL($(el).attr('href'), EPA_FUELS)
    const m = url.pathname.match(/^\/enforcement\/(20\d\d)-caa-fuels-administrative-settlements?$/)
    if (url.origin === 'https://www.epa.gov' && m && !url.username && !url.password) {
      years.set(Number(m[1]),url.origin+url.pathname)
    }
  }
  return [...years].sort(([a],[b])=>b-a).slice(0,2)
}

export function settlementLeads(html,year) {
  const $ = load(html)
  const rows = []
  for (const el of $('a[href]').toArray()) {
    const url = new URL($(el).attr('href'), EPA_FUELS).href
    if (publisher(url)!=='US EPA') continue
    const title = text($(el).text()).replace(/\s*\(pdf\)$/i,'')
    const record = text($(el).parent().text())
    const when = record.match(/[A-Z][a-z]+ \d{1,2}, \d{4}/)?.[0]
    // Some EPA indexes list only a year. Never invent a settlement date for a lead.
    const indexed = $('meta[property="article:modified_time"]').attr('content')?.slice(0,10)
    const date = when ? day(new Date(when+' UTC')) : indexed
    if (title && validDate(date) && (!when || date.startsWith(year+'-'))) {
      rows.push({url,date,title:when ? title : title+' (index update only)',fingerprint:digest(record)})
    }
  }
  return dedup(rows)
}

export function watchFeeds(items, get=download, now=new Date(), pause=wait) {
  const year = now.getUTCFullYear()
  return [
    {name:'sg-bunkers',read:async()=>singaporePress(await get('https://www.cpib.gov.sg/press-room/'))},
    {name:'eu-prosecutions',read:async()=>euPress(await get('https://www.eppo.europa.eu/media/news_en'))},
    {name:'uk-news',read:async()=>{
      const rows = []
      for (const q of ['shadow fleet','oil sanctions','fuel fraud','diesel fraud','oil smuggling','tanker sanctions']) {
        const params = new URLSearchParams({q,filter_format:'press_release',fields:'title,link,description,public_timestamp',count:'100'})
        rows.push(...ukLeads(JSON.parse(await get('https://www.gov.uk/api/search.json?'+params))))
        await pause(800)
      }
      return dedup(rows)
    }},
    {name:'nl-prosecutions',read:async()=>dutchPress(await get('https://www.om.nl/sitemap/1.xml'))},
    {name:'nl-decisions',read:async()=>{
      const rows = []
      const sources=dedup(items.flatMap(i=>i.sources).filter(s=>publisher(s.url)==='Rechtspraak'))
      for (const {url} of sources) {
        const id = new URL(url).searchParams.get('id')
        rows.push(courtLead(await get('https://data.rechtspraak.nl/uitspraken/content?id='+id),url))
        await pause(800)
      }
      return rows
    }},
    {name:'us-fuel-settlements',read:async()=>{
      const indexes = settlementIndexes(await get(EPA_FUELS))
      assert(indexes.length,'No EPA fuel settlement index')
      const rows=[]
      for (const [y,url] of indexes) {
        await pause(1600)
        const slice = settlementLeads(await get(url),y)
        assert(slice.length,'No dated EPA records for '+y)
        rows.push(...slice)
      }
      return dedup(rows)
    }},
    ...[year-1,year].map(y=>({name:'us-gas-'+y,read:async()=>{
      await pause(1600)
      return authorizationLeads(await get(doeIndex(y)),y)
    }})),
    {name:'uk-ships',register:UK_SHIPS,read:async()=>ukShips(await get(UK_SHIPS,48_000_000))},
    {name:'ca-ships',register:CANADA_SHIPS,read:async()=>canadianShips(await get(CANADA_SHIPS,8_000_000))},
    {name:'us-tankers-2025-01',register:US_TANKERS,read:async()=>treasuryShips(await get(US_TANKERS))},
  ]
}

async function saveRegister(db,url,rows) {
  const prior = (await db.query(`SELECT DISTINCT ON(record_key) record_key AS key, fingerprint,
      present, title, source_date::text FROM case_register_versions
      WHERE url=$1 ORDER BY record_key,last_seen DESC`,[url])).rows
  const current = new Map(rows.map(r=>[r.key,r]))
  assert(current.size === rows.length && rows.every(r=>r.url===url),'Inconsistent feed keys')
  const date = rows[0].date
  assert(rows.every(r=>r.date===date) && prior.every(r=>r.source_date<=date),'Register date rollback')
  const absent = prior.filter(r=>r.present && !current.has(r.key))
  // A large unexplained fall is a reason to review the feed, not evidence of a mass delisting.
  assert(absent.length<=Math.max(1,Math.floor(prior.filter(r=>r.present).length*0.05)),'Abnormal register removals')
  const known = new Map(prior.map(r=>[r.key,r]))
  const write = rows.map(({key,title,fingerprint})=>({key,title,fingerprint,present:true}))
  for (const r of absent) write.push({key:r.key,title:r.title,fingerprint:digest([url,r.key,'absent']),present:false})
  await db.query(`INSERT INTO case_register_versions(url,record_key,title,source_date,fingerprint,present,last_seen)
      SELECT $1,x.key,x.title,$2,x.fingerprint,x.present,clock_timestamp()
      FROM jsonb_to_recordset($3::jsonb) AS x(key text,title text,fingerprint text,present boolean)
      ON CONFLICT (url,record_key,fingerprint) DO UPDATE
      SET last_seen=EXCLUDED.last_seen,source_date=EXCLUDED.source_date`,[url,date,JSON.stringify(write)])
  return {seen:rows.length,added:rows.filter(r=>!known.has(r.key)).length,
    changed:rows.filter(r=>known.has(r.key)&&known.get(r.key).fingerprint!==r.fingerprint).length,missing:absent.length}
}

export async function searchDaily(db, feeds) {
  const lock = await db.query('SELECT pg_try_advisory_lock(402673) AS acquired')
  assert(lock.rows[0].acquired,'Case search already running')
  const results = []
  try {
    for (const feed of feeds) {
      try {
        // Do not hold a database transaction or the editorial lock over a network call.
        const response = await feed.read()
        const indexed = !Array.isArray(response)
        const rows = indexed ? response.rows : response
        const examined = indexed ? response.examined : rows.length
        assert(Number.isInteger(examined) && examined>=rows.length && examined>0 && (!feed.register||!indexed) && rows.every(r=>publisher(r.url)&&r.title&&validDate(r.date)&&/^[a-f0-9]{64}$/.test(r.fingerprint)),'Empty or invalid response')
        const date = indexed ? response.date : rows.map(r=>r.date).sort().at(-1)
        assert(validDate(date) && rows.every(r=>r.date<=date),'Invalid source date')
        const result = await transact(db,async()=>{
          const last = (await db.query('SELECT seen,source_date::text FROM case_search_runs WHERE feed=$1 AND ok ORDER BY id DESC LIMIT 1',[feed.name])).rows[0]
          if (last && !feed.register) {
            assert(examined>=last.seen*0.7,'Unexpected fall in index size')
            assert(date>=last.source_date,'Latest record date moved backwards')
          }
          const counts = feed.register ? await saveRegister(db,feed.register,rows) : await observe(db,rows)
          await db.query(`INSERT INTO case_search_runs(feed,ok,seen,added,changed,missing,source_date)
            VALUES ($1,true,$2,$3,$4,$5,$6)`,[feed.name,examined,counts.added,counts.changed,counts.missing||0,date])
          return {feed:feed.name,ok:true,date,...counts,seen:examined,matched:rows.length}
        })
        results.push(result)
      } catch(error) {
        const message = String(error.message).slice(0,300)
        await db.query('INSERT INTO case_search_runs(feed,ok,error_message) VALUES ($1,false,$2)',[feed.name,message])
        results.push({feed:feed.name,ok:false,error:message})
      }
    }
  } finally {
    await db.query('SELECT pg_advisory_unlock(402673)')
  }
  return results
}

export async function searchStatus(db) {
  return (await db.query(`SELECT DISTINCT ON (feed) feed,ok,finished_at,seen,added,changed,missing,error_message,
    max(finished_at) FILTER (WHERE ok) OVER (PARTITION BY feed) AS last_success,
    max(source_date) FILTER (WHERE ok) OVER (PARTITION BY feed) AS latest_source_date
    FROM case_search_runs ORDER BY feed,id DESC`)).rows
}

export function feedHealth(history,expected,now=new Date()) {
  const byName=new Map(history.map(row=>[row.feed,row]))
  return expected.map(feed=>{
    const row=byName.get(feed)
    // The check ran recently even if an archival source is old. Never forward-date the source.
    const age=row?.last_success ? now.getTime()-new Date(row.last_success).getTime() : Infinity
    const state=!row?'never':!row.ok?'failed':age>36*3600000?'overdue':'ok'
    return {feed,...row,state}
  })
}
