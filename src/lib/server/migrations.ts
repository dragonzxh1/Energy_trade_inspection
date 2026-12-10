import { migrateDatabase } from '../../../scripts/lib/postgres-migrations.mjs'

export function applyMigrations() {
  return migrateDatabase({ attempts: 10 })
}
