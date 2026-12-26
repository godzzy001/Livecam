import express from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth.js'
import { validate, safeText } from '../security/validate.js'
import { audit } from '../services/audit.js'
import {
  cancelPolicy,
  getPolicy,
  listPolicies,
  updatePolicy,
} from '../services/policies.js'
import { createSandboxRenewal, createStripeCheckout } from '../services/payments.js'
import { config } from '../config.js'
import { decrypt } from '../crypto.js'
import { notFound } from '../errors.js'

const router = express.Router()
router.use(requireAuth)

const policyId = z.string().trim().regex(/^[A-Za-z0-9-]{4,64}$/, 'Invalid policy id.')

const updateSchema = z.object({
  holder: safeText(120, 2).optional(),
  autoRenew: z.boolean().optional(),
})

router.get('/', async (req, res) => {
  res.json({ policies: await listPolicies(req.user.id) })
})

router.get('/:id', async (req, res) => {
  const id = policyId.parse(req.params.id)
  const policy = await getPolicy(req.user.id, id)
  if (!policy) throw notFound('Policy not found.')
  res.json({ policy })
})

router.patch('/:id', validate({ body: updateSchema }), async (req, res) => {
  const id = policyId.parse(req.params.id)
  const policy = await updatePolicy(req.user.id, id, req.body)
  await audit(req, {
    action: 'policy.updated',
    entityType: 'policy',
    entityId: id,
    metadata: { fields: Object.keys(req.body) },
  })
  res.json({ policy })
})

router.post('/:id/cancel', async (req, res) => {
  const id = policyId.parse(req.params.id)
  const policy = await cancelPolicy(req.user.id, id)
  await audit(req, { action: 'policy.cancelled', entityType: 'policy', entityId: id })
  res.json({ policy })
})

router.post(
  '/:id/renew',
  async (req, res) => {
    const id = policyId.parse(req.params.id)
    const existing = await getPolicy(req.user.id, id)
    if (!existing) throw notFound('Policy not found.')

    if (config.payments.provider === 'stripe') {
      const checkout = await createStripeCheckout({
        userId: req.user.id,
        userRow: req.userRow,
        email: decrypt(req.userRow.email_enc),
        name: req.user.name,
        planId: existing.planId,
        term: existing.term,
        addonIds: [],
        kind: 'renewal',
        policyId: id,
        idempotencyKey: req.get('idempotency-key') || null,
      })
      await audit(req, { action: 'policy.renewal_started', entityType: 'policy', entityId: id })
      return res.status(201).json({ checkout })
    }

    const result = await createSandboxRenewal({
      userId: req.user.id,
      policyId: id,
      idempotencyKey: req.get('idempotency-key') || null,
    })
    await audit(req, { action: 'policy.renewed', entityType: 'policy', entityId: id })
    res.json(result)
  },
)

export default router
