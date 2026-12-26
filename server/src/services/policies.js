import crypto from 'node:crypto'
import { many, one, run, transaction } from '../db/index.js'
import {
  money,
  displayDate,
  daysUntil,
  addDays,
  isoDate,
  displayShortDate,
  toDate,
} from '../lib/format.js'
import { notFound } from '../errors.js'
import { createNotification } from './notifications.js'

const BASE = `SELECT p.*, pl.short_name, pl.name AS plan_name, pl.tagline, pl.icon, pl.tone
              FROM policies p JOIN plans pl ON pl.id = p.plan_id`

export function serializePolicy(row) {
  if (!row) return null
  return {
    id: row.id,
    planId: row.plan_id,
    label: row.short_name,
    name: row.plan_name,
    tier: row.tagline,
    holder: row.holder,
    ref: row.ref,
    status: row.status,
    purchased: displayDate(row.purchased_at),
    expiresOn: displayDate(row.expires_at),
    expiresInDays: row.status === 'active' ? daysUntil(row.expires_at) : 0,
    premium: money(row.premium_cents),
    coverage: money(row.coverage_cents),
    deductible: money(row.deductible_cents),
    thirdParty: row.third_party_validity || '',
    method: row.payment_method_label || 'Saved payment method',
    autoRenew: !!row.auto_renew,
    term: row.term,
    icon: row.icon,
    tone: row.tone,
    claimsCount: Number(row.claims_count || 0),
    addons: Array.isArray(row.addons) ? row.addons : [],
    purchasedAt: row.purchased_at,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }
}

export async function listPolicies(userId) {
  return (await many(`${BASE} WHERE p.user_id = $1 ORDER BY p.created_at DESC`, [userId])).map(
    serializePolicy,
  )
}

export async function getPolicy(userId, id) {
  const row = await one(`${BASE} WHERE p.id = $1 AND p.user_id = $2`, [id, userId])
  return serializePolicy(row)
}

export async function getPolicyById(id) {
  const row = await one(`${BASE} WHERE p.id = $1`, [id])
  return serializePolicy(row)
}

export async function getPolicyRowForUser(userId, id) {
  return one('SELECT * FROM policies WHERE id = $1 AND user_id = $2', [id, userId])
}

export async function getPolicyRow(id) {
  return one('SELECT * FROM policies WHERE id = $1', [id])
}

function newPolicyId() {
  return `VNX-${Math.floor(1000 + Math.random() * 8999)}-${Math.floor(100 + Math.random() * 899)}`
}

function newRef(shortName) {
  return `${String(shortName).slice(0, 2).toUpperCase()}${crypto
    .randomBytes(4)
    .toString('hex')
    .slice(0, 6)
    .toUpperCase()}`
}

/**
 * Create a policy inside an existing payment transaction.
 * The amount and coverage always come from the server-priced plan.
 */
export async function createPolicyInTx(tx, { userId, pricing, methodLabel, autoRenew = true, holder }) {
  const { plan, term, addonIds, amountCents } = pricing
  const now = new Date()
  const days = term === 'Monthly' ? 30 : 365

  let id = newPolicyId()
  for (let i = 0; i < 5; i += 1) {
    const exists = await tx.query('SELECT 1 FROM policies WHERE id = $1', [id])
    if (!exists.rows.length) break
    id = newPolicyId()
  }

  await tx.query(
    `INSERT INTO policies
      (id, user_id, plan_id, holder, ref, status, purchased_at, expires_at,
       premium_cents, coverage_cents, deductible_cents, third_party_validity,
       payment_method_label, auto_renew, term, claims_count, addons, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,'active',$6,$7,$8,$9,$10,$11,$12,$13,$14,0,$15,$16,$16)`,
    [
      id,
      userId,
      plan.id,
      holder,
      newRef(plan.short_name),
      isoDate(now),
      isoDate(addDays(now, days)),
      amountCents,
      Number(plan.coverage_cents),
      Number(plan.deductible_cents),
      displayShortDate(addDays(now, 365)),
      methodLabel,
      autoRenew,
      term,
      JSON.stringify(addonIds),
      now,
    ],
  )

  await createNotification(
    userId,
    {
      title: `${plan.name} activated`,
      body: `Policy ${id} is now active with $${money(plan.coverage_cents).toLocaleString()} cover.`,
      type: 'Policy',
      icon: 'badge-check',
      tone: 'mint',
    },
    tx,
  )

  const row = await tx.query(`${BASE} WHERE p.id = $1`, [id])
  return serializePolicy(row.rows[0])
}

export async function updatePolicy(userId, id, patch) {
  const row = await getPolicyRowForUser(userId, id)
  if (!row) throw notFound('Policy not found.')
  const fields = []
  const values = []
  if (patch.holder !== undefined) {
    values.push(patch.holder)
    fields.push(`holder = $${values.length}`)
  }
  if (patch.autoRenew !== undefined) {
    values.push(!!patch.autoRenew)
    fields.push(`auto_renew = $${values.length}`)
  }
  if (!fields.length) return getPolicy(userId, id)
  values.push(id)
  values.push(userId)
  await run(
    `UPDATE policies SET ${fields.join(', ')}, updated_at = now()
      WHERE id = $${values.length - 1} AND user_id = $${values.length}`,
    values,
  )
  return getPolicy(userId, id)
}

export async function cancelPolicy(userId, id) {
  const row = await getPolicyRowForUser(userId, id)
  if (!row) throw notFound('Policy not found.')
  if (row.status === 'cancelled') return serializePolicy(row)
  await run(
    `UPDATE policies SET status = 'cancelled', auto_renew = false, cancelled_at = now(), updated_at = now()
      WHERE id = $1 AND user_id = $2`,
    [id, userId],
  )
  await createNotification(userId, {
    title: `${row.plan_id} policy cancelled`,
    body: `Policy ${id} has been cancelled. Any eligible refund is processed within 5 working days.`,
    type: 'Policy',
    icon: 'shield',
    tone: 'amber',
  })
  return getPolicy(userId, id)
}

/**
 * Extend a policy after a verified renewal payment.
 */
export async function applyRenewalInTx(tx, { userId, policy, methodLabel }) {
  const days = policy.term === 'Monthly' ? 30 : 365
  const now = new Date()
  // Extend from the current expiry when it is still in the future so renewing
  // early never shortens the policy; expired policies restart from today.
  const currentExpiry = toDate(policy.expires_at)
  const base = currentExpiry && currentExpiry.getTime() > now.getTime() ? currentExpiry : now
  await tx.query(
    `UPDATE policies
        SET status = 'active', auto_renew = true,
            expires_at = $2, payment_method_label = $3, updated_at = now()
      WHERE id = $1 AND user_id = $4`,
    [policy.id, isoDate(addDays(base, days)), methodLabel, userId],
  )
  await createNotification(
    userId,
    {
      title: `${policy.plan_name} renewed`,
      body: `Policy ${policy.id} extended for another ${days === 30 ? '30 days' : '12 months'}. Receipt saved to Payment History.`,
      type: 'Payment',
      icon: 'refresh',
      tone: 'blue',
    },
    tx,
  )
  const row = await tx.query(`${BASE} WHERE p.id = $1`, [policy.id])
  return serializePolicy(row.rows[0])
}

export async function incrementClaimsCount(policyId) {
  await run('UPDATE policies SET claims_count = claims_count + 1, updated_at = now() WHERE id = $1', [
    policyId,
  ])
}

export async function listAllPolicies({ limit = 50, offset = 0 } = {}) {
  return (
    await many(`${BASE} ORDER BY p.created_at DESC LIMIT $1 OFFSET $2`, [limit, offset])
  ).map(serializePolicy)
}

export { transaction }
