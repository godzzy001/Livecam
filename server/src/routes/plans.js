import express from 'express'
import { z } from 'zod'
import { listPlans, getPlan } from '../services/plans.js'
import { notFound } from '../errors.js'

const router = express.Router()

router.get('/', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
  res.json({ plans: await listPlans() })
})

router.get('/:id', async (req, res) => {
  const id = z.string().trim().min(1).max(64).parse(req.params.id)
  const plan = await getPlan(id)
  if (!plan) throw notFound('That plan does not exist.')
  res.set('Cache-Control', 'public, max-age=60')
  res.json({ plan })
})

export default router
