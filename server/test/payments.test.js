import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.DB_DRIVER = 'pglite'
process.env.PGLITE_DIR = ':memory:'
process.env.LOG_LEVEL = 'silent'
process.env.BCRYPT_ROUNDS = '4'

const { setupApp, resetData, resetLimits, agent, register, uniqueEmail } = await import('./helpers.js')
const { signSandboxWebhook } = await import('../src/services/payments.js')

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

async function customer() {
  const client = agent(app)
  const res = await register(client, { email: uniqueEmail('pay') })
  assert.equal(res.status, 200)
  return { client, token: res.body.accessToken, user: res.body.user }
}

test('payment provider configuration is public and explicit', async () => {
  const res = await agent(app).get('/api/payments/config')
  assert.equal(res.status, 200)
  assert.equal(res.body.provider, 'sandbox')
})

test('payment methods store only brand, last four and expiry', async () => {
  const { client, token } = await customer()
  const auth = { Authorization: `Bearer ${token}` }

  const bad = await client
    .post('/api/payments/methods')
    .set(auth)
    .send({ cardNumber: '1234 5678 9012 3456', exp: '12/30' })
  assert.equal(bad.status, 400)

  const res = await client
    .post('/api/payments/methods')
    .set(auth)
    .send({ cardNumber: '4242 4242 4242 4242', exp: '12/30', primary: true })
  assert.equal(res.status, 201)
  assert.equal(res.body.method.brand, 'Visa')
  assert.equal(res.body.method.last4, '4242')
  assert.equal(res.body.method.exp, '12/30')
  assert.equal(res.body.method.primary, true)
  assert.equal(res.body.method.cardNumber, undefined)

  const { one } = await import('../src/db/index.js')
  const row = await one('SELECT * FROM payment_methods WHERE id = $1', [res.body.method.id])
  const stored = JSON.stringify(row)
  assert.ok(!stored.includes('4242424242424242'), 'full card number must never be stored')
  assert.ok(!stored.includes('4242 4242'), 'spaced card number must never be stored')

  const list = await client.get('/api/payments/methods').set(auth)
  assert.equal(list.status, 200)
  assert.equal(list.body.methods.length, 1)
  assert.equal(list.body.methods[0].last4, '4242')
})

test('sandbox purchase is idempotent and cannot double-charge the same plan', async () => {
  const { client, token } = await customer()
  const auth = { Authorization: `Bearer ${token}`, 'Idempotency-Key': 'idem-intent-0001' }

  const first = await client
    .post('/api/payments/intents')
    .set(auth)
    .send({ planId: 'travel', term: 'Annual', addons: [] })
  assert.equal(first.status, 201)
  assert.ok(first.body.intent.id)
  assert.equal(first.body.intent.provider, 'sandbox')

  const replay = await client
    .post('/api/payments/intents')
    .set(auth)
    .send({ planId: 'travel', term: 'Annual', addons: [] })
  assert.equal(replay.status, 201)
  assert.equal(replay.body.intent.id, first.body.intent.id)

  const mismatched = await client
    .post('/api/payments/intents')
    .set(auth)
    .send({ planId: 'medical', term: 'Annual', addons: [] })
  assert.equal(mismatched.status, 409)

  const confirmAuth = { Authorization: `Bearer ${token}`, 'Idempotency-Key': 'idem-confirm-0001' }
  const confirmed = await client
    .post(`/api/payments/intents/${first.body.intent.id}/confirm`)
    .set(confirmAuth)
    .send({})
  assert.equal(confirmed.status, 200)
  assert.ok(confirmed.body.policy.id)
  assert.ok(confirmed.body.transaction.id)
  assert.equal(confirmed.body.policy.planId, 'travel')

  const confirmAgain = await client
    .post(`/api/payments/intents/${first.body.intent.id}/confirm`)
    .set(confirmAuth)
    .send({})
  assert.equal(confirmAgain.status, 200)
  assert.equal(confirmAgain.body.transaction.id, confirmed.body.transaction.id)

  // The same plan can no longer be purchased while the policy is active.
  const duplicate = await client
    .post('/api/payments/intents')
    .set({ Authorization: `Bearer ${token}`, 'Idempotency-Key': 'idem-intent-0002' })
    .send({ planId: 'travel', term: 'Annual', addons: [] })
  assert.equal(duplicate.status, 409)

  const txns = await client.get('/api/payments/transactions').set(auth)
  assert.equal(txns.status, 200)
  assert.equal(txns.body.transactions.length, 1)
  assert.equal(txns.body.transactions[0].amount, first.body.intent.amount)
})

test('signed sandbox webhooks finalize an intent exactly once', async () => {
  const { client, token } = await customer()
  const auth = { Authorization: `Bearer ${token}` }

  const intent = await client
    .post('/api/payments/intents')
    .set({ ...auth, 'Idempotency-Key': 'idem-intent-webhook' })
    .send({ planId: 'life', term: 'Monthly', addons: [] })
  assert.equal(intent.status, 201)

  const event = {
    id: `evt_${Date.now()}`,
    type: 'payment.succeeded',
    data: { intentId: intent.body.intent.id, paymentId: 'sbx_pay_test_1' },
  }
  const raw = JSON.stringify(event)
  const signature = signSandboxWebhook(raw)

  const missing = await agent(app).post('/webhooks/sandbox').send(raw)
  assert.equal(missing.status, 400)

  const invalid = await agent(app)
    .post('/webhooks/sandbox')
    .set('Content-Type', 'application/json')
    .set('X-Venox-Signature', 't=1,v1=deadbeef')
    .send(raw)
  assert.equal(invalid.status, 400)

  const accepted = await agent(app)
    .post('/webhooks/sandbox')
    .set('Content-Type', 'application/json')
    .set('X-Venox-Signature', signature)
    .send(raw)
  assert.equal(accepted.status, 200)
  assert.equal(accepted.body.ok, true)

  const txns = await client.get('/api/payments/transactions').set(auth)
  assert.equal(txns.body.transactions.length, 1)
  assert.equal(txns.body.transactions[0].status, 'Paid')

  const replay = await agent(app)
    .post('/webhooks/sandbox')
    .set('Content-Type', 'application/json')
    .set('X-Venox-Signature', signature)
    .send(raw)
  assert.equal(replay.status, 200)
  assert.equal(replay.body.duplicate, true)

  const stillOne = await client.get('/api/payments/transactions').set(auth)
  assert.equal(stillOne.body.transactions.length, 1)
})

test('renewals require ownership and are recorded as renewal transactions', async () => {
  const { client, token } = await customer()
  const auth = { Authorization: `Bearer ${token}` }

  const intent = await client
    .post('/api/payments/intents')
    .set({ ...auth, 'Idempotency-Key': 'idem-renew-buy' })
    .send({ planId: 'gadget', term: 'Annual', addons: [] })
  const confirmed = await client
    .post(`/api/payments/intents/${intent.body.intent.id}/confirm`)
    .set({ ...auth, 'Idempotency-Key': 'idem-renew-confirm' })
    .send({})
  assert.equal(confirmed.status, 200)
  const policyId = confirmed.body.policy.id

  const renewed = await client
    .post(`/api/policies/${policyId}/renew`)
    .set({ ...auth, 'Idempotency-Key': 'idem-renew-0001' })
  assert.equal(renewed.status, 200)
  assert.equal(renewed.body.transaction.kind, 'renewal')
  // Renewing early extends from the existing expiry instead of resetting it.
  assert.ok(
    new Date(renewed.body.policy.expiresAt) > new Date(confirmed.body.policy.expiresAt),
    'renewal must extend the existing expiry date',
  )

  const stranger = await customer()
  const foreign = await stranger.client
    .post(`/api/policies/${policyId}/renew`)
    .set({ Authorization: `Bearer ${stranger.token}` })
  assert.equal(foreign.status, 404)
})
