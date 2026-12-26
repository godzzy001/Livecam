import crypto from 'node:crypto'
import { many, run, query } from '../db/index.js'
import { relativeTime } from '../lib/format.js'

export function serializeNotification(row) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    time: relativeTime(row.created_at),
    type: row.type,
    read: !!row.read,
    icon: row.icon,
    tone: row.tone,
    createdAt: row.created_at,
  }
}

export async function createNotification(userId, { title, body, type = 'Account', icon = 'bell', tone = 'blue' }, tx = null) {
  const id = crypto.randomUUID()
  const sql = `INSERT INTO notifications (id, user_id, title, body, type, icon, tone)
               VALUES ($1,$2,$3,$4,$5,$6,$7)`
  const params = [id, userId, title, body, type, icon, tone]
  if (tx) await tx.query(sql, params)
  else await run(sql, params)
  return id
}

export async function listNotifications(userId) {
  const rows = await many(
    'SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200',
    [userId],
  )
  return rows.map(serializeNotification)
}

export async function markRead(userId, id) {
  const result = await run(
    'UPDATE notifications SET read = true WHERE id = $1 AND user_id = $2',
    [id, userId],
  )
  return result.rowCount > 0
}

export async function markAllRead(userId) {
  await run('UPDATE notifications SET read = true WHERE user_id = $1 AND read = false', [userId])
}

export async function clearNotifications(userId) {
  await run('DELETE FROM notifications WHERE user_id = $1', [userId])
}

export async function unreadCount(userId) {
  const row = (await query('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read = false', [userId])).rows[0]
  return Number(row?.n || 0)
}
