import crypto from 'node:crypto'
import { config } from '../config.js'
import { many, one, run, transaction } from '../db/index.js'
import { randomToken, sha256, timingSafeEqual } from '../crypto.js'
import { badRequest, conflict, forbidden, notFound } from '../errors.js'
import { displayDate, money } from '../lib/format.js'
import { pricePlan } from './plans.js'
import {
  applyRenewalInTx,
  createPolicyInTx,
  getPolicyRowForUser,
  serializePolicy,
} from './policies.js'
import { createNotification } from './notifications.js'
import { constructStripeEvent, getOrCreateStripeCustomer, getStripe, stripeEnabled } from './stripe.js'

const TXN_BASE = `SELECT t.*, pl.icon, pl.tone
                    FROM transactions t
                    LEFT JOIN policies p ON p.id = t.policy_id
                    LEFT JOIN plans pl ON pl.id = p.plan_id`

const POLICY_BASE = `SELECT p.*, pl.short_name, pl.name AS plan_name, pl.tagline, pl.icon, pl.tone
                       FROM policies p JOIN plans pl ON pl.id = p.plan_id`

function asArray(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function asObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return {}
    }
  }
  return {}
}

export function serializeTransaction(row) {
  if (!row) return null
  return {
    id: row.id,
    date: displayDate(row.created_at),
    title: row.title,
    policyId: row.policy_id || '',
    amount: money(row.amount_cents),
    method: row.method,
    status: row.status,
    icon: row.icon || 'card',
    tone: row.tone || 'mint',
    kind: row.kind,
    createdAt: row.created_at,
  }
}

export function serializeIntent(row) {
  if (!row) return null
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    amount: money(row.amount_cents),
    amountCents: Number(row.amount_cents),
    currency: row.currency,
    planId: row.plan_id,
    term: row.term,
    addons: asArray(row.addons),
    createdAt: row.created_at,
  }
}

function newTxnId() {
  return `TXN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
}

async function insertTransaction(
  tx,
  {
    userId,
    policyId,
    kind,
    title,
    amountCents,
    method,
    status = 'Paid',
    provider,
    providerPaymentId,
    intentId = null,
    failureReason = null,
  },
) {
  const id = newTxnId()
  await tx.query(
    `INSERT INTO transactions
      (id, user_id, policy_id, intent_id, kind, title, amount_cents, currency,
       method, status, provider, provider_payment_id, failure_reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'usd',$8,$9,$10,$11,$12)`,
    [
      id,
      userId,
      policyId,
      intentId,
      kind,
      title,
      amountCents,
      method,
      status,
      provider,
      providerPaymentId,
      failureReason,
    ],
  )
  return id
}

async function loadResultTx(tx, intentId) {
  const intentRow = (await tx.query('SELECT * FROM payment_intents WHERE id = $1', [intentId])).rows[0]
  const txn = intentRow?.transaction_id
    ? (await tx.query(`${TXN_BASE} WHERE t.id = $1`, [intentRow.transaction_id])).rows[0]
    : null
  const policyId = intentRow ? asObject(intentRow.metadata).policyId || txn?.policy_id : null
  const policyRow = policyId
    ? (await tx.query(`${POLICY_BASE} WHERE p.id = $1`, [policyId])).rows[0]
    : null
  return {
    intent: serializeIntent(intentRow),
    transaction: txn ? serializeTransaction(txn) : null,
    policy: policyRow ? serializePolicy(policyRow) : null,
  }
}

async function loadResult(intentId) {
  const intentRow = await one('SELECT * FROM payment_intents WHERE id = $1', [intentId])
  if (!intentRow) return null
  const txn = intentRow.transaction_id
    ? await one(`${TXN_BASE} WHERE t.id = $1`, [intentRow.transaction_id])
    : null
  const policyId = asObject(intentRow.metadata).policyId || txn?.policy_id
  const policyRow = policyId ? await one(`${POLICY_BASE} WHERE p.id = $1`, [policyId]) : null
  return {
    intent: serializeIntent(intentRow),
    transaction: txn ? serializeTransaction(txn) : null,
    policy: policyRow ? serializePolicy(policyRow) : null,
  }
}

/* ------------------------------------------------------------------ */
/* Idempotency                                                         */
/* ------------------------------------------------------------------ */

async function checkIdempotency(userId, scope, key, requestHash) {
  if (!key) return null
  const row = await one(
    'SELECT * FROM idempotency_keys WHERE user_id = $1 AND scope = $2 AND key = $3',
    [userId, scope, key],
  )
  if (!row) return null
  if (row.request_hash !== requestHash) {
    throw conflict('This idempotency key was already used for a different request.')
  }
  return row.response_body ? asObject(row.response_body) : null
}

async function saveIdempotency(tx, { userId, scope, key, requestHash, status, body }) {
  if (!key) return
  await tx.query(
    `INSERT INTO idempotency_keys (user_id, scope, key, request_hash, response_status, response_body)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (user_id, scope, key) DO NOTHING`,
    [userId, scope, key, requestHash, status, JSON.stringify(body)],
  )
}

/* ------------------------------------------------------------------ */
/* Purchases                                                           */
/* ------------------------------------------------------------------ */

async function ensurePlanNotOwned(userId, planId) {
  const existing = await one(
    `SELECT id FROM policies WHERE user_id = $1 AND plan_id = $2 AND status = 'active' LIMIT 1`,
    [userId, planId],
  )
  if (existing) throw conflict('You already have an active policy for this plan.')
}

export async function createSandboxIntent({ userId, planId, term, addonIds, idempotencyKey }) {
  if (config.payments.provider !== 'sandbox') throw forbidden('Sandbox payments are disabled.')
  const requestHash = sha256(JSON.stringify({ planId, term, addonIds }))
  const prior = await checkIdempotency(userId, 'intent', idempotencyKey, requestHash)
  if (prior) return prior

  const pricing = await pricePlan(planId, term, addonIds)
  await ensurePlanNotOwned(userId, planId)

  const intentId = crypto.randomUUID()
  const providerIntentId = `sbx_pi_${crypto.randomUUID()}`
  const clientSecret = `sbx_secret_${randomToken(24)}`

  const body = {
    id: intentId,
    provider: 'sandbox',
    status: 'requires_payment_method',
    clientSecret,
    amount: money(pricing.amountCents),
    amountCents: pricing.amountCents,
    currency: 'usd',
    planId,
    term,
    addons: pricing.addonIds,
  }

  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO payment_intents
        (id, user_id, plan_id, term, addons, amount_cents, currency, provider,
         provider_intent_id, client_secret, status, idempotency_key, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,'usd','sandbox',$7,$8,'requires_payment_method',$9,$10)`,
      [
        intentId,
        userId,
        planId,
        term,
        JSON.stringify(pricing.addonIds),
        pricing.amountCents,
        providerIntentId,
        clientSecret,
        idempotencyKey || null,
        JSON.stringify({ kind: 'purchase' }),
      ],
    )
    await saveIdempotency(tx, {
      userId,
      scope: 'intent',
      key: idempotencyKey,
      requestHash,
      status: 201,
      body,
    })
  })

  return body
}

async function methodLabelFor(userId, paymentMethodId) {
  if (paymentMethodId) {
    const method = await one('SELECT * FROM payment_methods WHERE id = $1 AND user_id = $2', [
      paymentMethodId,
      userId,
    ])
    if (!method) throw notFound('Payment method not found.')
    return `${method.brand} •••• ${method.last4}`
  }
  const primary = await one(
    'SELECT * FROM payment_methods WHERE user_id = $1 ORDER BY is_primary DESC, created_at ASC LIMIT 1',
    [userId],
  )
  return primary ? `${primary.brand} •••• ${primary.last4}` : 'Visa •••• 4242'
}

/**
 * Atomically finalize an intent. Must be called with already-prepared pricing
 * (no nested global DB queries inside the transaction, which also keeps
 * PGlite's single-connection engine deadlock-free).
 */
async function finalizeInsideTx(tx, intent, prepared, { providerPaymentId, methodLabel }) {
  const meta = asObject(intent.metadata)
  let policy
  let transactionId

  if (meta.kind === 'renewal') {
    const policyRow = prepared.policyRow
    transactionId = await insertTransaction(tx, {
      userId: intent.user_id,
      policyId: policyRow.id,
      kind: 'renewal',
      title: `${policyRow.plan_name} — Renewal premium`,
      amountCents: intent.amount_cents,
      method: methodLabel,
      provider: intent.provider,
      providerPaymentId,
      intentId: intent.id,
    })
    policy = await applyRenewalInTx(tx, {
      userId: intent.user_id,
      policy: policyRow,
      methodLabel,
    })
  } else {
    policy = await createPolicyInTx(tx, {
      userId: intent.user_id,
      pricing: prepared.pricing,
      methodLabel,
      autoRenew: true,
      holder: meta.holder || 'Venox member',
    })
    transactionId = await insertTransaction(tx, {
      userId: intent.user_id,
      policyId: policy.id,
      kind: 'purchase',
      title: `${prepared.pricing.plan.name} — ${intent.term} premium`,
      amountCents: intent.amount_cents,
      method: methodLabel,
      provider: intent.provider,
      providerPaymentId,
      intentId: intent.id,
    })
  }

  const nextMeta = { ...meta, policyId: policy.id }
  await tx.query(
    `UPDATE payment_intents
        SET status = 'succeeded', transaction_id = $2, metadata = $3, updated_at = now()
      WHERE id = $1`,
    [intent.id, transactionId, JSON.stringify(nextMeta)],
  )

  await createNotification(
    intent.user_id,
    {
      title: 'Payment received',
      body: `$${money(intent.amount_cents).toLocaleString()} paid successfully with ${methodLabel}.`,
      type: 'Payment',
      icon: 'card',
      tone: 'mint',
    },
    tx,
  )

  return loadResultTx(tx, intent.id)
}

async function prepare(intent) {
  const meta = asObject(intent.metadata)
  if (meta.kind === 'renewal') {
    const policyRow = await one(
      `${POLICY_BASE} WHERE p.id = $1 AND p.user_id = $2`,
      [meta.policyId, intent.user_id],
    )
    if (!policyRow) throw notFound('Policy not found.')
    return { policyRow }
  }
  const pricing = await pricePlan(intent.plan_id, intent.term, asArray(intent.addons))
  if (pricing.amountCents !== Number(intent.amount_cents)) {
    throw conflict('Payment amount does not match the current plan price.')
  }
  const metaHolder = meta.holder
  return { pricing: { ...pricing, holder: metaHolder } }
}

export async function confirmSandboxIntent({ userId, intentId, paymentMethodId, idempotencyKey }) {
  if (config.payments.provider !== 'sandbox') throw forbidden('Sandbox payments are disabled.')
  const requestHash = sha256(JSON.stringify({ intentId, paymentMethodId }))
  const prior = await checkIdempotency(userId, 'confirm', idempotencyKey, requestHash)
  if (prior) return prior

  const intent = await one(
    `SELECT * FROM payment_intents WHERE id = $1 AND user_id = $2 AND provider = 'sandbox'`,
    [intentId, userId],
  )
  if (!intent) throw notFound('Payment intent not found.')
  if (intent.status === 'succeeded') return loadResult(intent.id)
  if (!['requires_payment_method', 'processing'].includes(intent.status)) {
    throw conflict('This payment can no longer be completed.')
  }

  const prepared = await prepare(intent)
  const methodLabel = await methodLabelFor(userId, paymentMethodId)
  const providerPaymentId = `sbx_pay_${crypto.randomUUID()}`

  const result = await transaction(async (tx) => {
    const claimed = await tx.query(
      `UPDATE payment_intents SET status = 'processing', updated_at = now()
        WHERE id = $1 AND status = 'requires_payment_method'
        RETURNING *`,
      [intent.id],
    )
    if (!claimed.rows.length) {
      const fresh = (await tx.query('SELECT * FROM payment_intents WHERE id = $1', [intent.id])).rows[0]
      if (fresh?.status === 'succeeded') return loadResultTx(tx, intent.id)
      throw conflict('This payment can no longer be completed.')
    }
    const value = await finalizeInsideTx(tx, claimed.rows[0], prepared, {
      providerPaymentId,
      methodLabel,
    })
    await saveIdempotency(tx, {
      userId,
      scope: 'confirm',
      key: idempotencyKey,
      requestHash,
      status: 200,
      body: value,
    })
    return value
  })

  return result
}

/**
 * Finalize an intent from a trusted provider notification (webhook) or a
 * server-verified checkout return. Idempotent under concurrent delivery.
 */
export async function finalizeIntentById(intentId, { providerPaymentId, methodLabel }) {
  const intent = await one('SELECT * FROM payment_intents WHERE id = $1', [intentId])
  if (!intent) throw notFound('Payment intent not found.')
  if (intent.status === 'succeeded') return loadResult(intent.id)
  if (!['requires_payment_method', 'processing'].includes(intent.status)) {
    throw conflict('This payment can no longer be completed.')
  }
  const prepared = await prepare(intent)
  const label = methodLabel || 'Card payment'

  return transaction(async (tx) => {
    const claimed = await tx.query(
      `UPDATE payment_intents SET status = 'processing', updated_at = now()
        WHERE id = $1 AND status IN ('requires_payment_method', 'processing')
        RETURNING *`,
      [intent.id],
    )
    if (!claimed.rows.length) {
      const fresh = (await tx.query('SELECT * FROM payment_intents WHERE id = $1', [intent.id])).rows[0]
      if (fresh?.status === 'succeeded') return loadResultTx(tx, intent.id)
      throw conflict('This payment can no longer be completed.')
    }
    return finalizeInsideTx(tx, claimed.rows[0], prepared, {
      providerPaymentId,
      methodLabel: label,
    })
  })
}

/* ------------------------------------------------------------------ */
/* Stripe Checkout                                                     */
/* ------------------------------------------------------------------ */

export async function createStripeCheckout({
  userId,
  userRow,
  email,
  name,
  planId,
  term,
  addonIds,
  kind = 'purchase',
  policyId,
  idempotencyKey,
}) {
  if (!stripeEnabled()) throw forbidden('Stripe payments are not configured.')
  const stripe = getStripe()

  const requestHash = sha256(JSON.stringify({ planId, term, addonIds, kind, policyId }))
  const prior = await checkIdempotency(userId, 'checkout', idempotencyKey, requestHash)
  if (prior) return prior

  let amountCents
  let title
  let policyRow = null

  if (kind === 'renewal') {
    policyRow = await getPolicyRowForUser(userId, policyId)
    if (!policyRow) throw notFound('Policy not found.')
    if (policyRow.status === 'cancelled') throw badRequest('This policy is cancelled.')
    const plan = await one('SELECT name FROM plans WHERE id = $1', [policyRow.plan_id])
    title = `${plan?.name || 'Policy'} — Renewal premium`
    amountCents = Number(policyRow.premium_cents)
  } else {
    const pricing = await pricePlan(planId, term, addonIds)
    await ensurePlanNotOwned(userId, planId)
    amountCents = pricing.amountCents
    title = `${pricing.plan.name} — ${term} premium`
  }

  const intentId = crypto.randomUUID()
  const meta = {
    kind,
    holder: name,
    ...(policyId ? { policyId } : {}),
  }

  await run(
    `INSERT INTO payment_intents
      (id, user_id, plan_id, term, addons, amount_cents, currency, provider,
       status, idempotency_key, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,'usd','stripe','requires_payment_method',$7,$8)`,
    [
      intentId,
      userId,
      policyRow?.plan_id || planId,
      policyRow?.term || term,
      JSON.stringify(policyRow ? [] : addonIds),
      amountCents,
      idempotencyKey || null,
      JSON.stringify(meta),
    ],
  )

  const customerId = await getOrCreateStripeCustomer({
    userRow,
    email,
    name,
  })

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer: customerId || undefined,
      client_reference_id: userId,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: amountCents,
            product_data: { name: title },
          },
        },
      ],
      success_url: `${config.payments.stripeSuccessUrl}${config.payments.stripeSuccessUrl.includes('?') ? '&' : '?'}session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: config.payments.stripeCancelUrl,
      metadata: { intentId, userId, kind },
      payment_intent_data: { metadata: { intentId, userId, kind } },
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    })

    await run(
      `UPDATE payment_intents SET provider_intent_id = $2, updated_at = now() WHERE id = $1`,
      [intentId, session.id],
    )

    const body = {
      provider: 'stripe',
      intentId,
      sessionId: session.id,
      url: session.url,
    }

    await transaction(async (tx) => {
      await saveIdempotency(tx, {
        userId,
        scope: 'checkout',
        key: idempotencyKey,
        requestHash,
        status: 201,
        body,
      })
    })
    return body
  } catch (err) {
    await run(`UPDATE payment_intents SET status = 'failed', updated_at = now() WHERE id = $1`, [
      intentId,
    ])
    throw err
  }
}

async function stripeMethodLabel(session) {
  try {
    if (!session.payment_intent) return 'Card payment'
    const stripe = getStripe()
    const intent = await stripe.paymentIntents.retrieve(session.payment_intent, {
      expand: ['latest_charge'],
    })
    const card = intent.latest_charge?.payment_method_details?.card
    if (card?.brand && card?.last4) {
      return `${card.brand.charAt(0).toUpperCase()}${card.brand.slice(1)} •••• ${card.last4}`
    }
  } catch {
    /* never block payment confirmation on display metadata */
  }
  return 'Card payment'
}

export async function confirmStripeCheckout({ userId, sessionId }) {
  if (!stripeEnabled()) throw forbidden('Stripe payments are not configured.')
  const stripe = getStripe()
  const session = await stripe.checkout.sessions.retrieve(sessionId)
  if (session.metadata?.userId !== userId) throw forbidden()
  if (session.payment_status !== 'paid') throw conflict('Payment has not completed yet.')

  const intent = await one(
    `SELECT * FROM payment_intents WHERE provider_intent_id = $1 AND user_id = $2 AND provider = 'stripe'`,
    [session.id, userId],
  )
  if (!intent) throw notFound('Payment intent not found.')
  if (Number(session.amount_total) !== Number(intent.amount_cents)) {
    throw conflict('Payment amount mismatch.')
  }

  return finalizeIntentById(intent.id, {
    providerPaymentId: session.payment_intent || session.id,
    methodLabel: await stripeMethodLabel(session),
  })
}

/* ------------------------------------------------------------------ */
/* Sandbox renewals                                                    */
/* ------------------------------------------------------------------ */

export async function createSandboxRenewal({ userId, policyId, idempotencyKey }) {
  if (config.payments.provider !== 'sandbox') throw forbidden('Sandbox payments are disabled.')
  const policyRow = await one(`${POLICY_BASE} WHERE p.id = $1 AND p.user_id = $2`, [policyId, userId])
  if (!policyRow) throw notFound('Policy not found.')
  if (policyRow.status === 'cancelled') throw badRequest('This policy is cancelled.')

  const requestHash = sha256(JSON.stringify({ policyId }))
  const prior = await checkIdempotency(userId, 'renew', idempotencyKey, requestHash)
  if (prior) return prior

  const methodLabel = policyRow.payment_method_label || (await methodLabelFor(userId))
  const txnId = newTxnId()

  const result = await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO transactions
        (id, user_id, policy_id, kind, title, amount_cents, currency, method, status,
         provider, provider_payment_id)
       VALUES ($1,$2,$3,'renewal',$4,$5,'usd',$6,'Paid','sandbox',$7)`,
      [
        txnId,
        userId,
        policyId,
        `${policyRow.plan_name} — Renewal premium`,
        policyRow.premium_cents,
        methodLabel,
        `sbx_renew_${crypto.randomUUID()}`,
      ],
    )
    const policy = await applyRenewalInTx(tx, {
      userId,
      policy: policyRow,
      methodLabel,
    })
    const txn = (
      await tx.query(`${TXN_BASE} WHERE t.id = $1`, [txnId])
    ).rows[0]
    const value = { policy, transaction: serializeTransaction(txn) }
    await saveIdempotency(tx, {
      userId,
      scope: 'renew',
      key: idempotencyKey,
      requestHash,
      status: 200,
      body: value,
    })
    return value
  })

  return result
}

/* ------------------------------------------------------------------ */
/* Refunds                                                             */
/* ------------------------------------------------------------------ */

export async function refundPolicyPayment(userId, policyId) {
  const policy = await one(`${POLICY_BASE} WHERE p.id = $1 AND p.user_id = $2`, [policyId, userId])
  if (!policy) return null
  const paid = await one(
    `SELECT * FROM transactions
      WHERE policy_id = $1 AND user_id = $2 AND status = 'Paid'
      ORDER BY created_at DESC LIMIT 1`,
    [policyId, userId],
  )
  if (!paid) return null

  let providerPaymentId = `sbx_refund_${crypto.randomUUID()}`
  if (paid.provider === 'stripe' && paid.provider_payment_id && stripeEnabled()) {
    const stripe = getStripe()
    const refund = await stripe.refunds.create({ payment_intent: paid.provider_payment_id })
    providerPaymentId = refund.id
  }

  const result = await transaction(async (tx) => {
    const id = await insertTransaction(tx, {
      userId,
      policyId,
      kind: 'refund',
      title: `${policy.plan_name} — Refund`,
      amountCents: paid.amount_cents,
      method: paid.method,
      status: 'Refunded',
      provider: paid.provider,
      providerPaymentId,
    })
    await createNotification(
      userId,
      {
        title: 'Refund processed',
        body: `$${money(paid.amount_cents).toLocaleString()} refunded for ${policy.id}.`,
        type: 'Payment',
        icon: 'card',
        tone: 'mint',
      },
      tx,
    )
    const txn = (await tx.query(`${TXN_BASE} WHERE t.id = $1`, [id])).rows[0]
    return serializeTransaction(txn)
  })
  return result
}

/* ------------------------------------------------------------------ */
/* Payment methods                                                     */
/* ------------------------------------------------------------------ */

export function serializePaymentMethod(row) {
  return {
    id: row.id,
    brand: row.brand,
    last4: row.last4,
    exp: `${String(row.exp_month).padStart(2, '0')}/${String(row.exp_year).slice(-2)}`,
    primary: !!row.is_primary,
    provider: row.provider,
  }
}

export async function listPaymentMethods(userId) {
  const rows = await many(
    'SELECT * FROM payment_methods WHERE user_id = $1 ORDER BY is_primary DESC, created_at ASC',
    [userId],
  )
  return rows.map(serializePaymentMethod)
}

function luhnValid(digits) {
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i])
    if (double) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    double = !double
  }
  return sum % 10 === 0
}

function brandFor(digits) {
  if (/^4/.test(digits)) return 'Visa'
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard'
  if (/^3[47]/.test(digits)) return 'Amex'
  if (/^6/.test(digits)) return 'Discover'
  return 'Card'
}

function parseExpiry(exp) {
  const match = /^(\d{2})\/(\d{2})$/.exec(String(exp || '').trim())
  if (!match) return null
  const month = Number(match[1])
  const year = 2000 + Number(match[2])
  if (month < 1 || month > 12) return null
  const now = new Date()
  const end = new Date(Date.UTC(year, month, 1))
  if (end.getTime() <= now.getTime()) return null
  return { month, year }
}

export async function addPaymentMethod(userId, payload) {
  let brand
  let last4
  let exp
  let provider
  let providerMethodId

  if (config.payments.provider === 'sandbox') {
    const digits = String(payload.cardNumber || '').replace(/\D/g, '')
    if (digits.length < 13 || digits.length > 19 || !luhnValid(digits)) {
      throw badRequest('Card number is invalid.', { cardNumber: 'Enter a valid card number.' })
    }
    exp = parseExpiry(payload.exp)
    if (!exp) throw badRequest('Expiry date is invalid.', { exp: 'Use MM/YY and a future date.' })
    brand = brandFor(digits)
    last4 = digits.slice(-4)
    provider = 'sandbox'
    providerMethodId = `sbx_pm_${crypto.randomUUID()}`
    // digits, CVV and cardholder name are deliberately never persisted or logged.
  } else {
    if (!payload.paymentMethodId) {
      throw badRequest('A Stripe payment method token is required.')
    }
    const stripe = getStripe()
    const pm = await stripe.paymentMethods.retrieve(payload.paymentMethodId)
    if (!pm.card) throw badRequest('That payment method is not a card.')
    brand = pm.card.brand
    last4 = pm.card.last4
    exp = { month: pm.card.exp_month, year: pm.card.exp_year }
    provider = 'stripe'
    providerMethodId = pm.id
  }

  return transaction(async (tx) => {
    const existing = await tx.query('SELECT 1 FROM payment_methods WHERE user_id = $1 LIMIT 1', [
      userId,
    ])
    const primary = payload.primary === true || existing.rows.length === 0
    if (primary) {
      await tx.query('UPDATE payment_methods SET is_primary = false WHERE user_id = $1', [userId])
    }
    const id = crypto.randomUUID()
    await tx.query(
      `INSERT INTO payment_methods
        (id, user_id, provider, provider_method_id, brand, last4, exp_month, exp_year, is_primary)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, userId, provider, providerMethodId, brand, last4, exp.month, exp.year, primary],
    )
    const row = (await tx.query('SELECT * FROM payment_methods WHERE id = $1', [id])).rows[0]
    return serializePaymentMethod(row)
  })
}

export async function removePaymentMethod(userId, id) {
  return transaction(async (tx) => {
    const row = (await tx.query('SELECT * FROM payment_methods WHERE id = $1 AND user_id = $2', [
      id,
      userId,
    ])).rows[0]
    if (!row) throw notFound('Payment method not found.')
    await tx.query('DELETE FROM payment_methods WHERE id = $1 AND user_id = $2', [id, userId])
    if (row.is_primary) {
      const next = (await tx.query(
        'SELECT id FROM payment_methods WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1',
        [userId],
      )).rows[0]
      if (next) {
        await tx.query('UPDATE payment_methods SET is_primary = true WHERE id = $1', [next.id])
      }
    }
    return true
  })
}

export async function makePrimaryPaymentMethod(userId, id) {
  return transaction(async (tx) => {
    const row = (await tx.query('SELECT * FROM payment_methods WHERE id = $1 AND user_id = $2', [
      id,
      userId,
    ])).rows[0]
    if (!row) throw notFound('Payment method not found.')
    await tx.query('UPDATE payment_methods SET is_primary = false WHERE user_id = $1', [userId])
    await tx.query('UPDATE payment_methods SET is_primary = true WHERE id = $1 AND user_id = $2', [
      id,
      userId,
    ])
    return serializePaymentMethod({ ...row, is_primary: true })
  })
}

/* ------------------------------------------------------------------ */
/* Transactions                                                        */
/* ------------------------------------------------------------------ */

export async function listTransactions(userId) {
  const rows = await many(
    `${TXN_BASE} WHERE t.user_id = $1 ORDER BY t.created_at DESC LIMIT 200`,
    [userId],
  )
  return rows.map(serializeTransaction)
}

export async function getTransaction(userId, id) {
  const row = await one(`${TXN_BASE} WHERE t.id = $1 AND t.user_id = $2`, [id, userId])
  return serializeTransaction(row)
}

export async function listAllTransactions({ limit = 50, offset = 0 } = {}) {
  const rows = await many(`${TXN_BASE} ORDER BY t.created_at DESC LIMIT $1 OFFSET $2`, [
    limit,
    offset,
  ])
  return rows.map(serializeTransaction)
}

/* ------------------------------------------------------------------ */
/* Webhooks                                                            */
/* ------------------------------------------------------------------ */

async function recordWebhookEvent({ id, provider, type, payload }) {
  const result = await run(
    `INSERT INTO webhook_events (id, provider, event_type, payload)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (id) DO NOTHING`,
    [id, provider, type, JSON.stringify(payload)],
  )
  return result.rowCount > 0
}

async function markWebhookEvent(id, status, error = null) {
  await run(
    `UPDATE webhook_events SET status = $2, error = $3, processed_at = now() WHERE id = $1`,
    [id, status, error],
  )
}

export function signSandboxWebhook(rawBody, timestamp = Math.floor(Date.now() / 1000)) {
  const payload = `${timestamp}.${rawBody}`
  return `t=${timestamp},v1=${crypto
    .createHmac('sha256', config.payments.sandboxWebhookSecret)
    .update(payload)
    .digest('hex')}`
}

function verifySandboxSignature(rawBody, signature) {
  const parts = String(signature || '').split(',')
  const timestamp = Number(parts.find((p) => p.startsWith('t='))?.slice(2))
  const provided = parts.find((p) => p.startsWith('v1='))?.slice(3)
  if (!timestamp || !provided) return false
  if (Math.abs(Date.now() / 1000 - timestamp) > 300) return false
  const expected = crypto
    .createHmac('sha256', config.payments.sandboxWebhookSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex')
  return timingSafeEqual(expected, provided)
}

export async function handleSandboxWebhook(rawBody, signature) {
  if (config.payments.provider !== 'sandbox') throw forbidden('Sandbox webhooks are disabled.')
  if (!verifySandboxSignature(rawBody, signature)) {
    throw badRequest('Invalid webhook signature.')
  }
  let event
  try {
    event = JSON.parse(rawBody)
  } catch {
    throw badRequest('Invalid webhook payload.')
  }
  if (!event?.id || !event?.type) throw badRequest('Invalid webhook payload.')

  const fresh = await recordWebhookEvent({
    id: `sandbox_${event.id}`,
    provider: 'sandbox',
    type: event.type,
    payload: event,
  })
  if (!fresh) return { duplicate: true }

  try {
    if (event.type === 'payment.succeeded') {
      const intentId = event.data?.intentId
      if (!intentId) throw badRequest('Missing intent id.')
      await finalizeIntentById(intentId, {
        providerPaymentId: event.data?.paymentId || `sbx_pay_${crypto.randomUUID()}`,
        methodLabel: event.data?.methodLabel || 'Visa •••• 4242',
      })
    } else if (event.type === 'payment.failed') {
      const intentId = event.data?.intentId
      if (intentId) {
        await run(
          `UPDATE payment_intents SET status = 'failed', updated_at = now()
            WHERE id = $1 AND status IN ('requires_payment_method', 'processing')`,
          [intentId],
        )
      }
    }
    await markWebhookEvent(`sandbox_${event.id}`, 'processed')
    return { ok: true }
  } catch (err) {
    await markWebhookEvent(`sandbox_${event.id}`, 'failed', err.message)
    throw err
  }
}

export async function handleStripeWebhook(rawBody, signature) {
  if (!stripeEnabled()) throw forbidden('Stripe webhooks are disabled.')
  let event
  try {
    event = constructStripeEvent(rawBody, signature)
  } catch {
    throw badRequest('Invalid webhook signature.')
  }

  const fresh = await recordWebhookEvent({
    id: `stripe_${event.id}`,
    provider: 'stripe',
    type: event.type,
    payload: event,
  })
  if (!fresh) return { duplicate: true }

  const stripe = getStripe()
  try {
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      // Re-fetch from Stripe so a forged/replayed body can never satisfy us,
      // even if signature verification settings are misconfigured.
      const session = await stripe.checkout.sessions.retrieve(event.data.object.id)
      if (session.payment_status === 'paid') {
        const amountTotal = Number(session.amount_total)
        const intent = await one(
          `SELECT * FROM payment_intents WHERE provider_intent_id = $1 AND provider = 'stripe'`,
          [session.id],
        )
        if (intent && amountTotal === Number(intent.amount_cents)) {
          await finalizeIntentById(intent.id, {
            providerPaymentId: session.payment_intent || session.id,
            methodLabel: await stripeMethodLabel(session),
          })
        }
      }
    } else if (event.type === 'payment_intent.succeeded') {
      const pi = event.data.object
      const intentId = pi.metadata?.intentId
      const intent = intentId
        ? await one('SELECT * FROM payment_intents WHERE id = $1', [intentId])
        : await one(
            `SELECT * FROM payment_intents WHERE provider_intent_id = $1 AND provider = 'stripe'`,
            [pi.id],
          )
      if (intent) {
        await finalizeIntentById(intent.id, {
          providerPaymentId: pi.id,
          methodLabel: await stripeMethodLabel({ payment_intent: pi.id }),
        })
      }
    } else if (event.type === 'payment_intent.payment_failed') {
      const pi = event.data.object
      const intentId = pi.metadata?.intentId
      if (intentId) {
        await run(
          `UPDATE payment_intents SET status = 'failed', updated_at = now()
            WHERE id = $1 AND status IN ('requires_payment_method', 'processing')`,
          [intentId],
        )
      }
    } else if (event.type === 'charge.refunded') {
      const charge = event.data.object
      await run(
        `UPDATE transactions SET status = 'Refunded', updated_at = now()
          WHERE provider = 'stripe' AND provider_payment_id = $1`,
        [charge.payment_intent],
      )
    }
    await markWebhookEvent(`stripe_${event.id}`, 'processed')
    return { ok: true }
  } catch (err) {
    await markWebhookEvent(`stripe_${event.id}`, 'failed', err.message)
    throw err
  }
}
