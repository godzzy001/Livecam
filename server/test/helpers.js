import request from 'supertest'
import { initDb, runMigrations, truncateAll, run } from '../src/db/index.js'
import { seedDatabase } from '../src/db/seed.js'
import { createApp } from '../src/app.js'

/**
 * Shared test harness. Each test file runs in its own Node process, so the
 * in-memory PGlite instance is fully isolated per file.
 */
export async function setupApp() {
  await initDb()
  await runMigrations()
  await seedDatabase()
  const app = createApp()
  return { app, request: () => request(app) }
}

export async function resetData() {
  await truncateAll()
  await seedDatabase()
}

export async function resetLimits() {
  await run('DELETE FROM rate_limits')
}

export const agent = (app) => request.agent(app)

export function login(client, email = 'demo@venox.app', password = 'demo1234') {
  return client.post('/api/auth/login').send({ email, password })
}

export function register(client, { name = 'Test User', email, password = 'Correct-Horse-9' } = {}) {
  return client.post('/api/auth/register').send({ name, email, password })
}

export function setCookies(res) {
  return res.headers['set-cookie'] || []
}

export function cookiePair(res, name) {
  const raw = setCookies(res).find((value) => value.startsWith(`${name}=`))
  return raw ? raw.split(';')[0] : null
}

export function csrfFrom(res) {
  return cookiePair(res, 'venox_csrf')?.split('=')[1] || null
}

let counter = 0
export function uniqueEmail(prefix = 'user') {
  counter += 1
  return `${prefix}.${process.pid}.${counter}@example.test`
}

/** Build an authenticated agent plus its access token. */
export async function signedIn(app, options = {}) {
  const client = agent(app)
  const res = await login(client, options.email, options.password)
  if (res.status !== 200) {
    throw new Error(`Login failed in test setup: ${res.status} ${JSON.stringify(res.body)}`)
  }
  return {
    client,
    token: res.body.accessToken,
    user: res.body.user,
    csrf: csrfFrom(res),
    res,
  }
}
