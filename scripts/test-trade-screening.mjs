import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { PDFParse } from 'pdf-parse'

const databaseUrl = new URL(process.env.DATABASE_URL)
const baseUrl = new URL(process.env.ETI_TEST_BASE_URL)
const loopback = host => host === '127.0.0.1' || host === 'localhost'
if (!loopback(databaseUrl.hostname) || !loopback(baseUrl.hostname) || !databaseUrl.pathname.startsWith('/eti_acceptance')) {
  throw new Error('Use a disposable loopback database named eti_acceptance* and a local ETI server')
}

const database = new pg.Client({ connectionString: databaseUrl.href })
const work = await mkdtemp(path.join(tmpdir(), 'eti-acceptance-'))
const token = randomUUID()
const seller = 'Fixture Maritime Petroleum'
const party = 'Fixture Adrian Morales'
const aliases = {
  us_ofac_sdn: 'US OFAC Specially Designated Nationals (SDN) List',
  us_ofac_cons: 'US OFAC Consolidated (non-SDN) List',
  eu_fsf: 'EU Financial Sanctions Files (FSF)',
  un_sc_sanctions: 'UN Security Council Consolidated Sanctions',
}
const sdn = aliases.us_ofac_sdn
const vessel = (id, name, imo, dataset) => [id, 'Vessel', name, '', '', '', '', `IMO${imo}`, 'IRAN', '', '', '', dataset, '', '', '']
const person = (id, name, dataset) => [id, 'Person', name, '', '', '', '', '', 'IRAN', '', '', '', dataset, '', '', '']
const psc = vessel('abuja-mou-det-d543eab95918ac94fed48cdf082aef3c9d13bc1c', 'TOPAZ ENERGY', '9678771', 'Abuja MoU Detention List')
const initial = [
  vessel('enola', 'MS ENOLA', '9251951', sdn), vessel('dino', 'DINO I', '9569671', sdn), psc,
  person('party', party, sdn), person('withdrawn', 'Withdrawn Fixture', sdn),
  person('non-sdn', 'Consolidated Fixture', aliases.us_ofac_cons),
  person('eu', 'European Fixture', aliases.eu_fsf), person('un', 'United Nations Fixture', aliases.un_sc_sanctions),
  ...Array.from({ length: 8 }, (_, index) => person(`other-${index}`, `Unrelated Fixture ${index}`, 'Unrelated source')),
]

async function sync(rows, expected, version = '20260101000000-test') {
  const columns = 'id,schema,name,aliases,birth_date,countries,addresses,identifiers,sanctions,phones,emails,program_ids,dataset,first_seen,last_seen,last_change'
  const csv = `${columns}\n${rows.map(row => row.map(value => `"${value}"`).join(',')).join('\n')}\n`
  const csvPath = path.join(work, 'snapshot.csv')
  const indexPath = path.join(work, 'index.json')
  const last_export = new Date().toISOString()
  const checks = Object.fromEntries(Object.entries(aliases).map(([name, title]) => [name, { name, title, version, last_export, target_count: 1 }]))
  await writeFile(csvPath, csv)
  await writeFile(indexPath, JSON.stringify({ sources: checks, index: {
    name: 'default', version, last_export, target_count: rows.length, datasets: Object.keys(checks),
    resources: [{ name: 'targets.simple.csv', size: Buffer.byteLength(csv), checksum: createHash('sha1').update(csv).digest('hex') }],
  } }))
  const result = spawnSync(process.execPath, ['scripts/sync-opensanctions.mjs'], {
    encoding: 'utf8', env: { ...process.env, LOCAL_CSV: csvPath, LOCAL_INDEX: indexPath, FORCE_SYNC: '1' },
  })
  assert.equal(result.status, expected, `${result.stdout}\n${result.stderr}`)
  return result.stdout + result.stderr
}

async function request(route, data) {
  const response = await fetch(new URL(route, baseUrl), {
    method: data ? 'POST' : 'GET',
    headers: { cookie: `authjs.session-token=${token}`, 'content-type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(90_000),
  })
  assert.equal(response.status, 200, `${route}: ${response.status} ${response.ok ? '' : await response.text()}`)
  return response
}

async function assertReport(id, expected) {
  const pdf = await request(`/api/trade/${id}/report`)
  assert.match(pdf.headers.get('content-type'), /application\/pdf/)
  const bytes = await pdf.arrayBuffer()
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-')
  const parser = new PDFParse({ data: new Uint8Array(bytes) })
  try {
    assert.match((await parser.getText()).text, expected)
  } finally {
    await parser.destroy()
  }
}

try {
  await database.connect()
  await database.query(`INSERT INTO users (id,email,plan) VALUES ('eti-acceptance','acceptance@example.test','starter')`)
  await database.query(`INSERT INTO sessions ("sessionToken","userId",expires) VALUES ($1,'eti-acceptance',NOW() + interval '2 hours')`, [token])
  await database.query(`INSERT INTO entities
     (id,entity_type,name,normalized_name,slug,country,jurisdiction_flag,sanction_status,authenticity_score,risk_level,score_breakdown_json,metadata_json,last_verified)
     VALUES ('eti-acceptance-seller','company',$1,lower($1),'fixture-maritime','sg','sg','not_listed',90,'low','{}',$2,NOW())`,
    [seller, { directors: [{ name: party }], beneficial_owners: [] }])
  await sync(initial, 0)
  await sync(initial.filter(row => row[0] !== 'withdrawn'), 0)
  assert.match(await sync(initial.filter(row => row[0] !== 'un'), 1, '20260102000000-test'), /un_sc_sanctions/)
  assert.match(await sync(initial.filter(row => row[0] !== 'dino'), 1, '20260102000000-test'), /control IMO9569671/)
  assert.match(await sync(initial.filter(row => !row[0].startsWith('other-')), 1, '20260102000000-test'), /Abnormal total removals/)
  const { rows: [active] } = await database.query(`SELECT version, source_exported_at FROM sanctions_sync_log WHERE status='success' ORDER BY synced_at DESC LIMIT 1`)
  assert.equal(active.version, '20260101000000-test')
  const query = { seller, vessel: 'Renamed vessel', imo: '9569671' }
  const block = await (await request('/api/trade', query)).json()
  assert.equal(block.verdict, 'block')
  assert.equal(block.vessel.sanctionStatus, 'listed')
  assert.equal(block.relatedPartyCheck.status, 'potential_match')
  await database.query(`UPDATE entities SET metadata_json=jsonb_set(metadata_json,'{directors}',$1) WHERE id='eti-acceptance-seller'`, [JSON.stringify([{ name: 'Unlisted Roe Fixture' }])])
  const clear = await (await request('/api/trade', { seller, vessel: '' })).json()
  assert.equal(clear.relatedPartyCheck.status, 'clear')
  await database.query(`UPDATE entities SET metadata_json=jsonb_set(metadata_json,'{directors}',$1) WHERE id='eti-acceptance-seller'`, [JSON.stringify([{ name: party }])])
  for (const imo of ['9251951', '9678771']) {
    const trade = await (await request('/api/trade', { ...query, vessel: 'DINO I', imo })).json()
    assert.equal(trade.vessel.sanctionStatus, imo === '9251951' ? 'listed' : 'not_listed')
  }
  await request('/api/watchlist/trades', { sellerName: seller, vesselName: 'Renamed vessel', vesselImo: '9569671', tradeSessionId: block.id })
  await request('/api/watchlist/trades/refresh', {})
  const before = (await (await request('/api/watchlist/trades')).json()).items[0].last_complete_screening
  assert.ok(before)
  await database.query('ALTER TABLE regulatory_warnings RENAME TO eti_acceptance_hidden_warnings')
  try {
    const partial = await (await request('/api/trade', { seller, vessel: '' })).json()
    assert.equal(partial.verdict, 'review')
    assert.equal(partial.relatedPartyCheck.status, 'incomplete')
    assert.ok(partial.relatedPartyCheck.potentialMatches.length)
    await request('/api/watchlist/trades/refresh', {})
    const watched = (await (await request('/api/watchlist/trades')).json()).items[0]
    assert.deepEqual(watched.last_complete_screening, before)
    assert.equal(watched.last_screening_attempt.relatedPartyCheck.status, 'incomplete')
    await assertReport(partial.id, /Check incomplete.*potential match found/i)
    await database.query(`UPDATE trade_sessions SET result_json = result_json - 'relatedPartyCheck' - 'sanctionsSnapshot' WHERE id=$1`, [partial.id])
    await assertReport(partial.id, /Not recorded/i)
  } finally {
    await database.query('ALTER TABLE eti_acceptance_hidden_warnings RENAME TO regulatory_warnings')
  }
  await database.query(`UPDATE sanctions_sync_log SET source_exported_at = NOW() - interval '40 hours' WHERE status='success'`)
  try {
    const stale = await (await request('/api/trade', { seller, vessel: '' })).json()
    assert.equal(stale.sanctionsSnapshot.status, 'stale')
    assert.equal(stale.verdict, 'review')
  } finally {
    await database.query(`UPDATE sanctions_sync_log SET source_exported_at = $1 WHERE status='success'`, [active.source_exported_at])
  }
  console.log('Sync quality, IMO matching, related-party, legacy PDF and watchlist acceptance passed')
} finally {
  await database.end()
  await rm(path.join(work, 'snapshot.csv'), { force: true })
  await rm(path.join(work, 'index.json'), { force: true })
  await rmdir(work)
}
