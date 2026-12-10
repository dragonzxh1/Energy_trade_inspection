import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'

export const migrationsDir = path.resolve('db/migrations')

export async function migrationFiles(directory = migrationsDir) {
  const files = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()
  if (!files.length) throw new Error('No SQL migrations found in ' + directory)
  return files
}

export async function migrateDatabase({ connectionString = process.env.DATABASE_URL, attempts = 1 } = {}) {
  if (!connectionString) throw new Error('DATABASE_URL is required for migrations')

  let client
  for (let attempt = 1; attempt <= attempts; attempt++) {
    client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 })
    try {
      await client.connect()
      break
    } catch (error) {
      await client.end().catch(() => {})
      if (attempt === attempts) throw error
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
  }

  // Use a dedicated connection. Long index builds should not inherit the HTTP pool timeout.
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(402601)')
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`)
    const applied = new Set((await client.query('SELECT filename FROM schema_migrations')).rows.map(row => row.filename))
    for (const file of await migrationFiles()) {
      if (applied.has(file)) continue
      const sql = (await readFile(path.join(migrationsDir, file), 'utf8')).replace(/^\uFEFF/, '')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file])
      } catch (cause) {
        throw new Error(`Migration ${file} failed: ${cause.message}`, { cause })
      }
      console.log('[migrations] applied ' + file)
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    await client.end()
  }
}
