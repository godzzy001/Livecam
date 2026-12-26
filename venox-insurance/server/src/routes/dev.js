import express from 'express'
import { config } from '../config.js'
import { decrypt } from '../crypto.js'
import { run } from '../db/index.js'
import { seedDemoUser } from '../db/seed.js'
import { requireAuth } from '../middleware/auth.js'
import { clearAuthCookies } from '../security/tokens.js'
import { audit } from '../services/audit.js'
import { forbidden, notFound } from '../errors.js'

/**
 * Development-only helpers. This router is never mounted in production.
 * It lets the demo account restore its seeded sample data.
 */
const router = express.Router()

router.use(requireAuth)

router.post('/reset-demo', async (req, res) => {
  if (!config.seed.demo) throw notFound()

  const email = decrypt(req.userRow.email_enc)
  if (!email || email.toLowerCase() !== config.seed.demoEmail) {
    throw forbidden('Only the demo account can be reset.')
  }

  await audit(req, { action: 'dev.demo_reset', entityType: 'user', entityId: req.user.id })
  await run('DELETE FROM users WHERE id = $1', [req.user.id])
  await seedDemoUser()
  clearAuthCookies(res)
  res.status(204).end()
})

export default router
