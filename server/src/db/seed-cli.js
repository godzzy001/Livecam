/**
 * Standalone seed runner: `npm run seed`.
 * Applies migrations, then seeds plans, support content and (when enabled)
 * the demo account. Safe to run repeatedly — every insert is idempotent.
 */
import { initDb, runMigrations, closeDb } from './index.js'
import { seedDatabase } from './seed.js'
import { logger } from '../logger.js'

async function main() {
  await initDb()
  await runMigrations()
  await seedDatabase()
  logger.info('Database seed completed')
  await closeDb()
}

main().catch(async (err) => {
  logger.error({ err }, 'Seeding failed')
  try {
    await closeDb()
  } catch {
    /* ignore */
  }
  process.exitCode = 1
})
