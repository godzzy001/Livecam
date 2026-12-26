import crypto from 'node:crypto'
import { many, one, run, transaction } from '../db/index.js'
import { notFound } from '../errors.js'
import { relativeTime } from '../lib/format.js'

export function serializeTicket(row) {
  if (!row) return null
  return {
    id: row.id,
    subject: row.subject,
    topic: row.topic,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    time: relativeTime(row.updated_at || row.created_at),
    customer: row.customer_name || null,
  }
}

export function serializeMessage(row) {
  return {
    id: row.id,
    from: row.sender_role === 'customer' ? 'user' : row.sender_role,
    name: row.sender_name || (row.sender_role === 'agent' ? 'Support agent' : 'You'),
    text: row.body,
    time: new Date(row.created_at).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
    }),
    createdAt: row.created_at,
  }
}

export async function listSupportContent() {
  const topics = await many('SELECT * FROM support_topics ORDER BY sort_order, label')
  const faqs = await many('SELECT * FROM faqs ORDER BY sort_order, question')
  return {
    topics: topics.map((t) => ({ id: t.id, label: t.label, icon: t.icon, tone: t.tone })),
    faqs: faqs.map((f) => ({ id: f.id, topic: f.topic, q: f.question, a: f.answer })),
  }
}

export async function createTicket(userId, { subject, topic = null }) {
  const id = crypto.randomUUID()
  await run(
    `INSERT INTO support_tickets (id, user_id, subject, topic, status)
     VALUES ($1,$2,$3,$4,'open')`,
    [id, userId, subject, topic],
  )
  await run(
    `INSERT INTO support_messages (id, ticket_id, sender_role, sender_id, sender_name, body)
     VALUES ($1,$2,'system',NULL,'Venox Support','Thanks for reaching out — an agent will reply shortly.')`,
    [crypto.randomUUID(), id],
  )
  return getTicketForUser(userId, id)
}

export async function listTicketsForUser(userId) {
  const rows = await many(
    'SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY updated_at DESC',
    [userId],
  )
  return rows.map(serializeTicket)
}

export async function getTicketForUser(userId, id) {
  const ticket = await one('SELECT * FROM support_tickets WHERE id = $1 AND user_id = $2', [
    id,
    userId,
  ])
  if (!ticket) return null
  const messages = await many(
    'SELECT * FROM support_messages WHERE ticket_id = $1 ORDER BY created_at ASC',
    [id],
  )
  return { ...serializeTicket(ticket), messages: messages.map(serializeMessage) }
}

export async function addCustomerMessage(userId, ticketId, body) {
  const ticket = await one('SELECT * FROM support_tickets WHERE id = $1 AND user_id = $2', [
    ticketId,
    userId,
  ])
  if (!ticket) throw notFound('Ticket not found.')
  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO support_messages (id, ticket_id, sender_role, sender_id, sender_name, body)
       VALUES ($1,$2,'customer',$3,NULL,$4)`,
      [crypto.randomUUID(), ticketId, userId, body],
    )
    await tx.query(
      `UPDATE support_tickets SET status = CASE WHEN status = 'closed' THEN 'open' ELSE status END,
              updated_at = now() WHERE id = $1`,
      [ticketId],
    )
  })
  return getTicketForUser(userId, ticketId)
}

export async function listQueue({ status = null, limit = 50, offset = 0 } = {}) {
  const rows = status
    ? await many(
        `SELECT t.*, u.name AS customer_name
           FROM support_tickets t JOIN users u ON u.id = t.user_id
          WHERE t.status = $1 ORDER BY t.updated_at DESC LIMIT $2 OFFSET $3`,
        [status, limit, offset],
      )
    : await many(
        `SELECT t.*, u.name AS customer_name
           FROM support_tickets t JOIN users u ON u.id = t.user_id
          ORDER BY t.updated_at DESC LIMIT $1 OFFSET $2`,
        [limit, offset],
      )
  return rows.map(serializeTicket)
}

export async function getTicketAny(id) {
  const ticket = await one(
    `SELECT t.*, u.name AS customer_name
       FROM support_tickets t JOIN users u ON u.id = t.user_id WHERE t.id = $1`,
    [id],
  )
  if (!ticket) return null
  const messages = await many(
    'SELECT * FROM support_messages WHERE ticket_id = $1 ORDER BY created_at ASC',
    [id],
  )
  return { ...serializeTicket(ticket), messages: messages.map(serializeMessage) }
}

export async function addAgentMessage(agent, ticketId, body) {
  const ticket = await one('SELECT * FROM support_tickets WHERE id = $1', [ticketId])
  if (!ticket) throw notFound('Ticket not found.')
  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO support_messages (id, ticket_id, sender_role, sender_id, sender_name, body)
       VALUES ($1,$2,'agent',$3,$4,$5)`,
      [crypto.randomUUID(), ticketId, agent.id, agent.name, body],
    )
    await tx.query(
      `UPDATE support_tickets SET status = 'pending', updated_at = now() WHERE id = $1`,
      [ticketId],
    )
  })
  return getTicketAny(ticketId)
}

export async function setTicketStatus(ticketId, status) {
  const result = await run('UPDATE support_tickets SET status = $2, updated_at = now() WHERE id = $1', [
    ticketId,
    status,
  ])
  if (!result.rowCount) throw notFound('Ticket not found.')
  return getTicketAny(ticketId)
}

export async function seedSupportContent(topics, faqs) {
  for (const topic of topics) {
    await run(
      `INSERT INTO support_topics (id, label, icon, tone, sort_order)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET
         label = EXCLUDED.label, icon = EXCLUDED.icon,
         tone = EXCLUDED.tone, sort_order = EXCLUDED.sort_order`,
      [topic.id, topic.label, topic.icon, topic.tone, topic.sortOrder],
    )
  }
  for (const faq of faqs) {
    await run(
      `INSERT INTO faqs (id, topic, question, answer, sort_order)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET
         topic = EXCLUDED.topic, question = EXCLUDED.question,
         answer = EXCLUDED.answer, sort_order = EXCLUDED.sort_order`,
      [faq.id, faq.topic, faq.q, faq.a, faq.sortOrder],
    )
  }
}
