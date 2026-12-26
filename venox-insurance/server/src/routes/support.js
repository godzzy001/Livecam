import express from 'express'
import { z } from 'zod'
import { requireAuth, requireStaff } from '../middleware/auth.js'
import { rateLimit } from '../security/rateLimit.js'
import { validate, safeText } from '../security/validate.js'
import { audit } from '../services/audit.js'
import {
  addAgentMessage,
  addCustomerMessage,
  createTicket,
  getTicketAny,
  getTicketForUser,
  listQueue,
  listSupportContent,
  listTicketsForUser,
  setTicketStatus,
} from '../services/support.js'
import { AGENTS } from '../db/content.js'
import { notFound } from '../errors.js'

const router = express.Router()

router.get('/overview', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=120')
  res.json({ ...(await listSupportContent()), agents: AGENTS })
})

router.use(requireAuth)

const ticketId = z.string().uuid()
const messageBody = safeText(5000, 1)

router.get('/tickets', async (req, res) => {
  res.json({ tickets: await listTicketsForUser(req.user.id) })
})

router.post(
  '/tickets',
  rateLimit({ name: 'support-ticket', limit: 20, windowMs: 60 * 60_000 }),
  validate({
    body: z.object({
      subject: safeText(160, 3),
      topic: z.string().trim().max(40).optional().nullable(),
    }),
  }),
  async (req, res) => {
    const ticket = await createTicket(req.user.id, req.body)
    await audit(req, { action: 'support.ticket_created', entityType: 'ticket', entityId: ticket.id })
    res.status(201).json({ ticket })
  },
)

router.get('/tickets/:id', validate({ params: z.object({ id: ticketId }) }), async (req, res) => {
  const ticket = await getTicketForUser(req.user.id, req.params.id)
  if (!ticket) throw notFound('Ticket not found.')
  res.json({ ticket })
})

router.post(
  '/tickets/:id/messages',
  rateLimit({ name: 'support-message', limit: 60, windowMs: 60 * 60_000 }),
  validate({ params: z.object({ id: ticketId }), body: z.object({ body: messageBody }) }),
  async (req, res) => {
    const ticket = await addCustomerMessage(req.user.id, req.params.id, req.body.body)
    await audit(req, {
      action: 'support.customer_message',
      entityType: 'ticket',
      entityId: req.params.id,
    })
    res.status(201).json({ ticket })
  },
)

/* ------------------------------------------------------------------ */
/* Staff queue                                                         */
/* ------------------------------------------------------------------ */

const staff = express.Router()
staff.use(requireAuth, requireStaff)

staff.get('/queue', async (req, res) => {
  const status = z
    .enum(['open', 'pending', 'closed'])
    .optional()
    .parse(typeof req.query.status === 'string' ? req.query.status : undefined)
  res.json({ tickets: await listQueue({ status }) })
})

staff.get('/tickets/:id', validate({ params: z.object({ id: ticketId }) }), async (req, res) => {
  const ticket = await getTicketAny(req.params.id)
  if (!ticket) throw notFound('Ticket not found.')
  res.json({ ticket })
})

staff.post(
  '/tickets/:id/messages',
  validate({ params: z.object({ id: ticketId }), body: z.object({ body: messageBody }) }),
  async (req, res) => {
    const ticket = await addAgentMessage(req.user, req.params.id, req.body.body)
    await audit(req, {
      action: 'support.agent_message',
      entityType: 'ticket',
      entityId: req.params.id,
    })
    res.status(201).json({ ticket })
  },
)

staff.patch(
  '/tickets/:id',
  validate({
    params: z.object({ id: ticketId }),
    body: z.object({ status: z.enum(['open', 'pending', 'closed']) }),
  }),
  async (req, res) => {
    const ticket = await setTicketStatus(req.params.id, req.body.status)
    await audit(req, {
      action: 'support.ticket_status',
      entityType: 'ticket',
      entityId: req.params.id,
      metadata: { status: req.body.status },
    })
    res.json({ ticket })
  },
)

export { staff as supportStaffRouter }
export default router
