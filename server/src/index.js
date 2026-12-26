import http from 'node:http'
import { config } from './config.js'
import { createApp } from './app.js'
import { initDb, runMigrations, closeDb } from './db/index.js'
import { seedDatabase } from './db/seed.js'
import { cleanupSessions } from './security/tokens.js'
import { logger } from './logger.js'

async function main() {
  await initDb()
  await runMigrations()

  if (process.env.SKIP_SEED !== 'true') {
    await seedDatabase()
    logger.info('Database seed completed')
  }

  // Periodic cleanup of expired sessions/tokens/rate-limit buckets.
  const cleanupTimer = setInterval(() => {
    cleanupSessions().catch((err) => logger.warn({ err }, 'Session cleanup failed'))
  }, 60 * 60_000)
  cleanupTimer.unref()

  const app = createApp()
  const server = http.createServer(app)

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(config.port, config.host, () => {
      server.off('error', reject)
      resolve()
    })
  })

  logger.info(
    { host: config.host, port: config.port, env: config.env, payments: config.payments.provider },
    `Venox API listening on http://${config.host}:${config.port}`,
  )

  let shuttingDown = false
  async function shutdown(signal) {
    if (shuttingDown) return
    shuttingDown = true
    logger.info({ signal }, 'Shutting down')
    clearInterval(cleanupTimer)
    const force = setTimeout(() => process.exit(1), 10_000)
    force.unref()
    await new Promise((resolve) => server.close(resolve))
    try {
      await closeDb()
    } catch (err) {
      logger.error({ err }, 'Error closing database')
    }
    process.exit(0)
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('unhandledRejection', (err) => {
    logger.error({ err }, 'Unhandled promise rejection')
  })
  process.on('uncaughtException', (err) => {
    logger.error({ err }, 'Uncaught exception')
    shutdown('uncaughtException')
  })
}

main().catch((err) => {
  logger.error({ err }, 'Failed to start Venox API')
  process.exitCode = 1
})
