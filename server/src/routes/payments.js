import express from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth.js'
import { rateLimit } from '../security/rateLimit.js'
import { validate, safeText } from '../security/validate.js'
import { audit } from '../services/audit.js'
import {
  addPaymentMethod,
  confirmSandboxIntent,
  confirmStripeCheckout,
  createSandboxIntent,
  createStripeCheckout,
  getTransaction,
  listPaymentMethods,
  listTransactions,
  makePrimaryPaymentMethod,
  removePaymentMethod,
} from '../services/payments.js'
import { config } from '../config.js'
import { decrypt } from '../crypto.js'
import { notFound } from '../errors.js'

const router = express.Router()

router.get('/config', (_req, res) => {
  res.json({ provider: config.payments.provider })
})

router.use(requireAuth)
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const planId = z.string().trim().regex(/^[a-z0-9-]{2,64}$/, 'Invalid plan.')
const term = z.enum(['Monthly', 'Annual'])
const addons = z.array(z.string().trim().min(1).max(64)).max(12).default([])
const idempotencyKey = z
  .string()
  .trim()
  .min(8)
  .max(100)
  .regex(/^[A-Za-z0-9._:-]+$/, 'Invalid idempotency key.')
  .optional()

function idem(req) {
  const raw = req.get('idempotency-key')
  if (!raw) return null
  return idempotencyKey.parse(raw)
}

/* ------------------------------------------------------------------ */
/* Sandbox intents (development / test only — disabled in production)  */
/* ------------------------------------------------------------------ */

router.post(
  '/intents',
  rateLimit({ name: 'payment-intent', limit: 30, windowMs: 10 * 60_000 }),
  validate({
    body: z.object({ planId, term: term.default('Annual'), addons }),
  }),
  async (req, res) => {
    const intent = await createSandboxIntent({
      userId: req.user.id,
      planId: req.body.planId,
      term: req.body.term,
      addonIds: req.body.addons,
      idempotencyKey: idem(req),
    })
    res.status(201).json({ intent })
  },
)

router.post(
  '/intents/:id/confirm',
  rateLimit({ name: 'payment-confirm', limit: 30, windowMs: 10 * 60_000 }),
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ paymentMethodId: z.string().uuid().optional() }).default({}),
  }),
  async (req, res) => {
    const result = await confirmSandboxIntent({
      userId: req.user.id,
      intentId: req.params.id,
      paymentMethodId: req.body.paymentMethodId,
      idempotencyKey: idem(req),
    })
    await audit(req, {
      action: 'payment.confirmed',
      entityType: 'transaction',
      entityId: result.transaction?.id,
      metadata: { intentId: req.params.id, policyId: result.policy?.id },
    })
    res.json(result)
  },
)

/* ------------------------------------------------------------------ */
/* Stripe Checkout                                                     */
/* ------------------------------------------------------------------ */

router.post(
  '/checkout',
  rateLimit({ name: 'checkout-create', limit: 30, windowMs: 10 * 60_000 }),
  validate({
    body: z.object({
      kind: z.enum(['purchase', 'renewal']).default('purchase'),
      planId: planId.optional(),
      term: term.optional(),
      addons: addons.optional(),
      policyId: z.string().trim().max(64).optional(),
    }),
  }),
  async (req, res) => {
    const checkout = await createStripeCheckout({
      userId: req.user.id,
      userRow: req.userRow,
      email: decrypt(req.userRow.email_enc),
      name: req.user.name,
      kind: req.body.kind,
      planId: req.body.planId,
      term: req.body.term || 'Annual',
      addonIds: req.body.addons || [],
      policyId: req.body.policyId,
      idempotencyKey: idem(req),
    })
    await audit(req, {
      action: 'payment.checkout_created',
      entityType: 'payment_intent',
      entityId: checkout.intentId,
    })
    res.status(201).json({ checkout })
  },
)

router.post(
  '/checkout/confirm',
  rateLimit({ name: 'checkout-confirm', limit: 30, windowMs: 10 * 60_000 }),
  validate({ body: z.object({ sessionId: z.string().trim().min(8).max(300) }) }),
  async (req, res) => {
    const result = await confirmStripeCheckout({
      userId: req.user.id,
      sessionId: req.body.sessionId,
    })
    await audit(req, {
      action: 'payment.checkout_confirmed',
      entityType: 'transaction',
      entityId: result.transaction?.id,
    })
    res.json(result)
  },
)

/* ------------------------------------------------------------------ */
/* Transactions                                                        */
/* ------------------------------------------------------------------ */

router.get('/transactions', async (req, res) => {
  res.json({ transactions: await listTransactions(req.user.id) })
})

router.get('/transactions/:id', async (req, res) => {
  const id = z.string().trim().min(3).max(64).parse(req.params.id)
  const transaction = await getTransaction(req.user.id, id)
  if (!transaction) throw notFound('Transaction not found.')
  res.json({ transaction })
})

/* ------------------------------------------------------------------ */
/* Payment methods                                                     */
/* ------------------------------------------------------------------ */

const methodSchema = z.object({
  paymentMethodId: z.string().trim().min(4).max(200).optional(),
  cardNumber: z.string().trim().max(32).optional(),
  exp: z.string().trim().max(7).optional(),
  primary: z.boolean().optional(),
})

router.get('/methods', async (req, res) => {
  res.json({ methods: await listPaymentMethods(req.user.id) })
})

router.post(
  '/methods',
  rateLimit({ name: 'payment-method-add', limit: 20, windowMs: 60 * 60_000 }),
  validate({ body: methodSchema }),
  async (req, res) => {
    const method = await addPaymentMethod(req.user.id, req.body)
    await audit(req, {
      action: 'payment_method.added',
      entityType: 'payment_method',
      entityId: method.id,
      metadata: { brand: method.brand, last4: method.last4 },
    })
    res.status(201).json({ method })
  },
)

router.delete(
  '/methods/:id',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res) => {
    await removePaymentMethod(req.user.id, req.params.id)
    await audit(req, {
      action: 'payment_method.removed',
      entityType: 'payment_method',
      entityId: req.params.id,
    })
    res.status(204).end()
  },
)

router.post(
  '/methods/:id/primary',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res) => {
    const method = await makePrimaryPaymentMethod(req.user.id, req.params.id)
    await audit(req, {
      action: 'payment_method.primary',
      entityType: 'payment_method',
      entityId: req.params.id,
    })
    res.json({ method })
  },
)

export { safeText }
export default router
