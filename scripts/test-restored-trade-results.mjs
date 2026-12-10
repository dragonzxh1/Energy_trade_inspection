import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { PDFParse } from 'pdf-parse'
import pg from 'pg'

const local = host => ['127.0.0.1', 'localhost'].includes(host)
const pairs = [
  [process.env.DATABASE_URL, process.env.ETI_TEST_BASE_URL],
  [process.env.ETI_RESTORE_DATABASE_URL, process.env.ETI_RESTORE_BASE_URL],
].map(([databaseUrl, appUrl]) => {
  const database = new URL(databaseUrl), app = new URL(appUrl)
  if (!local(database.hostname) || database.search || !/^\/eti_acceptance[a-zA-Z0-9_]*$/.test(database.pathname) ||
      app.protocol !== 'http:' || !local(app.hostname)) throw new Error('Expected separate loopback acceptance databases and apps')
  return { database, app, client: new pg.Client({ connectionString: database.href }), token: randomUUID() }
})
assert.notEqual(pairs[0].database.pathname, pairs[1].database.pathname)
assert.notEqual(pairs[0].app.origin, pairs[1].app.origin)
const fixtureUser = 'eti-acceptance'

async function restoredResults({ client, token, app }, reportId) {
  await client.query('INSERT INTO sessions ("sessionToken","userId",expires) VALUES ($1,$2,now()+interval \'5 minutes\')', [token,fixtureUser])
  const headers = { cookie: 'authjs.session-token=' + token }
  async function fetchOk(url, body) {
    const res = await fetch(new URL(url, app), body ? { method: 'POST', headers: { ...headers, 'content-type':'application/json' }, body: JSON.stringify(body) } : { headers })
    assert.equal(res.status, 200, url)
    return res
  }
  const saved = await (await fetchOk('/api/trade/' + reportId)).json()
  const watchlist = await (await fetchOk('/api/watchlist/trades')).json()
  const pdf = await fetchOk('/api/trade/' + reportId + '/report')
  assert.match(pdf.headers.get('content-type'), /application\/pdf/)
  const parser = new PDFParse({ data: new Uint8Array(await pdf.arrayBuffer()) })
  let pdfText
  try { pdfText = (await parser.getText()).text } finally { await parser.destroy() }
  assert.ok(pdfText.length > 100 && watchlist.items.length > 0)
  const fresh = await (await fetchOk('/api/trade', { seller: 'Fixture Maritime Petroleum', vessel: 'Renamed vessel', imo: '9569671' })).json()
  assert.equal(fresh.verdict, 'block')
  return { saved, watchlist, pdfText, verdict: fresh.verdict, vessel: fresh.vessel.sanctionStatus, related: fresh.relatedPartyCheck.status, version: fresh.sanctionsSnapshot.version }
}

try {
  for (const p of pairs) await p.client.connect()
  const { rows: [sample] } = await pairs[0].client.query(
    "SELECT id FROM trade_sessions WHERE user_id=$1 AND result_json->>'verdict'='block' ORDER BY id LIMIT 1", [fixtureUser])
  assert.ok(sample, 'Run the trade acceptance suite before backing up')
  const [before, after] = await Promise.all(pairs.map(p => restoredResults(p, sample.id)))
  assert.deepEqual(after, before)
  console.log('Stored trade, parsed PDF, watchlist, fresh verdict and accepted version match across independent apps.')
} finally {
  for (const p of pairs) {
    try { await p.client.query('DELETE FROM sessions WHERE "sessionToken"=$1', [p.token]) } finally { await p.client.end() }
  }
}
