import { readdir, readFile } from 'node:fs/promises'
import pg from 'pg'
import { migrationFiles } from './lib/postgres-migrations.mjs'
import { REQUIRED_SOURCES, SCREENING_SUBJECT_SCHEMAS, parseSdnControlImos } from './lib/sanctions-source-policy.mjs'
import { sourceMembersSql, missingSourceControls } from './lib/sanctions-snapshot-quality.mjs'
import { readAcceptedSnapshot } from './lib/accepted-sanctions-snapshot.mjs'

const args = process.argv.slice(2)
const ready = args.length === 1 && args[0] === '--ready'
if (args.length && !ready) throw new Error('Usage: node scripts/validate-release-db.mjs [--ready]')

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required')
const validationDir = new URL('../db/validation/', import.meta.url)
const client = new pg.Client({ connectionString: databaseUrl })

try {
  await client.connect()
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  const files = (await readdir(validationDir)).filter(file => file.endsWith('.sql')).sort()
  if (!files.length) throw new Error('No release validation SQL found')
  let failures = 0
  for (const file of files) {
    let result
    try {
      result = await client.query(await readFile(new URL(file, validationDir), 'utf8'))
    } catch (cause) {
      throw new Error(`${file}: ${cause.message}`, { cause })
    }
    for (const query of Array.isArray(result) ? result : [result]) {
      // COUNT returns bigint. Detail queries return zero rows on success.
      const counters = query.fields.filter(field => field.dataTypeID === 20)
      for (const row of query.rows) {
        if (!counters.length || counters.some(field => String(row[field.name]) !== '0')) {
          failures++
          const detail = counters.map(field => `${field.name}=${row[field.name]}`).join(', ')
          console.error(`${file}: failed ${row.check_name ?? (detail || 'detail query')}`)
        }
      }
    }
  }
  if (failures) throw new Error(`${failures} database release checks failed`)
  if (ready) {
    const recorded = new Set((await client.query('SELECT filename FROM schema_migrations')).rows.map(row => row.filename))
    const missing = (await migrationFiles()).filter(file => !recorded.has(file))
    if (missing.length) throw new Error('Missing migrations: ' + missing.join(', '))
    const snapshot = await readAcceptedSnapshot(client)
    if (snapshot.status !== 'current') throw new Error('Sanctions snapshot is ' + snapshot.status)
    const { rows: discrepancies } = await client.query(`
      WITH active AS (
        SELECT source_checks FROM sanctions_sync_log
        WHERE source='opensanctions' AND status='success'
        ORDER BY synced_at DESC LIMIT 1
      ), live AS (
        SELECT source AS title, count(*) AS total, count(*) FILTER (WHERE screenable) AS screenable_total
        FROM (${sourceMembersSql('sanctions_entries')}) members GROUP BY source
      )
      SELECT key FROM unnest($3::text[], $1::text[]) AS required(key, title)
      CROSS JOIN active LEFT JOIN live USING (title)
      WHERE live.total IS DISTINCT FROM (source_checks -> key ->> 'count')::bigint
         OR live.screenable_total IS DISTINCT FROM (source_checks -> key ->> 'screenableCount')::bigint
    `, [Object.values(REQUIRED_SOURCES), Object.values(SCREENING_SUBJECT_SCHEMAS).flat(), Object.keys(REQUIRED_SOURCES)])
    if (discrepancies.length) throw new Error('Active source count mismatch: ' + discrepancies.map(row => row.key).join(', '))
    const controlErrors = await missingSourceControls(client, 'sanctions_entries', parseSdnControlImos())
    if (controlErrors.length) throw new Error(controlErrors.join('; '))
    console.log('Ready with accepted sanctions version ' + snapshot.version)
  }
  await client.query('COMMIT')
  console.log(`${files.length} database validation scripts passed`)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await client.end()
}
