import { load } from 'cheerio'
import { createHash } from 'node:crypto'

// ── Normalization (mirrors normalize.ts) ─────────────────────────────────────

const LEGAL_SUFFIXES =
  /\b(sa|sarl|sas|srl|spa|sl|sc|se|sk|ltd|limited|inc|incorporated|corp|corporation|co|company|bv|nv|gmbh|ag|kg|ug|kgaa|pte|fze|fzco|fzc|llc|llp|lp|lllp|plc|as|asa|ab|oy|oyj|aps|sdn|bhd|pvt|jsc|ojsc|ooo|zao|pjsc|kft|nyrt|bt|ev|ek|hb|kb|nb|mb)\b\.?/gi

const GENERIC_WORDS =
  /\b(energy|trading|marine|maritime|shipping|petroleum|oil|gas|lng|lpg|commodities|cargo|logistics|services|solutions|resources|group|holdings|holding|international|management|investment|investments|capital|finance|financial|partners|partnership|ventures|venture|enterprise|enterprises)\b/gi

function normalizeEntityName(text, stripGeneric = false) {
  let s = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(LEGAL_SUFFIXES, ' ')
  if (stripGeneric) s = s.replace(GENERIC_WORDS, ' ')
  return s
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// ── HTTP fetch ────────────────────────────────────────────────────────────────

async function fetchHtml(url) {
  // Retry transport failures and transient upstream errors only. Parse and
  // replacement checks remain atomic, even if the directory fetch fails.
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'EnergyTradeInspection/1.0 (compliance@energytradeinspection.com)', Accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(20_000),
      })
      if (!res.ok) {
        await res.body?.cancel()
        const error = new Error(`HTTP ${res.status} fetching ${url}`)
        error.permanent = res.status < 500 && res.status !== 429
        throw error
      }
      return await res.text()
    } catch (error) {
      if (attempt >= 2 || error.permanent) throw error
      await new Promise(resolve => setTimeout(resolve, 1200 * (attempt + 1)))
    }
  }
}

const EXCLUDED_DOMAINS = new Set([
  'facebook.com','twitter.com','linkedin.com','instagram.com','youtube.com',
  'google.com','googleapis.com','fonts.googleapis.com','gstatic.com',
  'cloudflare.com','akamai.com','fastly.com','cdn.com','jsdelivr.net',
  'wp.com','wordpress.com','squarespace.com','wix.com','shopify.com',
  'paypal.com','stripe.com','apple.com','microsoft.com','amazon.com',
  'amazonaws.com','github.com','gitlab.com',
])

function makeEntry(source, sourceName, sourceUrl, companyName, listType, fraudType, scamUrl = null) {
  // Skip excluded domains
  if (EXCLUDED_DOMAINS.has(companyName.toLowerCase())) return null
  // Skip numbered entries like "2. Francis Jerry" or "1. Muhammad Meekael"
  if (/^\d+\.\s/.test(companyName)) return null
  // Skip entries that are clearly sentences/phrases
  if (/^(official website|persona non grata)/i.test(companyName)) return null
  const normalized = normalizeEntityName(companyName, true)
  if (!normalized || normalized.length < 2) return null
  return {
    id: `${source}:${listType}:${createHash('sha256').update(companyName).digest('hex').slice(0, 24)}`,
    source,
    source_name: sourceName,
    source_url: sourceUrl,
    company_name: companyName,
    normalized_name: normalized,
    list_type: listType,
    fraud_type: fraudType,
    description: null,
    official_url: listType === 'whitelist' ? scamUrl : null,
    scam_url: null,
    suspicious_domain: null,
  }
}


export function parseStorageAlerts(html) {
  const $ = load(html)
  const entries = []
  const url = 'https://storagespoofing.nl/en/blacklist/'
  for (const row of $('table tr').toArray()) {
    const cells = $(row).children('td')
    let name = cells.eq(0).text().trim()
    let remarks = cells.eq(1).text().trim()
    // Some rows collapse the company and reported URL into the first cell.
    // Never treat standalone victim notes, email addresses or continuation lines as sites.
    if (!name || /^(?:organisation name\b|website\s*https?:|[^a-z0-9]*official\b)/i.test(name)) continue
    if (!remarks) {
      const inline = name.match(/^(.+?)\s+(https?:\/{1,2}\s*.+)$/i)
      if (inline) {
        name = inline[1].trim()
        remarks = inline[2].replace(/^https?:\/{1,2}\s*/i, 'https://')
      } else {
        name = name.split(/\bfake documents\b|\(abuse of/i)[0].trim()
      }
      if (!name || /@|https?:|[=]/i.test(name)) continue
    }
    const base = makeEntry('storagespoofing', 'Storage Spoofing Working Group', url, name, 'blacklist', 'storage-spoofing')
    if (!base) continue
    base.description = remarks || null
    // Only parse explicit leading website fields. Notes can name the victim's genuine site.
    const prefix = remarks.split(/[(\[]|\b(?:abuse|official|genuine|legitimate|real|impersonating|formerly|abusing)\b/i)[0]
    const domains = new Set()
    for (const part of prefix.split(/[,;&\n]|\s+and\s+/i)) {
      const value = part.trim().replace(/\s*\.\s*/g, '.').replace(/^(?:https?:\/\/)?\s*(?:www\.)?/i, '')
      const domain = value.split('/')[0].trim().toLowerCase()
      if (/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/.test(domain) && !EXCLUDED_DOMAINS.has(domain)) {
        domains.add(domain)
      }
    }
    if (!domains.size) entries.push(base)
    for (const domain of domains) {
      entries.push({ ...base, id: base.id + ':' + domain, suspicious_domain: domain })
    }
  }
  return entries
}

async function scrapeStorageSpoofing() {
  const entries = parseStorageAlerts(await fetchHtml('https://storagespoofing.nl/en/blacklist/'))

  const url = 'https://storagespoofing.nl/en/whitelist/'
  return entries.concat(parseStorageDirectory(await fetchHtml(url)))
}

export function parseStorageDirectory(html) {
  const $ = load(html)
  const url = 'https://storagespoofing.nl/en/whitelist/'
  const entries = []
  // Only the operator paragraphs in the main article contain a name, line
  // break and a website. Footer credits and editorial links are not operators.
  for (const p of $('main p').has('br').toArray()) {
    const body = $(p).clone()
    const links = []
    body.find('script, style').remove()
    body.find('br').replaceWith('\n')
    // Keep the order of names, aliases and websites. Starting another name
    // after a link ends the previous group. Adjacent links share a group.
    body.find('a').each((_, a) => {
      links.push($(a).attr('href') ?? '')
      $(a).replaceWith('\n\u0001' + (links.length-1) + '\n')
    })
    let names = []
    let linked = false
    for (const line of body.text().split('\n')) {
      const token = /^\u0001(\d+)$/.exec(line)
      if (!token) {
        let name = line.replace(/\s+/g, ' ').trim()
        if (!name || /^(?:overgenomen door|and )|[:@]$/i.test(name)) continue
        if (linked) names = []
        linked = false
        if (name.length<3 || name.length>140 || /https?:|@/.test(name)) {
          names = []
          continue
        }
        if (names.length) name = name.replace(/\s*\((?:was|formerly):? [^)]*\)/i, '').trim()
        if (name) names.push(name)
        continue
      }
      const official = links[Number(token[1])]
      linked = true
      const host = directoryHost(official)
      if (!host) { names = []; continue }
      for (const name of names) {
        const entry = makeEntry('storagespoofing','Rotterdam Port Whitelist',url,name,'whitelist',null,official)
        if (entry) entries.push({ ...entry, id: entry.id + ':' + host })
      }
    }
  }
  return entries
}

function directoryHost(value) {
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/^www\./, '')
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
        !/^(?:[a-z0-9-]+\.)+[a-z]{2,24}$/.test(host) || host==='storagespoofing.nl' || EXCLUDED_DOMAINS.has(host)) return null
    return host
  } catch { return null }
}

async function scrapeFuelScamAlert() {
  const url = 'https://www.fuelscamalert.com/scam-tank-farms-terminals'
  const html = await fetchHtml(url)

  // fuelscamalert uses individual sub-pages per company:
  // /scam-tank-farms-terminals/[company-slug]
  // Extract hrefs matching this pattern — each is a scam company entry
  const entries = []
  const seen = new Set()
  const linkRe = /href=["'](https?:\/\/www\.fuelscamalert\.com\/scam-tank-farms-terminals\/([^"'/]+))["']/gi
  let m
  while ((m = linkRe.exec(html)) !== null) {
    const subUrl = m[1]
    const slug = m[2]
    if (!slug || seen.has(slug)) continue
    seen.add(slug)
    // Convert slug to readable name: "houston-tank-terminal" → "Houston Tank Terminal"
    const name = slug
      .replace(/-/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
    const e = makeEntry('fuelscamalert', 'Fuel Scam Alert', subUrl, name, 'blacklist', 'fuel-scam')
    if (e) entries.push(e)
  }


  return entries
}

// Conservative floors from the 2026-12-13 baseline (1405, 71 and 36 records).
// Check each list separately so a partial scrape cannot erase a whole category.
export async function replaceFraudSource(client, source, entries) {
  const { rows: previous } = await client.query(
    'SELECT id, list_type, normalized_name, suspicious_domain, official_url FROM fraud_alerts WHERE source = $1', [source])
  // Keep the earlier name-only ID and first observation only for the same
  // host. A changed host must archive the old evidence for historical links.
  const legacy = new Map(previous.filter(r => r.list_type==='whitelist' && r.id.split(':').length===3)
    .map(r => [r.id + ':' + directoryHost(r.official_url), r.id]))
  const unique = [...new Map(entries.map(row => {
    const id = legacy.get(row.id) ?? row.id
    return [id, { ...row, id }]
  })).values()]
  const floors = source === 'storagespoofing' ? { blacklist: 1000, whitelist: 50 } : { blacklist: 25 }
  for (const [list, floor] of Object.entries(floors)) {
    const rows = unique.filter(row => row.list_type === list)
    const old = previous.filter(row => row.list_type === list)
    const names = new Set(rows.map(row => row.normalized_name))
    const domains = new Set(rows.map(row => row.suspicious_domain).filter(Boolean))
    const removed = old.filter(row => row.suspicious_domain
      ? !domains.has(row.suspicious_domain) : !names.has(row.normalized_name))
    if (rows.length < floor || removed.length > Math.max(2, old.length * 0.15)) {
      throw new Error(source + ' ' + list + ': missing or excessive removals')
    }
    if (source === 'storagespoofing' && list === 'blacklist' && domains.size < rows.length * 0.65) {
      throw new Error('Storage website coverage too low')
    }
    if (list === 'whitelist' && rows.some(row => !row.official_url)) throw new Error('Missing official URL')
  }
  await client.query(`CREATE TEMP TABLE incoming_fraud ON COMMIT DROP AS
    SELECT * FROM jsonb_populate_recordset(NULL::fraud_alerts, $1::jsonb)`, [JSON.stringify(unique)])
  await client.query(`WITH removed AS (
    DELETE FROM fraud_alerts f WHERE f.source=$1 AND NOT EXISTS
      (SELECT FROM incoming_fraud i WHERE i.id=f.id) RETURNING f.*
    )
    INSERT INTO fraud_alert_withdrawals(source,previous_record)
      SELECT source,to_jsonb(removed) FROM removed`, [source])
  const result = await client.query(`INSERT INTO fraud_alerts
      (id,source,source_name,source_url,company_name,normalized_name,list_type,fraud_type,
       description,official_url,suspicious_domain)
    SELECT id,source,source_name,source_url,company_name,normalized_name,list_type,fraud_type,
       description,official_url,suspicious_domain FROM incoming_fraud
    ON CONFLICT (id) DO UPDATE SET source_url=excluded.source_url, source_name=excluded.source_name,
      normalized_name=excluded.normalized_name, description=excluded.description,
      official_url=excluded.official_url, suspicious_domain=excluded.suspicious_domain, synced_at=now()`)
  return result.rowCount
}

export const fraudScrapers = [
  { source: 'storagespoofing', fn: scrapeStorageSpoofing },
  { source: 'fuelscamalert', fn: scrapeFuelScamAlert },
]

export async function syncSource(db, source, scraper) {
  const started = Date.now()
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['fraud:' + source])
    const count = await replaceFraudSource(client, source, await scraper())
    const durationMs = Date.now() - started
    await client.query("INSERT INTO fraud_sync_log(source,status,record_count,duration_ms) VALUES ($1,'success',$2,$3)", [source,count,durationMs])
    await client.query('COMMIT')
    return { source, count, durationMs }
  } catch (error) {
    await client.query('ROLLBACK')
    const durationMs = Date.now() - started
    await client.query("INSERT INTO fraud_sync_log(source,status,error_message,duration_ms) VALUES ($1,'error',$2,$3)", [source,String(error),durationMs])
    return { source, count: 0, durationMs, error: String(error) }
  } finally {
    client.release()
  }
}
