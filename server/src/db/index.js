import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { PGlite } from '@electric-sql/pglite'
import { config } from '../config.js'
import { logger } from '../logger.js'

const { Pool } = pg
const __dirname = path.dirname(fileURLToPath(import.meta.url))

const state = {
  kind: null,
  pool: null,
  pglite: null,
  ready: false,
  initPromise: null,
}

function normalize(result) {
  const rows = result?.rows ?? []
  return {
    rows,
    rowCount: result?.rowCount ?? result?.affectedRows ?? rows.length,
  }
}

function chooseDriver() {
  if (config.db.driver === 'pg') return 'pg'
  if (config.db.driver === 'pglite') return 'pglite'
  // "auto": a real DATABASE_URL always wins; otherwise use embedded PostgreSQL.
  return config.db.url ? 'pg' : 'pglite'
}

export async function initDb() {
  if (state.ready) return state
  if (state.initPromise) return state.initPromise

  state.initPromise = (async () => {
    const driver = chooseDriver()
    if (driver === 'pg') {
      if (!config.db.url) {
        throw new Error('DATABASE_URL is required when DB_DRIVER=pg.')
      }
      state.pool = new Pool({
        connectionString: config.db.url,
        max: config.db.poolMax,
        ssl: config.db.ssl,
        application_name: 'venox-api',
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
      })
      state.pool.on('error', (err) => logger.error({ err }, 'Idle PostgreSQL client error'))
      await state.pool.query('SELECT 1')
      state.kind = 'pg'
      logger.info('Connected to PostgreSQL')
    } else {
      const dir = config.isTest || config.db.pgliteDir === ':memory:' ? null : config.db.pgliteDir
      if (dir) fs.mkdirSync(dir, { recursive: true })
      state.pglite = dir ? new PGlite(dir) : new PGlite()
      await state.pglite.query('SELECT 1')
      state.kind = 'pglite'
      logger.info({ dir: dir || 'memory' }, 'Connected to embedded PostgreSQL (PGlite)')
    }
    state.ready = true
    return state
  })()

  return state.initPromise
}

export async function query(text, params = []) {
  await initDb()
  if (state.kind === 'pg') {
    return normalize(await state.pool.query(text, params))
  }
  return normalize(await state.pglite.query(text, params))
}

export async function exec(sql) {
  await initDb()
  if (state.kind === 'pg') return state.pool.query(sql)
  return state.pglite.exec(sql)
}

export async function one(text, params = []) {
  const result = await query(text, params)
  return result.rows[0] ?? null
}

export async function many(text, params = []) {
  const result = await query(text, params)
  return result.rows
}

export async function run(text, params = []) {
  const result = await query(text, params)
  return { rowCount: result.rowCount, rows: result.rows }
}

export async function transaction(fn) {
  await initDb()
  if (state.kind === 'pg') {
    const client = await state.pool.connect()
    try {
      await client.query('BEGIN')
      const tx = {
        query: async (text, params = []) => normalize(await client.query(text, params)),
        exec: (sql) => client.query(sql),
      }
      const value = await fn(tx)
      await client.query('COMMIT')
      return value
    } catch (err) {
      try {
        await client.query('ROLLBACK')
      } catch (rollbackErr) {
        logger.error({ err: rollbackErr }, 'Rollback failed')
      }
      throw err
    } finally {
      client.release()
    }
  }

  return state.pglite.transaction(async (tx) => {
    const wrapper = {
      query: async (text, params = []) => normalize(await tx.query(text, params)),
      exec: (sql) => tx.exec(sql),
    }
    return fn(wrapper)
  })
}

export async function runMigrations() {
  await initDb()
  const dir = path.join(__dirname, 'migrations')
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
  await exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `)
  const applied = new Set((await many('SELECT version FROM schema_migrations')).map((r) => r.version))

  for (const file of files) {
    if (applied.has(file)) continue
    const sql = fs.readFileSync(path.join(dir, file), 'utf8')
    logger.info({ migration: file }, 'Applying migration')
    await transaction(async (tx) => {
      await tx.exec(sql)
      await tx.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file])
    })
  }
}

export async function dbHealth() {
  try {
    const start = Date.now()
    await query('SELECT 1 AS ok')
    return { ok: true, driver: state.kind, latencyMs: Date.now() - start }
  } catch (err) {
    return { ok: false, driver: state.kind, error: err.message }
  }
}

export async function closeDb() {
  if (state.kind === 'pg' && state.pool) await state.pool.end()
  if (state.kind === 'pglite' && state.pglite) await state.pglite.close()
  state.ready = false
  state.kind = null
  state.pool = null
  state.pglite = null
  state.initPromise = null
}

/** Test helper — removes all application rows without dropping the schema. */
export async function truncateAll() {
  const tables = [
    'audit_logs', 'rate_limits', 'idempotency_keys', 'webhook_events',
    'support_messages', 'support_tickets', 'notifications', 'payment_methods',
    'payment_intents', 'transactions', 'claim_documents', 'claim_timeline', 'claims',
    'policies', 'one_time_tokens', 'sessions', 'user_settings', 'users',
    'faqs', 'support_topics', 'plans',
  ]
  for (const table of tables) {
    await exec(`DELETE FROM ${table}`)
  }
}
