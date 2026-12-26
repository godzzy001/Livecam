import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.DB_DRIVER = 'pglite'
process.env.PGLITE_DIR = ':memory:'
process.env.LOG_LEVEL = 'silent'
process.env.BCRYPT_ROUNDS = '4'

const { setupApp, resetData, resetLimits, agent, login, register, signedIn, uniqueEmail } =
  await import('./helpers.js')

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

async function demoResources() {
  const { client, token } = await signedIn(app)
  const auth = { Authorization: `Bearer ${token}` }
  const [policies, claims, transactions] = await Promise.all([
    client.get('/api/policies').set(auth),
    client.get('/api/claims').set(auth),
    client.get('/api/payments/transactions').set(auth),
  ])
  return {
    client,
    token,
    policyId: policies.body.policies[0].id,
    claimId: claims.body.claims[0].id,
    transactionId: transactions.body.transactions[0].id,
  }
}

test('unauthenticated requests are rejected', async () => {
  const res = await agent(app).get('/api/policies')
  assert.equal(res.status, 401)
  assert.equal(res.body.error.code, 'unauthorized')
})

test('a customer cannot read or mutate another customer\'s records', async () => {
  const { policyId, claimId, transactionId } = await demoResources()

  const attacker = agent(app)
  const created = await register(attacker, { email: uniqueEmail('attacker') })
  assert.equal(created.status, 200)
  const auth = { Authorization: `Bearer ${created.body.accessToken}` }

  const readPolicy = await attacker.get(`/api/policies/${policyId}`).set(auth)
  assert.equal(readPolicy.status, 404)

  const patchPolicy = await attacker
    .patch(`/api/policies/${policyId}`)
    .set(auth)
    .send({ holder: 'Attacker' })
  assert.equal(patchPolicy.status, 404)

  const renew = await attacker.post(`/api/policies/${policyId}/renew`).set(auth)
  assert.equal(renew.status, 404)

  const cancel = await attacker.post(`/api/policies/${policyId}/cancel`).set(auth)
  assert.equal(cancel.status, 404)

  const readClaim = await attacker.get(`/api/claims/${claimId}`).set(auth)
  assert.equal(readClaim.status, 404)

  const withdraw = await attacker.post(`/api/claims/${claimId}/withdraw`).set(auth)
  assert.equal(withdraw.status, 404)

  const readTxn = await attacker.get(`/api/payments/transactions/${transactionId}`).set(auth)
  assert.equal(readTxn.status, 404)

  const claimOnForeignPolicy = await attacker
    .post('/api/claims')
    .set(auth)
    .send({
      policyId,
      type: 'Other',
      title: 'Attempted claim',
      description: 'This must not attach to another user policy.',
      amount: 100,
      date: '2026-01-01',
      priority: 'Standard',
    })
  assert.equal(claimOnForeignPolicy.status, 404)
})

test('support tickets are isolated between customers', async () => {
  const { client, token } = await signedIn(app)
  const ticketRes = await client
    .post('/api/support/tickets')
    .set('Authorization', `Bearer ${token}`)
    .send({
      subject: 'Need help with my policy',
      topic: 'Policies',
    })
  assert.equal(ticketRes.status, 201)
  const ticketId = ticketRes.body.ticket.id

  const attacker = agent(app)
  const created = await register(attacker, { email: uniqueEmail('ticket') })
  const auth = { Authorization: `Bearer ${created.body.accessToken}` }

  const read = await attacker.get(`/api/support/tickets/${ticketId}`).set(auth)
  assert.equal(read.status, 404)

  const reply = await attacker
    .post(`/api/support/tickets/${ticketId}/messages`)
    .set(auth)
    .send({ body: 'Let me in' })
  assert.equal(reply.status, 404)
})

test('customer tokens cannot reach admin or staff endpoints', async () => {
  const { client, token } = await signedIn(app)
  const auth = { Authorization: `Bearer ${token}` }

  const stats = await client.get('/api/admin/stats').set(auth)
  assert.equal(stats.status, 403)

  const users = await client.get('/api/admin/users').set(auth)
  assert.equal(users.status, 403)

  const queue = await client.get('/api/support/staff/queue').set(auth)
  assert.equal(queue.status, 403)
})

test('support agents may use the staff queue but not the admin console', async () => {
  const created = await register(agent(app), { email: uniqueEmail('agent') })
  const userId = created.body.user.id

  const { run } = await import('../src/db/index.js')
  await run(`UPDATE users SET role = 'support_agent' WHERE id = $1`, [userId])

  // Existing tokens carry the old role and must be rejected after a role change.
  const stale = await agent(app)
    .get('/api/support/staff/queue')
    .set('Authorization', `Bearer ${created.body.accessToken}`)
  assert.equal(stale.status, 401)

  const freshClient = agent(app)
  const fresh = await login(freshClient, created.body.user.email, 'Correct-Horse-9')
  assert.equal(fresh.status, 200)
  assert.equal(fresh.body.user.role, 'support_agent')
  const auth = { Authorization: `Bearer ${fresh.body.accessToken}` }

  const queue = await freshClient.get('/api/support/staff/queue').set(auth)
  assert.equal(queue.status, 200)

  const stats = await freshClient.get('/api/admin/stats').set(auth)
  assert.equal(stats.status, 403)
})

test('admins can read the console and cannot change their own role', async () => {
  const { run } = await import('../src/db/index.js')
  await run(`UPDATE users SET role = 'admin'`)

  const client = agent(app)
  const res = await login(client)
  assert.equal(res.status, 200)
  assert.equal(res.body.user.role, 'admin')
  const auth = { Authorization: `Bearer ${res.body.accessToken}` }

  const stats = await client.get('/api/admin/stats').set(auth)
  assert.equal(stats.status, 200)
  assert.ok(stats.body.stats.users >= 1)

  const selfDemote = await client
    .patch(`/api/admin/users/${res.body.user.id}`)
    .set(auth)
    .send({ role: 'customer' })
  assert.equal(selfDemote.status, 403)
})

test('only the demo account can reset demo data', async () => {
  const stranger = agent(app)
  const created = await register(stranger, { email: uniqueEmail('devreset') })
  const denied = await stranger
    .post('/api/dev/reset-demo')
    .set('Authorization', `Bearer ${created.body.accessToken}`)
  assert.equal(denied.status, 403)

  const demo = await signedIn(app)
  const allowed = await demo.client
    .post('/api/dev/reset-demo')
    .set('Authorization', `Bearer ${demo.token}`)
  assert.equal(allowed.status, 204)
  assert.equal(demo.user.isDemo, true)
  assert.equal(created.body.user.isDemo, false)
})

test('role escalation through profile updates is impossible', async () => {
  const client = agent(app)
  const created = await register(client, { email: uniqueEmail('escalate') })
  const res = await client
    .patch('/api/account/me')
    .set('Authorization', `Bearer ${created.body.accessToken}`)
    .send({ name: 'Still Customer', role: 'admin', id: '00000000-0000-0000-0000-000000000000' })
  assert.equal(res.status, 200)
  assert.equal(res.body.user.role, 'customer')
  assert.notEqual(res.body.user.id, '00000000-0000-0000-0000-000000000000')
})
