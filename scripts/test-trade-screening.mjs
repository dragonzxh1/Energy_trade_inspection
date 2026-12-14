import assert from 'node:assert/strict'
import { verifyTradeIdentity, verifyEntityChecks, verifyDocumentChecks, verifyMonitorVerdicts } from './lib/trade-screening-regressions.mjs'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import bcrypt from 'bcryptjs'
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
const userId = 'eti-acceptance'
const email = 'acceptance@example.test'
const password = randomBytes(24).toString('hex')
let sessionCookie = ''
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
  person('NK-28ZcFDmHBF9L3WkDBBwH6H', 'Consolidated Fixture', aliases.us_ofac_cons),
  person('NK-226GXBdQ5p6NjgrTpTQNVW', 'European Fixture', aliases.eu_fsf),
  person('NK-2Qo8ydZ5zPR5Se5GidfVsG', 'United Nations Fixture', aliases.un_sc_sanctions),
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

function responseCookies(response) {
  return response.headers.getSetCookie().map(cookie => cookie.split(';', 1)[0])
}

async function submitAuth(route, fields, cookie = '') {
  const csrf = await fetch(new URL('/api/auth/csrf', baseUrl), {
    headers: { cookie },
  })
  assert.equal(csrf.status, 200)
  const { csrfToken } = await csrf.json()
  assert.ok(csrfToken)
  return fetch(new URL(route, baseUrl), {
    method: 'POST',
    redirect: 'manual',
    headers: {
      cookie: [cookie, ...responseCookies(csrf)].filter(Boolean).join('; '),
      'content-type': 'application/x-www-form-urlencoded',
      'x-auth-return-redirect': '1',
    },
    body: new URLSearchParams({ csrfToken, ...fields }),
  })
}

async function assertSession(cookie) {
  const response = await fetch(new URL('/api/auth/session', baseUrl), { headers: { cookie } })
  assert.equal(response.status, 200)
  const session = await response.json()
  assert.equal(session?.user?.id, userId)
  assert.equal(session.user.plan, 'starter')
}

async function assertUnauthorized(cookie = '') {
  const response = await fetch(new URL('/api/watchlist/trades', baseUrl), { headers: { cookie } })
  assert.equal(response.status, 401)
}

async function request(route, data, expectedStatus = 200, retry = true) {
  const response = await fetch(new URL(route, baseUrl), {
    method: data ? 'POST' : 'GET',
    headers: data instanceof FormData ? { cookie: sessionCookie } : { cookie: sessionCookie, 'content-type': 'application/json' },
    body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(90_000),
  })
  // The full local suite can exceed the production proxy's one-minute window.
  const delay = Number(response.headers.get('retry-after'))
  if (retry && response.status === 429 && expectedStatus !== 429 && delay > 0 && delay <= 60) {
    await new Promise(resolve => setTimeout(resolve, delay * 1000 + 500))
    return request(route, data, expectedStatus, false)
  }
  assert.equal(response.status, expectedStatus, `${route}: ${response.status}`)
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
  await database.query('INSERT INTO users (id,email,plan,password_hash) VALUES ($1,$2,$3,$4)',
    [userId, email, 'starter', await bcrypt.hash(password, 12)])
  await assertUnauthorized()
  const providers = await fetch(new URL('/api/auth/providers', baseUrl))
  assert.equal(providers.status, 200)
  assert.equal(providers.headers.get('x-ratelimit-limit'), '10')
  const { credentials, google } = await providers.json()
  assert.ok(credentials && google)

  const callbackUrl = new URL('/trade', baseUrl).href
  const invalid = await submitAuth('/api/auth/callback/credentials', { email, password: password + '-wrong', callbackUrl })
  assert.equal(invalid.status, 200)
  assert.equal(new URL((await invalid.json()).url).searchParams.get('error'), 'CredentialsSignin')
  assert.ok(!responseCookies(invalid).some(cookie => /^authjs\.session-token=.+/.test(cookie)))

  const login = await submitAuth('/api/auth/callback/credentials', { email, password, callbackUrl })
  assert.equal(login.status, 200)
  assert.equal(new URL((await login.json()).url).searchParams.get('error'), null)
  sessionCookie = responseCookies(login).find(cookie => cookie.startsWith('authjs.session-token='))
  assert.ok(sessionCookie, 'Password login did not issue a session cookie')
  const { rowCount: activeSessions } = await database.query(
    'SELECT 1 FROM sessions WHERE "sessionToken"=$1 AND "userId"=$2 AND expires>NOW()',
    [sessionCookie.slice('authjs.session-token='.length), userId])
  assert.equal(activeSessions, 1)
  await assertSession(sessionCookie)

  const paidAccount = await request('/account')
  const grantedHtml = await paidAccount.text()
  assert.match(grantedHtml, /<h1[^>]*>Account<\/h1>.*Starter.*View plans/s)
  assert.doesNotMatch(grantedHtml, /Manage billing/)
  await database.query("UPDATE users SET plan='free' WHERE id=$1", [userId])
  try {
    const freeAccount = await request('/account')
    const freeHtml = await freeAccount.text()
    assert.match(freeHtml, /<h1[^>]*>Account<\/h1>.*Free.*View plans/s)
    assert.doesNotMatch(freeHtml, /Manage billing/)
  } finally {
    await database.query("UPDATE users SET plan='starter' WHERE id=$1", [userId])
  }
  console.log('Manual grant and free account both exclude unowned billing portals')

  const oldToken = randomUUID()
  await database.query(`INSERT INTO sessions ("sessionToken","userId",expires) VALUES ($1,$2,NOW() + interval '2 hours')`,
    [oldToken, userId])
  await assertSession(`authjs.session-token=${oldToken}`)
  console.log('Password login, existing database sessions and anonymous watchlist rejection passed')
  await database.query(`INSERT INTO entities
     (id,entity_type,name,normalized_name,slug,country,jurisdiction_flag,sanction_status,authenticity_score,risk_level,score_breakdown_json,metadata_json,last_verified)
     VALUES ('eti-acceptance-seller','company',$1,lower($1),'fixture-maritime','sg','sg','not_listed',90,'low','{}',$2,NOW())`,
    [seller, { directors: [{ name: party }], beneficial_owners: [] }])
  await database.query(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name,list_type,suspicious_domain,official_url)
    VALUES ('coverage-a','storagespoofing','A','https://a.invalid','Xylotank','xylotank','blacklist','xylotank.invalid',null),
           ('coverage-b','storagespoofing','B','https://b.invalid','Zyloquay','zyloquay','whitelist',null,'https://zyloquay.invalid'),
           ('coverage-c','fuelscamalert','C','https://c.invalid','Qwertport','qwertport','blacklist',null,null)`)
  await sync(initial, 0, '20251231000000-test')
  await sync(initial.filter(row => row[0] !== 'withdrawn'), 0)
  assert.match(await sync(initial.filter(row => row[0] !== 'NK-2Qo8ydZ5zPR5Se5GidfVsG'), 1, '20260102000000-test'), /un_sc_sanctions/)
  assert.match(await sync(initial.filter(row => row[0] !== 'dino'), 1, '20260102000000-test'), /control IMO9569671/)
  assert.match(await sync(initial.filter(row => !row[0].startsWith('other-')), 1, '20260102000000-test'), /Abnormal total removals/)
  const { rows: [active] } = await database.query(`SELECT version, source_exported_at FROM sanctions_sync_log WHERE status='success' ORDER BY synced_at DESC LIMIT 1`)
  assert.equal(active.version, '20260101000000-test')
  const invalidImo = await request('/api/trade', { seller, vessel: '', imo: '95696' }, 400)
  assert.match((await invalidImo.json()).error, /seven-digit/i)
  const query = { seller, vessel: 'Renamed vessel', imo: 'IMO 9569671' }
  const block = await (await request('/api/trade', query)).json()
  assert.equal(block.verdict, 'block')
  assert.equal(block.vessel.sanctionStatus, 'listed')
  assert.equal(block.relatedPartyCheck.status, 'potential_match')
  await database.query(`UPDATE entities SET metadata_json=jsonb_set(metadata_json,'{directors}',$1) WHERE id='eti-acceptance-seller'`, [JSON.stringify([{ name: 'Unlisted Roe Fixture' }])])
  await verifyTradeIdentity(database, request, seller)
  await verifyEntityChecks(database, request, seller)
  await verifyMonitorVerdicts(database, request, seller)
  if (process.env.ETI_TEST_EXTRACTOR_URL) await verifyDocumentChecks(database, request)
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
    await database.query(`UPDATE trade_sessions SET result_json=jsonb_set(result_json,'{relatedPartyCheck}','{}') WHERE id=$1`, [partial.id])
    await assertReport(partial.id, /Not recorded/i)
  } finally {
    await database.query('ALTER TABLE eti_acceptance_hidden_warnings RENAME TO regulatory_warnings')
  }
  await database.query(`UPDATE sanctions_sync_log SET source_exported_at = NOW() - interval '40 hours' WHERE status='success'`)
  try {
    const stale = await (await request('/api/trade', { seller, vessel: '' })).json()
    assert.equal(stale.sanctionsSnapshot.status, 'stale')
    assert.equal(stale.verdict, 'review')
    await assertReport(stale.id, /STATUS UNKNOWN/)
  } finally {
    await database.query(`UPDATE sanctions_sync_log SET source_exported_at = $1 WHERE status='success'`, [active.source_exported_at])
  }
  const adminSecret = process.env.ADMIN_SECRET ?? process.env.SYNC_SECRET
  if (adminSecret) {
    const syncStatus = new URL('/api/admin/sync', baseUrl)
    assert.equal((await fetch(syncStatus)).status, 401)
    assert.equal((await fetch(syncStatus, { headers: { authorization: `Bearer ${adminSecret}` } })).status, 200)
    console.log('Admin sync status still accepts its configured service credential')
  }

  const logout = await submitAuth('/api/auth/signout', { callbackUrl }, sessionCookie)
  assert.equal(logout.status, 200)
  const { rowCount: remainingSessions } = await database.query(
    'SELECT 1 FROM sessions WHERE "sessionToken"=$1', [sessionCookie.slice('authjs.session-token='.length)])
  assert.equal(remainingSessions, 0)
  await assertUnauthorized(sessionCookie)
  console.log('Sign-out revoked the database session')
  console.log('Sync quality, IMO matching, related-party, legacy PDF and watchlist acceptance passed')
} finally {
  await database.end()
  await rm(path.join(work, 'snapshot.csv'), { force: true })
  await rm(path.join(work, 'index.json'), { force: true })
  await rmdir(work)
}
