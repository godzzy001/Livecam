import express from 'express'
import { z } from 'zod'
import { requireAuth, requireAdmin } from '../middleware/auth.js'
import { many, one, run } from '../db/index.js'
import { validate } from '../security/validate.js'
import { serializeUser } from '../services/users.js'
import { updateClaimStatus, listAllClaims } from '../services/claims.js'
import { listAllPolicies } from '../services/policies.js'
import { listAllTransactions } from '../services/payments.js'
import { audit } from '../services/audit.js'
import { forbidden, notFound } from '../errors.js'

const router = express.Router()
router.use(requireAuth, requireAdmin)

router.get('/stats', async (_req, res) => {
  const [users, policies, claims, revenue, tickets] = await Promise.all([
    one('SELECT count(*)::int AS total FROM users WHERE disabled = false'),
    one(`SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status = 'active')::int AS active
           FROM policies`),
    one(`SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status NOT IN ('Paid', 'Withdrawn'))::int AS open
           FROM claims`),
    one(`SELECT COALESCE(sum(amount_cents), 0)::bigint AS cents
           FROM transactions WHERE status = 'Paid'`),
    one(`SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status <> 'closed')::int AS open
           FROM support_tickets`),
  ])
  res.json({
    stats: {
      users: Number(users?.total || 0),
      policies: Number(policies?.total || 0),
      activePolicies: Number(policies?.active || 0),
      claims: Number(claims?.total || 0),
      openClaims: Number(claims?.open || 0),
      revenueCents: Number(revenue?.cents || 0),
      revenue: Number(revenue?.cents || 0) / 100,
      tickets: Number(tickets?.total || 0),
      openTickets: Number(tickets?.open || 0),
    },
  })
})

router.get('/users', async (req, res) => {
  const limit = z.coerce.number().int().min(1).max(100).default(50).parse(req.query.limit)
  const offset = z.coerce.number().int().min(0).max(100000).default(0).parse(req.query.offset)
  const rows = await many('SELECT * FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2', [
    limit,
    offset,
  ])
  res.json({ users: rows.map(serializeUser) })
})

router.patch(
  '/users/:id',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      role: z.enum(['customer', 'support_agent', 'admin']).optional(),
      kyc: z.enum(['Pending', 'Verified', 'Rejected']).optional(),
      disabled: z.boolean().optional(),
    }),
  }),
  async (req, res) => {
    const { id } = req.params
    if (id === req.user.id && (req.body.disabled === true || req.body.role)) {
      throw forbidden('You cannot change your own role or disable your own account.')
    }
    const user = await one('SELECT * FROM users WHERE id = $1', [id])
    if (!user) throw notFound('User not found.')

    if (user.role === 'admin' && req.body.role && req.body.role !== 'admin') {
      const admins = await one(
        `SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND disabled = false`,
      )
      if (Number(admins?.n || 0) <= 1) throw forbidden('At least one active admin is required.')
    }

    const fields = []
    const values = []
    if (req.body.role !== undefined) {
      values.push(req.body.role)
      fields.push(`role = $${values.length}`)
    }
    if (req.body.kyc !== undefined) {
      values.push(req.body.kyc)
      fields.push(`kyc_status = $${values.length}`)
    }
    if (req.body.disabled !== undefined) {
      values.push(req.body.disabled)
      fields.push(`disabled = $${values.length}`)
    }
    values.push(id)
    await run(
      `UPDATE users SET ${fields.join(', ')}, updated_at = now() WHERE id = $${values.length}`,
      values,
    )
    if (req.body.disabled === true || req.body.role) {
      await run(
        `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoked_reason = 'admin_action'
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [id],
      )
    }
    await audit(req, {
      action: 'admin.user_updated',
      entityType: 'user',
      entityId: id,
      metadata: { fields: Object.keys(req.body) },
    })
    res.json({ user: serializeUser(await one('SELECT * FROM users WHERE id = $1', [id])) })
  },
)

router.get('/policies', async (_req, res) => {
  res.json({ policies: await listAllPolicies({ limit: 100 }) })
})

router.get('/claims', async (req, res) => {
  const status = z.string().trim().max(30).optional().parse(req.query.status)
  res.json({ claims: await listAllClaims({ status: status || null, limit: 100 }) })
})

router.patch(
  '/claims/:id',
  validate({
    params: z.object({ id: z.string().trim().min(4).max(64) }),
    body: z.object({
      status: z.enum(['Submitted', 'Verification', 'Assessment', 'Settlement', 'Paid', 'Withdrawn']),
      note: z.string().trim().max(1000).optional(),
      adjuster: z.string().trim().max(120).optional(),
    }),
  }),
  async (req, res) => {
    const claim = await updateClaimStatus({
      claimId: req.params.id,
      status: req.body.status,
      note: req.body.note,
      adjuster: req.body.adjuster,
    })
    await audit(req, {
      action: 'admin.claim_status',
      entityType: 'claim',
      entityId: req.params.id,
      metadata: { status: req.body.status },
    })
    res.json({ claim })
  },
)

router.get('/transactions', async (_req, res) => {
  res.json({ transactions: await listAllTransactions({ limit: 100 }) })
})

router.get('/audit-logs', async (req, res) => {
  const limit = z.coerce.number().int().min(1).max(200).default(50).parse(req.query.limit)
  const rows = await many(
    `SELECT id, actor_id, actor_role, action, entity_type, entity_id, ip, request_id, metadata, created_at
       FROM audit_logs ORDER BY created_at DESC LIMIT $1`,
    [limit],
  )
  res.json({
    logs: rows.map((row) => ({
      id: row.id,
      actorId: row.actor_id,
      actorRole: row.actor_role,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      ip: row.ip,
      requestId: row.request_id,
      metadata: row.metadata,
      createdAt: row.created_at,
    })),
  })
})

export default router
