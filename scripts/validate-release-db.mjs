import { readdir, readFile } from 'node:fs/promises'
import pg from 'pg'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required')
const validationDir = new URL('../db/validation/', import.meta.url)
const client = new pg.Client({ connectionString: databaseUrl })

try {
  await client.connect()
  await client.query('BEGIN READ ONLY')
  const files = (await readdir(validationDir)).filter(file => file.endsWith('.sql')).sort()
  let failures = 0
  for (const file of files) {
    const result = await client.query(await readFile(new URL(file, validationDir), 'utf8'))
    for (const query of Array.isArray(result) ? result : [result]) {
      // PostgreSQL COUNT returns bigint. Detail queries have zero rows on success.
      const counters = query.fields.filter(field => field.dataTypeID === 20)
      for (const row of query.rows) {
        if (counters.length === 0 || counters.some(field => String(row[field.name]) !== '0')) {
          failures++
          const detail = counters.map(field => `${field.name}=${row[field.name]}`).join(', ')
          console.error(`${file}: failed ${row.check_name ?? (detail || 'detail query')}`)
        }
      }
    }
  }
  if (failures) throw new Error(`${failures} database release checks failed`)
  console.log(`${files.length} database validation scripts passed`)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await client.end()
}
