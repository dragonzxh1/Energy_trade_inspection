import { load } from 'cheerio'
import { CANADA_SHIPS, UK_SHIPS, US_TANKERS, UK_DATE } from './energy-endpoints.mjs'
import { digest, validDate } from './energy-sources.mjs'

const compact = value => value.replace(/\s+/g, ' ').trim()

export function isIMO(number) {
  return typeof number === 'string' && /^[1-9]\d{6}$/.test(number)
    && [...number.slice(0,6)].reduce((sum, digit, i) => sum + Number(digit) * (7 - i), 0) % 10 === Number(number[6])
}

function britishDate(value) {
  const iso = value?.replace(UK_DATE, '$3-$2-$1')
  if (!UK_DATE.test(value) || !validDate(iso)) throw Error('Invalid FCDO date')
  return iso
}

function entry(seen, url, date, row) {
  const key = row.imo
  if (!isIMO(key) || !validDate(date) || seen.has(key) || !row.name) throw Error('Invalid or duplicate register record ' + key)
  seen.add(key)
  // The publication date of a register is not the date of a change to an individual ship.
  return {url, date, key, title: row.name + ' · IMO ' + key, fingerprint: digest(row), row}
}

export function ukShips(xml) {
  if (!xml.trimEnd().endsWith('</Designations>') || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('Incomplete FCDO register')
  const date = britishDate(xml.match(/<DateGenerated>([^<>]+)<\/DateGenerated>/)?.[1])
  const rows = [], seen = new Set()
  // Parse only ship entries. Do not retain unrelated individuals or addresses.
  for (const [,body] of xml.matchAll(/<Designation>([\s\S]*?)<\/Designation>/g)) {
    if (!body.includes('<IndividualEntityShip>Ship</IndividualEntityShip>') || !body.includes('<UniqueID>RUS')) continue
    const $ = load(body,{xml:true})
    const values = tag => [...new Set($(tag).toArray().map(n => compact($(n).text())).filter(Boolean))]
    const numbers = [...new Set(values('IMONumber').map(n => n.replace(/^IMO\s*/i,'')))]
    const id = values('UniqueID')[0]
    const listed = britishDate(values('DateDesignated')[0])
    const updated = britishDate(values('LastUpdated')[0])
    const aliases = values('Name6').map(n=>n.replace(/^IMO\s*\d{7}\s*\("?([^")]+)"?\)$/i,'$1'))
    if (numbers.length !== 1 || !/^RUS\d+$/.test(id) || !aliases.length || updated > date || listed > date) {
      throw Error('Inconsistent ship identifier or dates ' + id)
    }
    const [imo] = numbers
    const reason = values('UKStatementofReasons').join(' ')
    // A departure point is not a certificate of origin. Require an explicit journey in the underlying statement.
    const route = /from (?:a place in )?russia to a third country/i.test(reason)
    const cargo = !route ? null : /liquefied natural gas/i.test(reason) ? 'LNG' : /carrying oil/i.test(reason) ? 'Petroleum' : null
    const row = {
      imo, id, name: aliases.find(n => !/^IMO\s*\d+$/i.test(n)) || aliases[0], aliases, listed, updated,
      flags: values('CurrentBelievedFlagOfShip'), built: values('YearBuilt'), types: values('TypeOfShip'),
      cargo, reasonDigest: digest(reason), measuresDigest: digest([values('SanctionsImposed'), values('OtherInformation')]),
    }
    rows.push(entry(seen, UK_SHIPS, date, row))
  }
  if (!rows.length) throw Error('No UK ship records')
  return rows
}

export function canadianShips(html) {
  const $ = load(html)
  const table = $('table').filter((_,t) => compact($(t).find('tr').first().text()).includes('Ship IMO number'))
  const meta = compact(table.prev().text()).match(/Total number of ships listed as of ([A-Za-z]+ \d{1,2}, \d{4}):\s*([\d,]+)/)
  if (table.length !== 1 || !meta || !Number.isFinite(Date.parse(meta[1] + ' UTC'))) throw Error('Missing Canadian schedule')
  const date = new Date(meta[1] + ' UTC').toISOString().slice(0,10)
  const seen = new Set()
  const rows = table.find('tr').slice(1).toArray().map(tr => {
    const fields = $(tr).find('td,th').toArray().map(n => compact($(n).text()))
    const [name,imo,type,built] = fields
    if (fields.length !== 4 || !type || !/^\d{4}$/.test(built)) throw Error('Invalid Canadian ship row')
    return entry(seen,CANADA_SHIPS,date,{imo,name,type,built})
  })
  if (!rows.length || rows.length !== Number(meta[2].replaceAll(',',''))) throw Error('Canadian schedule count mismatch')
  return rows
}

export function treasuryShips(html) {
  const $ = load(html)
  const date = $('time').first().attr('datetime')?.slice(0,10)
  if (date !== '2025-01-10') throw Error('Unexpected Treasury release date')
  const rows = [], seen = new Set()
  for (const node of $('li,p').toArray()) {
    if ($(node).find('li').length) continue
    const line = compact($(node).text())
    const m = line.match(/(?:^|the )([A-Z][a-z]+(?: (?:& )?[A-Z][a-z]+)?)-flagged ((?:[a-z /-]+? )?tanker|LNG carrier) ([A-Z0-9][^()]{0,60}?)\s*\(IMO (\d{7})\)/)
    if (!m) continue
    const [,flag,type,name,imo] = m
    rows.push(entry(seen,US_TANKERS,date,{imo,name,flag,type}))
  }
  if (!rows.length) throw Error('Unexpected US tanker record format')
  return rows
}
