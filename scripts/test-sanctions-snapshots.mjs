// Run after migrations on an expendable database named eti_acceptance_snapshot_tests.
import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import pg from 'pg'

const url = new URL(process.env.DATABASE_URL)
if (!['127.0.0.1', 'localhost'].includes(url.hostname) ||
    url.pathname !== '/eti_acceptance_snapshot_tests' || url.search || url.hash) {
  throw new Error('Use a dedicated loopback eti_acceptance_snapshot_tests database without URL overrides')
}
const db = new pg.Client({ connectionString: url.href })
const dir = await mkdtemp(path.join(tmpdir(), 'eti-snapshot-fixture-'))
const titles = {
  us_ofac_sdn: 'US OFAC Specially Designated Nationals (SDN) List',
  us_ofac_cons: 'US OFAC Consolidated (non-SDN) List',
  eu_fsf: 'EU Financial Sanctions Files (FSF)',
  un_sc_sanctions: 'UN Security Council Consolidated Sanctions',
}
const header = 'id,schema,name,aliases,birth_date,countries,addresses,identifiers,sanctions,phones,emails,program_ids,dataset,first_seen,last_seen,last_change'
const firstVersion = '20261201000000-fixture'
const secondVersion = '20261202000000-fixture'
const row = (id, source, imo = '') => ({
  id, schema: imo ? 'Vessel' : 'Company', name: id, identifiers: imo, dataset: source, sanctions: 'Fixture program',
})
const controls = [
  row('dino', titles.us_ofac_sdn, 'IMO9569671'), row('enola', titles.us_ofac_sdn, 'IMO9251951'),
  row('NK-28ZcFDmHBF9L3WkDBBwH6H', titles.us_ofac_cons), row('NK-226GXBdQ5p6NjgrTpTQNVW', titles.eu_fsf),
  row('NK-2Qo8ydZ5zPR5Se5GidfVsG', titles.un_sc_sanctions),
]
const initial = [...controls, row('change', titles.eu_fsf, 'IMO9000001')]

function run(script, args = [], env = {}) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
  if (result.error) throw result.error
  return { status: result.status, output: result.stdout + result.stderr }
}

async function sync(rows, version = firstVersion, editMetadata) {
  const fields = header.split(',')
  const csv = [header, ...rows.map(r => fields.map(k => '"' + String(r[k] ?? '').replaceAll('"', '""') + '"').join(','))].join('\n') + '\n'
  const at = new Date().toISOString()
  const sources = Object.fromEntries(Object.entries(titles).map(([key, title]) => [key, {
    name: key, title, version, last_export: at, target_count: Math.max(1, rows.filter(r => r.dataset === title).length),
  }]))
  const document = { sources, index: {
    name: 'default', version, last_export: at, datasets: Object.keys(titles), target_count: rows.length,
    resources: [{ name: 'targets.simple.csv', size: Buffer.byteLength(csv), checksum: createHash('sha1').update(csv).digest('hex') }],
  } }
  editMetadata?.(document)
  const csvPath = path.join(dir, 'targets.simple.csv'), indexPath = path.join(dir, 'index.json')
  await writeFile(csvPath, csv)
  await writeFile(indexPath, JSON.stringify(document))
  return run('scripts/sync-opensanctions.mjs', [], { LOCAL_CSV: csvPath, LOCAL_INDEX: indexPath, FORCE_SYNC: '1' })
}

function expectStatus(result, status) { assert.equal(result.status, status, result.output) }
const ready = () => run('scripts/validate-release-db.mjs', ['--ready'])
const accepted = async () => (await db.query("SELECT version, synced_at, source_exported_at FROM sanctions_sync_log WHERE status='success' ORDER BY synced_at DESC LIMIT 1")).rows[0]

before(async () => { await db.connect() })
beforeEach(async () => { await db.query('TRUNCATE sanctions_entries, sanctions_sync_log') })
after(async () => { await db.end(); await rm(dir, { force: true, recursive: true }) })

test('accepted source change clears a previously listed PSC-only entity', async () => {
  const id = 'snapshot-psc-change'
  const entityId = 'os-' + id
  const former = row(id, titles.us_ofac_sdn, 'IMO9678771')
  expectStatus(await sync([...initial, former]), 0)
  await db.query(`INSERT INTO entities(id,entity_type,name,normalized_name,slug,imo,country,jurisdiction_flag,
    sanction_status,authenticity_score,risk_level,score_breakdown_json,metadata_json,last_verified)
    VALUES ($1,'vessel',$1,$1,$1,'9678771','xx','xx','listed',64,'critical','{"sanctions":1}','{}',NOW())`, [entityId])
  try {
    expectStatus(await sync([...initial, { ...former, dataset: 'Tokyo MOU Port State Control Inspections' }], secondVersion), 0)
    const { rows: [entity] } = await db.query('SELECT sanction_status,risk_level,score_breakdown_json FROM entities WHERE id=$1', [entityId])
    assert.deepEqual(entity, { sanction_status: 'unknown', risk_level: 'medium', score_breakdown_json: {} })
  } finally {
    await db.query('DELETE FROM entities WHERE id=$1', [entityId])
  }
})

test('legacy first upgrade rejects 100 to 6 and preserves rows and acceptance', async () => {
  await db.query("INSERT INTO sanctions_entries(id,schema,name,search_text,dataset) SELECT i::text,'Company','Legacy','legacy',$1 FROM generate_series(1,100) i", [titles.eu_fsf])
  await db.query("INSERT INTO sanctions_sync_log(source,status,record_count,version) VALUES('opensanctions','success',100,'20261101000000-legacy')")
  const prior = await accepted()
  const result = await sync(initial)
  expectStatus(result, 1)
  assert.match(result.output, /abnormal.*removals/i)
  assert.deepEqual(await accepted(), prior)
  assert.equal((await db.query("SELECT count(*)::int n FROM sanctions_entries WHERE name='Legacy'")).rows[0].n, 100)
  const rejection = (await db.query("SELECT error_message,source_checks FROM sanctions_sync_log WHERE status='error'")).rows[0]
  assert.match(rejection.error_message, /eu_fsf/)
  assert.equal(rejection.source_checks.activeVersion, prior.version)
  assert.equal(rejection.source_checks.activeAcceptedAt, prior.synced_at.toISOString())
  assert.equal(rejection.source_checks.activeExportedAt, null)
})

test('empty install accepts normal withdrawal but rejects abnormal source exits at constant total', async () => {
  const extras = Array.from({ length: 45 }, (_, i) => row('extra-' + i, titles.eu_fsf))
  expectStatus(await sync([...initial, ...extras]), 0)
  const retained = extras.slice(1)
  expectStatus(await sync([...initial, ...retained], secondVersion), 0)
  assert.equal((await db.query("SELECT id FROM sanctions_entries WHERE id='extra-0'")).rowCount, 0)
  const prior = await accepted()
  const transferred = retained.map((r, i) => i < 5 ? { ...r, dataset: 'Other' } : r)
  const rejected = await sync([...initial, ...transferred], '20261203000000-fixture')
  expectStatus(rejected, 1)
  assert.match(rejected.output, /eu_fsf: abnormal removals/)
  assert.deepEqual(await accepted(), prior)
})

test('same name and null last_change still updates screening fields', async () => {
  const base = ['schema', 'name', 'aliases', 'countries', 'identifiers', 'sanctions', 'dataset', 'last_change']
    .map(field => row('field-' + field, titles.eu_fsf))
  expectStatus(await sync([...initial, ...base]), 0)
  const changes = {
    schema: 'Person', name: 'FIELD-NAME', aliases: 'Different Alias', countries: 'us',
    identifiers: 'New ID', sanctions: 'Different regulation', dataset: titles.un_sc_sanctions,
    last_change: '2026-10-01T00:00:00Z',
  }
  const isolatedChanges = base.map(r => {
    const field = r.id.slice('field-'.length)
    return { ...r, [field]: changes[field] }
  })
  const updated = { ...initial.at(-1), identifiers: 'IMO9000002', dataset: titles.un_sc_sanctions, sanctions: 'Another program', countries: 'us' }
  const second = [...controls, updated, ...isolatedChanges]
  expectStatus(await sync(second, secondVersion), 0)
  const { rows } = await db.query("SELECT identifiers,dataset,sanctions,countries FROM sanctions_entries WHERE id='change'")
  assert.deepEqual(rows[0], { identifiers: updated.identifiers, dataset: updated.dataset, sanctions: updated.sanctions, countries: updated.countries })
  const imos = await db.query("SELECT code, EXISTS(SELECT 1 FROM sanctions_entries WHERE schema='Vessel' AND opensanctions_imo_tokens(identifiers) @> ARRAY[code]) AS found FROM unnest($1::text[]) code", [['IMO9000001','IMO9000002']])
  assert.deepEqual(imos.rows.map(r => r.found), [false, true])
  const applied = (await db.query("SELECT * FROM sanctions_entries WHERE id LIKE 'field-%'")).rows
  for (const r of applied) {
    const field = r.id.slice('field-'.length)
    if (field === 'aliases') assert.ok(r.search_text.includes('different alias'))
    else if (field === 'last_change') assert.equal(r.last_change.toISOString(), new Date(changes[field]).toISOString())
    else assert.equal(r[field], changes[field])
  }
  const retry = await sync(second, secondVersion)
  expectStatus(retry, 0)
  assert.match(retry.output, /0 upserts/)
})

test('failed live readback rolls back data changes and retains accepted version', async () => {
  expectStatus(await sync(initial), 0)
  const prior = await accepted()
  await db.query(`CREATE FUNCTION fixture_change_country() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.countries := 'wrong'; RETURN NEW; END $$;
    CREATE TRIGGER fixture_change_country BEFORE UPDATE ON sanctions_entries FOR EACH ROW EXECUTE FUNCTION fixture_change_country()`)
  try {
    const changed = initial.map(r => r.id === 'change' ? { ...r, countries: 'sg' } : r)
    const rejected = await sync(changed, secondVersion)
    expectStatus(rejected, 1)
    assert.match(rejected.output, /Live snapshot differs from candidate/)
    assert.deepEqual(await accepted(), prior)
    assert.equal((await db.query("SELECT countries FROM sanctions_entries WHERE id='change'")).rows[0].countries, null)
  } finally {
    await db.query('DROP TRIGGER fixture_change_country ON sanctions_entries; DROP FUNCTION fixture_change_country()')
  }
})

test('each required source rejects an absent or stale export, backwards version, lost control or abnormal volume', async () => {
  const extras = Object.values(titles).flatMap((source, i) =>
    Array.from({ length: 10 }, (_, j) => row(`volume-${i}-${j}`, source)))
  const full = [...initial, ...extras]
  expectStatus(await sync(full), 0)
  const prior = await accepted()
  for (const [key, title] of Object.entries(titles)) {
    const control = controls.find(r => r.dataset === title)
    const replacedControl = full.map(r => r === control ? row('replacement', title) : r)
    const cases = [
      await sync(full, secondVersion, doc => { delete doc.sources[key] }),
      await sync(full, secondVersion, doc => { doc.sources[key].last_export = new Date(Date.now() - 120 * 3600000).toISOString() }),
      await sync(full, secondVersion, doc => { doc.sources[key].version = '20251101000000-fixture' }),
      await sync(replacedControl, secondVersion),
      await sync(full.map(r => r.id.startsWith('volume-') && r.dataset === title ? { ...r, dataset: 'Other' } : r), secondVersion),
    ]
    for (const result of cases) {
      expectStatus(result, 1)
      assert.ok(result.output.includes(key), result.output)
    }
    assert.deepEqual(await accepted(), prior)
  }
  const removedPerSource = full.filter(r => !r.id.startsWith('volume-') || !r.id.endsWith('-0'))
  // Exercise one authorized-size delta at a time to stay within the aggregate deletion limit.
  let retained = full
  for (const [i, title] of Object.values(titles).entries()) {
    retained = retained.filter(r => r.dataset !== title || removedPerSource.includes(r))
    expectStatus(await sync(retained, `2026120${i + 2}000000-fixture`), 0)
  }
})

test('per-source observations and forced repeat preserve aggregate provenance and age', async () => {
  const stamp = new Date(Date.now() - 2 * 3600000).toISOString()
  expectStatus(await sync(initial, firstVersion, doc => {
    doc.index.last_export = stamp
    for (const src of Object.values(doc.sources)) src.last_export = stamp
  }), 0)
  expectStatus(await sync(initial), 0)
  const prior = await accepted()
  assert.equal(prior.source_exported_at.toISOString(), stamp)
  const { rows } = await db.query("SELECT source_checks FROM sanctions_sync_log WHERE status='success' ORDER BY synced_at DESC LIMIT 1")
  for (const src of Object.values(rows[0].source_checks)) {
    assert.equal(src.version, null)
    assert.equal(src.observedVersion, firstVersion)
    assert.equal(src.exportedAt, stamp)
  }
  const altered = await sync(initial.map(r => r.id === 'change' ? { ...r, countries: 'sg' } : r))
  expectStatus(altered, 1)
  assert.match(altered.output, /checksum changed/)
  assert.deepEqual(await accepted(), prior)
  await db.query("UPDATE sanctions_sync_log SET source_exported_at=now()-interval '120 hours' WHERE status='success'")
  const expired = await sync(initial)
  expectStatus(expired, 1)
  assert.match(expired.output, /stale/)
})

test('source membership and control IDs alone cannot qualify unsearchable listings', async () => {
  const members = Object.entries(titles).flatMap(([key,title]) =>
    Array.from({ length: 80 }, (_, i) => row(`${key}-extra-${i}`, title)))
  const full = [...initial, ...members]
  const invalid = full.map(r => r.id.includes('-extra-') ? { ...r, sanctions: '\t\n ' } : r)
  const first = await sync(invalid)
  expectStatus(first, 1)
  for (const key of Object.keys(titles)) assert.match(first.output, new RegExp(key + ':.*screenable'))
  assert.equal(await accepted(), undefined)

  // Leave some legitimately unsearchable members in their original source.
  const mixed = full.map(r => r.id.endsWith('-0') ? { ...r, sanctions: '' } : r)
  expectStatus(await sync(mixed), 0)
  const prior = await accepted()
  const loss = await sync(invalid, secondVersion)
  expectStatus(loss, 1)
  for (const key of Object.keys(titles)) assert.match(loss.output, new RegExp(key + ':.*screenable'))
  assert.deepEqual(await accepted(), prior)
  const { rows: [readback] } = await db.query("SELECT count(*)::int AS hits FROM sanctions_entries WHERE id LIKE '%-extra-%' AND sanctions ~ '[^[:space:]]'")
  assert.equal(readback.hits, members.length - 4)

  const small = mixed.map(r => r.id.endsWith('-1') ? { ...r, sanctions: null } : r)
  expectStatus(await sync(small, secondVersion), 0)
  const { rows: [audit] } = await db.query("SELECT source_checks FROM sanctions_sync_log WHERE status='success' ORDER BY synced_at DESC LIMIT 1")
  for (const source of Object.values(audit.source_checks)) {
    assert.equal(source.removed, 0)
    assert.equal(source.screenableRemoved, 1)
    assert.equal(source.screenableCount, source.count - 2)
  }
})

test('source screenable exits reject even if total and number of hits stay constant', async () => {
  const ordinary = Array.from({ length: 200 }, (_, i) =>
    ({ ...row('member-' + i, titles.un_sc_sanctions), sanctions: i < 15 ? '' : 'Existing' }))
  expectStatus(await sync([...initial, ...ordinary]), 0)
  const prior = await accepted()
  const switched = ordinary.map((r, i) => i < 15 ? { ...r, sanctions: 'Added' }
    : i < 30 ? { ...r, schema: 'Security' } : r)
  const rejected = await sync([...initial, ...switched], secondVersion)
  expectStatus(rejected, 1)
  assert.match(rejected.output, /un_sc_sanctions: abnormal screenable removals/)
  assert.deepEqual(await accepted(), prior)
})

test('failed aggregate or child manifest preserves prior accepted rows', async () => {
  expectStatus(await sync(initial), 0)
  const prior = await accepted()
  for (const [edit, reason] of [
    [doc => { doc.index.result = 'failed' }, /aggregate/i],
    [doc => { doc.index.issue_levels = { error: 1 } }, /aggregate/i],
    [doc => { doc.sources.eu_fsf.result = 'failed' }, /eu_fsf/],
  ]) {
    const refused = await sync(initial, secondVersion, edit)
    expectStatus(refused, 1)
    assert.match(refused.output, reason)
    assert.deepEqual(await accepted(), prior)
  }
})

test('legacy valid version cannot move backwards before first verified acceptance', async () => {
  await db.query("INSERT INTO sanctions_sync_log(source,status,record_count,version) VALUES('opensanctions','success',6,$1)", [secondVersion])
  const prior = await accepted()
  const result = await sync(initial, firstVersion)
  expectStatus(result, 1)
  assert.match(result.output, /version moved backwards/)
  assert.deepEqual(await accepted(), prior)
})

test('readiness rejects absent accepted snapshot', () => { expectStatus(ready(), 1) })
test('readiness rejects a 120-hour-old accepted snapshot', async () => {
  expectStatus(await sync(initial), 0)
  expectStatus(ready(), 0)
  await db.query("UPDATE sanctions_sync_log SET source_exported_at=now()-interval '120 hours' WHERE status='success'")
  expectStatus(ready(), 1)
})

test('legacy 068 acceptance is unverified until complete same-version revalidation', async () => {
  expectStatus(await sync(initial), 0)
  const prior = await accepted()
  await db.query("UPDATE sanctions_sync_log SET export_checksum=NULL WHERE status='success'")
  expectStatus(ready(), 1)
  expectStatus(await sync(initial), 0)
  expectStatus(ready(), 0)
  const checked = await accepted()
  assert.equal(checked.version, prior.version)
  assert.equal(+checked.source_exported_at, +prior.source_exported_at)
})
