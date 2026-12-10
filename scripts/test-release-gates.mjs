import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { REQUIRED_SOURCES, SOURCE_CONTROL_IDS } from './lib/sanctions-source-policy.mjs'

const url = new URL(process.env.DATABASE_URL)
if (!['localhost', '127.0.0.1'].includes(url.hostname) || !url.pathname.startsWith('/eti_acceptance') || url.search || url.hash) {
  throw new Error('Point DATABASE_URL at a disposable loopback eti_acceptance* database')
}
const admin = new pg.Client({ connectionString: url.href })
const name = 'eti_acceptance_gates_' + randomUUID().replaceAll('-', '')
url.pathname = '/' + name
const client = new pg.Client({ connectionString: url.href })
const repo = process.cwd()
const temp = await mkdtemp(path.join(tmpdir(), 'eti-gate-'))
let created = false
const testControlImos = ['9000001', '9000002']

function run(script, args = [], cwd = repo) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repo, 'scripts', script), ...args], {
      cwd, env: { ...process.env, OPENSANCTIONS_SDN_CONTROL_IMOS: testControlImos.join(','), DATABASE_URL: url.href }, stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', data => { output += data })
    child.stderr.on('data', data => { output += data })
    child.on('error', reject)
    child.on('close', code => resolve({ code, output }))
  })
}

async function check(mode, code, pattern) {
  const result = await run('validate-release-db.mjs', mode)
  assert.equal(result.code, code, result.output)
  assert.match(result.output, pattern)
  console.log('exit=' + code + ' ' + pattern)
}

try {
  await admin.connect()
  await admin.query('CREATE DATABASE ' + name + " TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'")
  created = true
  await client.connect()
  const results = await Promise.all([run('migrate.mjs'), run('migrate.mjs')])
  for (const result of results) assert.equal(result.code, 0, result.output)
  console.log('Concurrent empty UTF8 migrations with BOM passed')
  await check([], 0, /scripts passed/)
  await check(['--ready'], 1, /unverified/)
  const activation = [process.execPath, '-e', 'console.log("gated command ran")']
  const refused = await run('activate-verified-release.mjs', activation)
  assert.equal(refused.code, 1, refused.output)
  assert.doesNotMatch(refused.output, /gated command ran/)
  console.log('Activation command did not run before readiness')
  await check(['--typo'], 1, /Usage/)

  const now = new Date().toISOString()
  const sources = {}
  for (const [key, title] of Object.entries(REQUIRED_SOURCES)) {
    const members = [[key, 'Person', null]]
    if (key === 'us_ofac_sdn') {
      for (const imo of testControlImos) members.push(['vessel-' + imo, 'Vessel', 'IMO' + imo])
    } else members.push([SOURCE_CONTROL_IDS[key], 'Company', null])
    for (const [id, schema, identifiers] of members) {
      await client.query(`INSERT INTO sanctions_entries(id,schema,name,search_text,dataset,sanctions,identifiers)
        VALUES ($1,$2,$1,$1,$3,'Fixture program',$4)`, [id, schema, title, identifiers])
    }
    sources[key] = { exportedAt: now, count: members.length, screenableCount: members.length }
  }
  const rowCount = Object.values(sources).reduce((sum, source) => sum + source.count, 0)
  await client.query(`INSERT INTO sanctions_sync_log(source, status, record_count, version, source_exported_at, source_checks)
    VALUES('opensanctions','success',$1,'test',now(),$2)`, [rowCount, sources])
  await check(['--ready'], 1, /unverified/)
  await client.query("UPDATE sanctions_sync_log SET export_checksum='invalid'")
  await check(['--ready'], 1, /unverified/)
  await client.query("UPDATE sanctions_sync_log SET export_checksum=repeat('a',40)")
  await check(['--ready'], 0, /Ready with accepted sanctions version/)
  // The latest successful writer determines which rows are live, including legacy writers.
  await client.query("INSERT INTO sanctions_sync_log(source,status,record_count,version) VALUES('opensanctions','success',$1,'legacy-after-accepted')", [rowCount])
  await check(['--ready'], 1, /unverified/)
  await client.query("DELETE FROM sanctions_sync_log WHERE version='legacy-after-accepted'")
  const accepted = await run('activate-verified-release.mjs', activation)
  assert.equal(accepted.code, 0, accepted.output)
  assert.match(accepted.output, /gated command ran/)
  console.log('Ready snapshot permits the activation command')
  await client.query("UPDATE sanctions_sync_log SET source_checks=jsonb_set(source_checks,'{eu_fsf,exportedAt}',to_jsonb(now()-interval '120 hours'))")
  await check(['--ready'], 1, /stale/)
  await client.query("UPDATE sanctions_sync_log SET source_checks=$1", [sources])
  await client.query("UPDATE sanctions_entries SET sanctions=NULL WHERE id='eu_fsf'")
  await check(['--ready'], 1, /source count mismatch.*eu_fsf/)
  await client.query("UPDATE sanctions_entries SET sanctions='Fixture program' WHERE id='eu_fsf'")
  for (const [key, id] of Object.entries(SOURCE_CONTROL_IDS)) {
    await client.query("UPDATE sanctions_entries SET id='substitute' WHERE id=$1", [id])
    await check(['--ready'], 1, new RegExp(key + ': control .* missing'))
    await client.query("UPDATE sanctions_entries SET id=$1 WHERE id='substitute'", [id])
  }
  await client.query("UPDATE sanctions_entries SET identifiers=NULL WHERE id=$1", ['vessel-' + testControlImos[0]])
  await check(['--ready'], 1, /us_ofac_sdn: control IMO9000001 missing/)
  await client.query("UPDATE sanctions_entries SET identifiers=$1 WHERE id=$2", ['IMO' + testControlImos[0], 'vessel-' + testControlImos[0]])
  await client.query("UPDATE sanctions_sync_log SET source_checks=source_checks #- '{eu_fsf,screenableCount}'")
  await check(['--ready'], 1, /unverified/)
  await client.query("UPDATE sanctions_sync_log SET source_checks=$1", [sources])
  await check(['--ready'], 0, /Ready with accepted sanctions version/)
  await client.query("UPDATE sanctions_entries SET dataset=NULL WHERE id='eu_fsf'")
  await check(['--ready'], 1, /source count mismatch.*eu_fsf/)
  await client.query("UPDATE sanctions_entries SET dataset=$1 WHERE id='eu_fsf'", [REQUIRED_SOURCES.eu_fsf])
  await client.query("UPDATE sanctions_sync_log SET source_checks=source_checks-'un_sc_sanctions'")
  await check(['--ready'], 1, /failed/)
  await client.query("UPDATE sanctions_sync_log SET source_checks=$1,record_count=100", [sources])
  await check(['--ready'], 1, /invalid_active_sanctions_snapshot=1/)
  await client.query("UPDATE sanctions_sync_log SET record_count=$1", [rowCount])
  await client.query("DELETE FROM schema_migrations WHERE filename=(SELECT min(filename) FROM schema_migrations)")
  await check(['--ready'], 1, /Missing migrations:/)

  await mkdir(path.join(temp,'db','migrations'),{ recursive: true })
  await writeFile(path.join(temp,'db','migrations','999_bad.sql'),'CREATE TABLE partial_migration(i int); SELECT 1 / 0')
  const bad = await run('migrate.mjs', [], temp)
  assert.equal(bad.code, 1, bad.output)
  assert.match(bad.output, /999_bad.sql.*division by zero/)
  assert.equal((await client.query("SELECT to_regclass('partial_migration') AS t")).rows[0].t, null)
  assert.equal((await client.query("SELECT COUNT(*) FROM schema_migrations WHERE filename='999_bad.sql'")).rows[0].count, '0')
  console.log('Failed migration rolls back its table and ledger')
  await client.query('ALTER TABLE sanctions_sync_log RENAME TO gate_test_hidden')
  await check(['--ready'], 1, /068_sanctions_snapshot_quality.sql:.*does not exist/)
} finally {
  try {
    await client.end().catch(() => {})
    if (created) await admin.query('DROP DATABASE ' + name)
  } finally {
    await admin.end()
    await rm(temp, { recursive: true, force: true })
  }
}
