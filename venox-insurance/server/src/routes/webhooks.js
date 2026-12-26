import express from 'express'
import { handleSandboxWebhook, handleStripeWebhook } from '../services/payments.js'
import { rateLimit } from '../security/rateLimit.js'
import { badRequest } from '../errors.js'

const router = express.Router()

const rawBody = express.raw({ type: 'application/json', limit: '1mb' })

router.post(
  '/stripe',
  rateLimit({ name: 'webhook-stripe', limit: 600, windowMs: 60_000 }),
  rawBody,
  async (req, res) => {
    const signature = req.get('stripe-signature')
    if (!signature) throw badRequest('Missing webhook signature.')
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''
    const result = await handleStripeWebhook(raw, signature)
    res.json(result)
  },
)

router.post(
  '/sandbox',
  rateLimit({ name: 'webhook-sandbox', limit: 600, windowMs: 60_000 }),
  rawBody,
  async (req, res) => {
    const signature = req.get('x-venox-signature')
    if (!signature) throw badRequest('Missing webhook signature.')
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''
    const result = await handleSandboxWebhook(raw, signature)
    res.json(result)
  },
)

export default router
