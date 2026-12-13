/**
 * Fraud alert sync script.
 * Run directly: node scripts/sync-fraud-alerts.mjs
 * Or for a single source: node scripts/sync-fraud-alerts.mjs storagespoofing
 *
 * Scrapes industry blacklists and inserts into fraud_alerts table.
 * Source traceability: every row stores source_name + source_url.
 */

import pg from 'pg'

import { fraudScrapers, syncSource } from './lib/fraud-sources.mjs'

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required')
const target = process.argv[2] ?? 'all'
const selected = fraudScrapers.filter(item => target === 'all' || item.source === target)
if (!selected.length) throw new Error('Unknown fraud source')
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
try {
  for (const { source, fn } of selected) {
    const result = await syncSource(pool, source, fn)
    console.log(source, result.count, result.error ?? 'accepted')
    if (result.error) process.exitCode = 1
  }
} finally {
  await pool.end()
}
