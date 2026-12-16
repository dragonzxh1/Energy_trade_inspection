import assert from 'node:assert/strict'
import pg from 'pg'
import { parseStorageAlerts, parseStorageDirectory, replaceFraudSource } from './lib/fraud-sources.mjs'

const samples = parseStorageAlerts(`<table>
<tr><td>Warehouse Alpha</td><td>https:// a-one .example (official website https://real.example)</td></tr>
<tr><td>Warehouse Alpha</td><td>https:// a-two .example</td></tr>
<tr><td>Warehouse Bravo</td><td>Abuse of legitimate brand https://real.example</td></tr>
</table>`)
assert.deepEqual(samples.map(row => row.suspicious_domain), ['a-one.example', 'a-two.example', null])
assert.equal(new Set(samples.map(row => row.id)).size, 3)
const merged = parseStorageAlerts(`<table>
<tr><td>Organisation name</td><td>Website</td></tr>
<tr><td>Warehouse Charlie https:// charlie .example (official website https://real.example)</td><td></td></tr>
<tr><td>Warehouse Delta</td><td></td></tr>
<tr><td>→ OFFICIAL OPERATOR WEBSITE = WWW.GENUINE.EXAMPLE</td><td></td></tr>
<tr><td>sender@example.invalid (abuse of operator)</td><td></td></tr>
</table>`)
assert.deepEqual(merged.map(row => [row.company_name, row.suspicious_domain]),
  [['Warehouse Charlie', 'charlie.example'], ['Warehouse Delta', null]])
const directory = parseStorageDirectory(`<main>
  <p>Editorial <a href="https://press.example">link</a></p>
  <p>Atlas Marine<br>Atlas Delta (was: Delta Inc)<br><a href="https://www.atlas.example">A</a></p>
  <p>Shared Site<br>Alpha:<a href="https://alpha.example">A</a><br>Beta:<a href="https://beta.example">B</a></p>
</main><footer><p>Credits<br><a href="https://agency.example">link</a></p></footer>`)
assert.deepEqual(directory.map(r => r.company_name), ['Atlas Marine','Atlas Delta','Shared Site','Shared Site'])
assert.equal(new Set(directory.map(r=>r.id)).size,4)
assert.equal(directory.at(-1).official_url,'https://beta.example')
const paired = parseStorageDirectory(`<main>
  <p>One BV<br><a href="https://one.example">One</a><br>Two BV<br>
  <a href="https://two.example">Two</a><br><a href="https://extra.example">Two more</a></p>
  <p><a href="https://unassigned.example">No operator</a><br>Unverified</p>
  <p>One BV<br><a href="https://changed.example">Updated</a></p>
</main>`)
assert.deepEqual(paired.map(r=>[r.company_name,r.official_url]), [
  ['One BV','https://one.example'], ['Two BV','https://two.example'],
  ['Two BV','https://extra.example'], ['One BV','https://changed.example'],
])
assert.notEqual(paired[0].id, paired[3].id)
const url = new URL(process.env.DATABASE_URL)
assert.ok(['127.0.0.1','localhost'].includes(url.hostname) && url.pathname === '/eti_geo_audit' && !url.search)
const client = new pg.Client({ connectionString: url.href })
await client.connect()
try {
  await client.query('BEGIN')
  await client.query('CREATE TEMP TABLE fraud_alerts (LIKE public.fraud_alerts INCLUDING ALL)')
  await client.query('CREATE TEMP TABLE fraud_alert_withdrawals (LIKE public.fraud_alert_withdrawals INCLUDING ALL)')
  const src = 'fuelscamalert'
  const rows = Array.from({length: 36}, (_, i) => ({
    ...samples[0], source: src, id: 'fixture-' + i, normalized_name: 'test' + i, suspicious_domain: null,
  }))
  await replaceFraudSource(client, src, rows)
  await client.query('DROP TABLE incoming_fraud')
  await assert.rejects(replaceFraudSource(client, src, []), /missing/)
  await assert.rejects(replaceFraudSource(client, src, rows.slice(10)), /removals/)
  assert.equal((await client.query('SELECT id FROM fraud_alerts')).rowCount, 36)
  await replaceFraudSource(client, src, rows.slice(1))
  assert.equal((await client.query('SELECT id FROM fraud_alerts')).rowCount, 35)
  assert.equal((await client.query('SELECT source FROM fraud_alert_withdrawals')).rowCount, 1)
  console.log('Passed: impersonation note, multi-domain, empty batch, mass removal, normal withdrawal')
} finally {
  await client.query('ROLLBACK')
  await client.end()
}
