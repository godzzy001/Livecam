import express from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth.js'
import { rateLimit } from '../security/rateLimit.js'
import { validate, safeText } from '../security/validate.js'
import { audit } from '../services/audit.js'
import {
  addClaimDocuments,
  createClaim,
  getClaim,
  listClaimDocuments,
  listClaims,
  withdrawClaim,
} from '../services/claims.js'
import { notFound } from '../errors.js'

const router = express.Router()
router.use(requireAuth)

const policyId = z.string().trim().regex(/^[A-Za-z0-9-]{4,64}$/, 'Invalid policy id.')
const claimId = z.string().trim().regex(/^CLM-[A-Za-z0-9-]{4,40}$/, 'Invalid claim id.')

const createSchema = z.object({
  policyId,
  type: safeText(60, 1),
  title: safeText(120, 3),
  description: safeText(5000, 10),
  amount: z.coerce.number().positive().max(100_000_000),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.'),
  priority: z.enum(['Standard', 'Express']).default('Standard'),
})

const docsSchema = z.object({
  documents: z
    .array(
      z.object({
        name: safeText(200, 1),
        mime: z.string().trim().max(120),
        sizeBytes: z.coerce.number().int().min(0).max(10 * 1024 * 1024),
        storageKey: z.string().trim().max(300).optional(),
      }),
    )
    .min(1)
    .max(4),
})

router.get('/', async (req, res) => {
  res.json({ claims: await listClaims(req.user.id) })
})

router.post(
  '/',
  rateLimit({ name: 'claim-create', limit: 20, windowMs: 60 * 60_000 }),
  validate({ body: createSchema }),
  async (req, res) => {
    const claim = await createClaim(req.user.id, {
      policyId: req.body.policyId,
      type: req.body.type,
      title: req.body.title,
      description: req.body.description,
      amountCents: Math.round(req.body.amount * 100),
      incidentDate: req.body.date,
      priority: req.body.priority,
    })
    await audit(req, {
      action: 'claim.created',
      entityType: 'claim',
      entityId: claim.id,
      metadata: { policyId: claim.policyId, amount: claim.amount },
    })
    res.status(201).json({ claim })
  },
)

router.get('/:id', async (req, res) => {
  const id = claimId.parse(req.params.id)
  const claim = await getClaim(req.user.id, id)
  if (!claim) throw notFound('Claim not found.')
  res.json({ claim, documents: await listClaimDocuments(id) })
})

router.post('/:id/withdraw', async (req, res) => {
  const id = claimId.parse(req.params.id)
  const claim = await withdrawClaim(req.user.id, id)
  await audit(req, { action: 'claim.withdrawn', entityType: 'claim', entityId: id })
  res.json({ claim })
})

router.post('/:id/documents', validate({ body: docsSchema }), async (req, res) => {
  const id = claimId.parse(req.params.id)
  const claim = await addClaimDocuments(req.user.id, id, req.body.documents)
  await audit(req, {
    action: 'claim.documents_added',
    entityType: 'claim',
    entityId: id,
    metadata: { count: req.body.documents.length },
  })
  res.status(201).json({ claim })
})

export default router
