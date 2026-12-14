import { UK_SHIPS, CANADA_SHIPS, US_TANKERS } from './energy-endpoints.mjs'
import { createHash } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { load } from 'cheerio'

function requireValue(condition, message) {
  if (!condition) throw new Error(message)
}

function canonical(x) {
  if (Array.isArray(x)) return x.map(canonical)
  if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])]))
  return x
}

export const digest = item => createHash('sha256').update(JSON.stringify(canonical(item))).digest('hex')
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const text = (s, min = 1) => typeof s === 'string' && s.trim().length >= min && s.length <= 1200
export function validDate(date) {
  return /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().slice(0, 10) === date && Date.parse(date) <= Date.now()
}

const publishers = [
  [/^https:\/\/www\.cpib\.gov\.sg\/press-room\/[a-z0-9-]+\/$/, 'Singapore CPIB'],
  [/^https:\/\/www\.govinfo\.gov\/content\/pkg\/USCOURTS-ca3-24-02111\/pdf\/USCOURTS-ca3-24-02111-0\.pdf$/, 'US Court of Appeals, Third Circuit'],
  [/^https:\/\/www\.energy\.gov\/sites\/(?:prod|default)\/files\/(?:19|20)\d{2}(?:-|\/)\d{2}\/(?:f\d+\/)?[\w.,()&%+-]+\.pdf$/i, 'US Department of Energy'],
  [/^https:\/\/www\.epa\.gov\/(?:sites\/default\/files\/\d{4}-\d{2}\/documents|system\/files\/documents\/\d{4}-\d{2})\/[\w.-]+\.pdf$/i, 'US EPA'],

  [/^https:\/\/www\.cftc\.gov\/PressRoom\/PressReleases\/\d{4,5}-\d{2}$/, 'US CFTC'],
  [/^https:\/\/www\.justice\.gov\/archives\/opa\/pr\/[a-z0-9-]+$/, 'US DOJ archive'],
  [/^https:\/\/www\.justice\.gov\/archive\/usao\/fls\/PressReleases\/2011\/111028-01\.html$/, 'US DOJ archive'],
  [/^https:\/\/www\.eppo\.europa\.eu\/media\/news\/[a-z0-9-]+-\d{4}-\d{2}-\d{2}_en$/, 'European Public Prosecutor’s Office'],
  [/^https:\/\/www\.pib\.gov\.in\/PressReleasePage\.aspx\?PRID=[0-9]+$/, 'Press Information Bureau, India'],
  [/^https:\/\/www\.customs\.gov\.hk\/en\/customs-announcement\/press-release\/index_id_\d+\.html$/, 'Hong Kong Customs'],
  [/^https:\/\/www\.gov\.uk\/government\/news\/[a-z0-9-]+$/, 'GOV.UK'],
  [/^https:\/\/www\.om\.nl\/actueel\/nieuws\/\d{4}\/\d\d\/\d\d\/[a-z0-9-]+(?:\.[a-z0-9-]+)*$/, 'Dutch Public Prosecution Service'],
  [/^https:\/\/uitspraken\.rechtspraak\.nl\/details\?id=ECLI:NL:[A-Z0-9]+:\d{4}:\d+$/, 'Rechtspraak'],
  [/^https:\/\/www\.elitigation\.sg\/gd\/(?:s|sic)\/\d{4}_SG[A-Z]+_\d+$/, 'Singapore Courts'],
  [/^https:\/\/www\.justice\.gov\/(?:usao-[a-z]+|opa)\/pr\/[a-z0-9-]+$/, 'US DOJ'],
]
const registers = new Map([[UK_SHIPS, 'UK FCDO'], [CANADA_SHIPS, 'Global Affairs Canada'], [US_TANKERS, 'US Treasury']])
export const publisher = url => registers.get(url) ?? ( typeof url === 'string' && !/\s/.test(url) && publishers.find(([pattern]) => pattern.test(url))?.[1])

export function validateCases(items) {
  requireValue(Array.isArray(items) && items.length > 0, 'Empty batch')
  const keys = new Set(), slugs = new Set(), evidence = new Set()
  for (const item of items) {
    const { event, path, product, stage, sources, facts, tags, entities } = item
    requireValue([event, path].every(s => text(s) && slug.test(s)) && !keys.has(event) && !slugs.has(path), 'Invalid or repeated event/slug')
    keys.add(event)
    slugs.add(path)
    requireValue(['Crude oil','Gasoil','Biodiesel','Petroleum','Jet fuel','LNG','LPG','Natural gas','Gasoline','Fuel oil','Diesel'].includes(product), 'Unsupported energy product')
    requireValue(['Mixed verdict','Criminal appeal','Civil appeal','Civil complaint','Sentencing','Sanctions announcement',
      'Guilty plea','Criminal charges','Investigation','Customs seizure','Forfeiture review',
      'Civil judgment','Criminal judgment','Customs appeal','Interim civil ruling',
      'Sentence enforcement','Regulatory settlement','Corporate agreement','Mixed proceedings','Ship specification','Trade authorization','Authorization change'].includes(stage), 'Missing legal stage')
    requireValue(text(item.region) && text(item.title, 16) && text(item.summary, 35) && text(item.check, 35), 'Incomplete case ' + event)
    for (const fields of [tags, entities]) requireValue(Array.isArray(fields) && fields.every(x => text(x)) && new Set(fields).size === fields.length, 'Invalid tags or entities')
    requireValue(tags.length && Array.isArray(sources) && sources.length, 'Missing sources or tags')
    const urls = new Set(), refs = new Set()
    for (const s of sources) {
      requireValue(publisher(s.url) && !urls.has(s.url) && validDate(s.date) && text(s.id) && slug.test(s.id) && !refs.has(s.id), 'Invalid official source ' + event)
      if (s.url.startsWith('https://www.eppo.europa.eu/')) {
        requireValue(s.url.endsWith('-' + s.date + '_en'), 'EPPO date mismatch ' + event)
      }
      if (publisher(s.url) === 'Rechtspraak') {
        requireValue(s.url.split(':').at(-2) === s.date.slice(0,4), 'Dutch judgment year mismatch ' + event)
      }
      if (registers.has(s.url)) requireValue(/^[1-9]\d{6}$/.test(s.key) && /^[a-f0-9]{64}$/.test(s.fingerprint), 'Missing register record or fingerprint')
      else requireValue(s.key === undefined, 'Unexpected record key')
      if (['US Department of Energy','US EPA'].includes(publisher(s.url)))
        requireValue(/^[a-f0-9]{64}$/.test(s.sha256),'Missing original PDF hash')
      if(s.docket!==undefined || s.replacement!==undefined) {
        const docket=/^\d\d-\d{1,3}-(?:NG|LNG|CNG)$/
        requireValue(publisher(s.url)==='US Department of Energy' && docket.test(s.docket) &&
          (s.replacement===undefined || (/^\d{4}$/.test(s.replacement?.number) && docket.test(s.replacement?.docket))),
          'Invalid US gas docket '+event)
      }
      urls.add(s.url)
      refs.add(s.id)
    }
    requireValue(Array.isArray(facts) && facts.length >= 2, 'Need at least two sourced facts')
    const claims = new Set(), factIds = new Set()
    for (const f of facts) {
      const claim = String(f.fact).trim().toLowerCase()
      requireValue(text(f.fact, 20) && !claims.has(claim) && refs.has(f.ref) && text(f.locator, 3), 'Invalid claim or reference ' + event)
      requireValue(text(f.id) && slug.test(f.id) && !factIds.has(f.id), 'Invalid fact id')
      factIds.add(f.id)
      claims.add(claim)
    }
    requireValue(new Set(facts.map(f => f.ref)).size === refs.size, 'Uncited source')
    // A grade in a reader's question is not evidence about the actual cargo.
    for (const [tag, pattern] of [['EN590', /\bEN\s?590\b/i], ['Jet A-1', /\bJet\s?A-?1\b/i], ['SGS reports', /\bSGS\b/i]]) {
      if (tags.includes(tag)) requireValue(facts.some(f => pattern.test(f.fact)), 'Unsupported evidence tag ' + tag)
    }
    if (item.occurred) requireValue(validDate(item.occurred) && sources.some(s=>s.date>=item.occurred), 'Invalid event date')
    const questions = new Set()
    requireValue(Array.isArray(item.questions) && item.questions.length > 0, 'Missing questions')
    for (const q of item.questions) {
      requireValue(text(q.question, 12) && text(q.answer, 30) && factIds.has(q.evidence), 'Invalid question or missing evidence')
      if (q.support !== undefined) requireValue(Array.isArray(q.support) && q.support.length>0 && q.support.every(id=>factIds.has(id)) && new Set([q.evidence,...q.support]).size===1+q.support.length, 'Invalid supporting evidence')
      if (q.guide!==undefined) {
        requireValue(typeof q.guide?.path==='string' && /^\/(?:guides|check)\/[a-z0-9-]+$/.test(q.guide.path) &&
          text(q.guide.zh,5) && /[\u3400-\u9fff]/.test(q.guide.zh),'Invalid related guide')
      }
      const normalized = q.question.trim().toLowerCase()
      requireValue(!questions.has(normalized), 'Duplicate question')
      questions.add(normalized)
    }
    const signature = digest([...claims].sort())
    requireValue(!evidence.has(signature), 'Repeated fact set')
    evidence.add(signature)
  }
  return items
}

export async function download(url, cap = 3_000_000) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(cap > 3_000_000 ? 60000 : 15000),
    headers: { 'User-Agent': 'ETI-CaseReview/1.0 (+https://etiverify.com)' } })
  requireValue(response.ok, 'Source HTTP ' + response.status)
  const chunks = []
  let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.length
    requireValue(bytes <= cap, 'Source too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export function ukLeads(response) {
  requireValue(Array.isArray(response.results) && response.results.length, 'Unexpected GOV.UK response')
  const leads = []
  for (const row of response.results) {
    const url = 'https://www.gov.uk' + row.link
    const date = row.public_timestamp?.slice(0, 10)
    requireValue(text(row.title) && validDate(date) && typeof row.link === 'string', 'Invalid GOV.UK record')
    if (publisher(url) !== 'GOV.UK') continue
    const haystack = row.title + ' ' + (row.description || '')
    if (!/\b(oil|tanker[s]?|gas|lng|diesel|fuel|petroleum|shadow fleet)\b/i.test(haystack)
      || !/sanction|shadow fleet|fraud|smuggl|falsif|forger|seiz|evasi/i.test(haystack)) continue
    leads.push({ url, title: row.title, date, fingerprint: digest([row.title, row.description, row.public_timestamp]) })
  }
  return leads
}

export function courtLead(xml, url) {
  const id = new URL(url).searchParams.get('id')
  const $ = load(xml, { xml: true })
  const title = id + ' · Rechtspraak'
  const date = $('dcterms\\:date').first().text().trim()
  const body = $('uitspraak').text().replace(/\s+/g, ' ').trim()
  requireValue($('dcterms\\:identifier').first().text().trim() === id && validDate(date)
    && body.length > 100 && /olie|oil|diesel|kerosine|\bEN\s?590\b/i.test(body), 'Invalid Dutch judgment ' + id)
  return { url, title, date, fingerprint: digest([title, date, body]) }
}

// Fixed endpoints only. No crawling links supplied by the feed.
export async function discover(items) {
  const leads = new Map()
  for (const q of ['shadow fleet', 'oil sanctions', 'fuel fraud']) {
    const params = new URLSearchParams({ q, filter_format: 'press_release', fields: 'title,link,description,public_timestamp', count: '100' })
    const rows = ukLeads(JSON.parse(await download('https://www.gov.uk/api/search.json?' + params)))
    for (const row of rows) leads.set(row.url, row)
    await pause(600)
  }
  requireValue(leads.size, 'No relevant UK records, inspect response before saving')
  for (const {url} of items.flatMap(item => item.sources)) {
    if (publisher(url) !== 'Rechtspraak' || leads.has(url)) continue
    const id = new URL(url).searchParams.get('id')
    const xml = await download('https://data.rechtspraak.nl/uitspraken/content?id=' + id)
    leads.set(url, courtLead(xml, url))
    await pause(600)
  }
  return [...leads.values()]
}
