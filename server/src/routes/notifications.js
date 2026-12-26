import express from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth.js'
import {
  clearNotifications,
  listNotifications,
  markAllRead,
  markRead,
  unreadCount,
} from '../services/notifications.js'
import { validate } from '../security/validate.js'

const router = express.Router()
router.use(requireAuth)

router.get('/', async (req, res) => {
  res.json({
    notifications: await listNotifications(req.user.id),
    unread: await unreadCount(req.user.id),
  })
})

router.post(
  '/:id/read',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res) => {
    const ok = await markRead(req.user.id, req.params.id)
    res.json({ ok, unread: await unreadCount(req.user.id) })
  },
)

router.post('/read-all', async (req, res) => {
  await markAllRead(req.user.id)
  res.json({ ok: true, unread: 0 })
})

router.delete('/', async (req, res) => {
  await clearNotifications(req.user.id)
  res.status(204).end()
})

export default router
