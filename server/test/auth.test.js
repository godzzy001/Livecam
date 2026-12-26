import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.DB_DRIVER = 'pglite'
process.env.PGLITE_DIR = ':memory:'
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent'
process.env.BCRYPT_ROUNDS = '4'

const {
  setupApp,
  resetData,
  resetLimits,
  agent,
  login,
  register,
  signedIn,
  csrfFrom,
  cookiePair,
  uniqueEmail,
} = await import('./helpers.js')

let app

before(async () => {
  ;({ app } = await setupApp())
})

beforeEach(async () => {
  await resetData()
  await resetLimits()
})

after(async () => {
  const { closeDb } = await import('../src/db/index.js')
  await closeDb()
})

test('health endpoint reports a live database', async () => {
  const res = await agent(app).get('/api/health')
  assert.equal(res.status, 200)
  assert.equal(res.body.ok, true)
  assert.equal(res.body.database.ok, true)
})

test('register rejects weak passwords and invalid emails', async () => {
  const client = agent(app)
  const weak = await client.post('/api/auth/register').send({
    name: 'Weak User',
    email: 'weak@example.test',
    password: 'short',
  })
  assert.equal(weak.status, 422)
  assert.equal(weak.body.error.code, 'validation_failed')
  assert.ok(weak.body.error.fields.password)

  const badEmail = await client.post('/api/auth/register').send({
    name: 'Bad Email',
    email: 'not-an-email',
    password: 'Correct-Horse-9',
  })
  assert.equal(badEmail.status, 422)
  assert.ok(badEmail.body.error.fields.email)
})

test('register creates a customer session, sets cookies and access token', async () => {
  const client = agent(app)
  const email = uniqueEmail('new')
  const res = await register(client, { email })
  assert.equal(res.status, 200)
  assert.equal(res.body.user.email, email)
  assert.equal(res.body.user.role, 'customer')
  assert.ok(res.body.accessToken)
  assert.ok(cookiePair(res, 'venox_rt'), 'refresh cookie should be httpOnly and set')
  assert.ok(csrfFrom(res), 'csrf cookie should be set')

  const me = await client.get('/api/account/me').set('Authorization', `Bearer ${res.body.accessToken}`)
  assert.equal(me.status, 200)
  assert.equal(me.body.user.email, email)
})

test('duplicate registration is rejected without leaking account details', async () => {
  const client = agent(app)
  const res = await register(client, { email: 'demo@venox.app' })
  assert.equal(res.status, 409)
  assert.equal(res.body.error.code, 'conflict')
})

test('login rejects wrong credentials generically and accepts the demo account', async () => {
  const client = agent(app)
  const bad = await login(client, 'demo@venox.app', 'wrong-password')
  assert.equal(bad.status, 401)
  assert.equal(bad.body.error.message, 'Incorrect email or password.')

  const ok = await login(client)
  assert.equal(ok.status, 200)
  assert.equal(ok.body.user.email, 'demo@venox.app')
  assert.equal(ok.body.user.role, 'customer')
})

test('unknown accounts take the same path as wrong passwords', async () => {
  const res = await login(agent(app), 'nobody@example.test', 'Correct-Horse-9')
  assert.equal(res.status, 401)
  assert.equal(res.body.error.message, 'Incorrect email or password.')
})

test('refresh rotates the token and rejects a replayed refresh token', async () => {
  const client = agent(app)
  const first = await login(client)
  assert.equal(first.status, 200)
  const csrf1 = csrfFrom(first)
  const rt1 = cookiePair(first, 'venox_rt')
  assert.ok(csrf1 && rt1)

  const refreshed = await client.post('/api/auth/refresh').set('X-CSRF-Token', csrf1)
  assert.equal(refreshed.status, 200)
  assert.ok(refreshed.body.accessToken)
  const csrf2 = csrfFrom(refreshed)
  const rt2 = cookiePair(refreshed, 'venox_rt')
  assert.ok(csrf2 && rt2)
  assert.notEqual(rt2, rt1, 'refresh token must rotate')

  // Replay the old refresh token with its matching CSRF token.
  const replay = await agent(app)
    .post('/api/auth/refresh')
    .set('Cookie', `${rt1}; venox_csrf=${csrf1}`)
    .set('X-CSRF-Token', csrf1)
  assert.equal(replay.status, 401)

  // Reuse detection must revoke the whole token family, including rt2.
  const afterReuse = await agent(app)
    .post('/api/auth/refresh')
    .set('Cookie', `${rt2}; venox_csrf=${csrf2}`)
    .set('X-CSRF-Token', csrf2)
  assert.equal(afterReuse.status, 401)
})

test('refresh without the CSRF header is rejected', async () => {
  const client = agent(app)
  const first = await login(client)
  assert.equal(first.status, 200)
  const res = await client.post('/api/auth/refresh')
  assert.equal(res.status, 403)
})

test('logout requires CSRF and invalidates the session', async () => {
  const client = agent(app)
  const first = await login(client)
  assert.equal(first.status, 200)
  const csrf = csrfFrom(first)
  const token = first.body.accessToken

  const noCsrf = await client.post('/api/auth/logout')
  assert.equal(noCsrf.status, 403)

  const logout = await client.post('/api/auth/logout').set('X-CSRF-Token', csrf)
  assert.equal(logout.status, 204)

  const me = await client.get('/api/account/me').set('Authorization', `Bearer ${token}`)
  assert.equal(me.status, 401)
})

test('MFA setup, enable and challenge login', async () => {
  const client = agent(app)
  const first = await login(client)
  assert.equal(first.status, 200)
  const token = first.body.accessToken

  const setup = await client
    .post('/api/auth/mfa/setup')
    .set('Authorization', `Bearer ${token}`)
  assert.equal(setup.status, 200)
  assert.ok(setup.body.secret)
  assert.ok(String(setup.body.qrDataUrl).startsWith('data:image/png'))

  const { totpCode } = await import('../src/crypto.js')
  const code = totpCode(setup.body.secret)

  const disabled = await client
    .post('/api/auth/mfa/enable')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: '000000' })
  assert.equal(disabled.status, 400)

  const enabled = await client
    .post('/api/auth/mfa/enable')
    .set('Authorization', `Bearer ${token}`)
    .send({ code })
  assert.equal(enabled.status, 200)

  // Fresh login now requires the second factor.
  const again = await login(agent(app))
  assert.equal(again.status, 200)
  assert.equal(again.body.mfaRequired, true)
  assert.ok(again.body.challengeToken)
  assert.equal(again.body.accessToken, undefined)

  const badCode = await agent(app)
    .post('/api/auth/mfa/verify')
    .send({ challengeToken: again.body.challengeToken, code: '000000' })
  assert.equal(badCode.status, 401)

  const nextCode = totpCode(setup.body.secret, { now: Date.now() + 30_000 })
  const verified = await agent(app)
    .post('/api/auth/mfa/verify')
    .send({ challengeToken: again.body.challengeToken, code: nextCode })
  assert.equal(verified.status, 200)
  assert.ok(verified.body.accessToken)
})

test('sensitive auth endpoints are rate limited', async () => {
  const client = agent(app)
  for (let i = 0; i < 5; i += 1) {
    const res = await client
      .post('/api/auth/forgot-password')
      .send({ email: `rate.${i}@example.test` })
    assert.equal(res.status, 202)
  }
  const blocked = await client
    .post('/api/auth/forgot-password')
    .send({ email: 'rate.blocked@example.test' })
  assert.equal(blocked.status, 429)
  assert.equal(blocked.body.error.code, 'rate_limited')
})

test('unknown API routes return a JSON 404', async () => {
  const res = await agent(app).get('/api/does-not-exist')
  assert.equal(res.status, 404)
  assert.equal(res.body.error.code, 'not_found')
})

test('security headers are present', async () => {
  const res = await agent(app).get('/api/health/live')
  assert.equal(res.headers['x-content-type-options'], 'nosniff')
  assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN')
  assert.equal(res.headers['referrer-policy'], 'no-referrer')
})

test('avatar uploads validate image bytes and can be saved to the profile', async () => {
  const client = agent(app)
  const created = await register(client, { email: uniqueEmail('avatar') })
  assert.equal(created.status, 200)
  const auth = { Authorization: `Bearer ${created.body.accessToken}` }

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  )
  const upload = await client
    .post('/api/account/avatar')
    .set(auth)
    .set('Content-Type', 'image/png')
    .send(png)
  assert.equal(upload.status, 201)
  assert.match(upload.body.url, /^\/uploads\/avatars\/[a-f0-9-]+\.png$/)

  const spoofed = await client
    .post('/api/account/avatar')
    .set(auth)
    .set('Content-Type', 'image/png')
    .send(Buffer.from('this is definitely not an image'))
  assert.equal(spoofed.status, 400)

  const saved = await client.patch('/api/account/me').set(auth).send({ avatar: upload.body.url })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.user.avatar, upload.body.url)
})

test('prototype user still has its seeded data after tests reset', async () => {
  const { client, token } = await signedIn(app)
  const policies = await client.get('/api/policies').set('Authorization', `Bearer ${token}`)
  assert.equal(policies.status, 200)
  assert.equal(policies.body.policies.length, 4)
})
