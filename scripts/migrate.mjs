import { migrateDatabase } from './lib/postgres-migrations.mjs'

try {
  if (process.argv[2] === '--next-env') {
    // Match Next production precedence before PM2 can start listening.
    const { default: nextEnv } = await import('@next/env')
    nextEnv.loadEnvConfig(process.cwd(), false)
  }
  await migrateDatabase()
  console.log('migrations complete')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
