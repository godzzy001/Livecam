import crypto from 'node:crypto'
import { many, one, run, transaction } from '../db/index.js'
import { money, displayDate, isoDate, toDate } from '../lib/format.js'
import { badRequest, notFound } from '../errors.js'
import { createNotification } from './notifications.js'
import { getPolicyRowForUser } from './policies.js'
import { DEFAULT_CLAIM_TIMELINE } from '../db/content.js'

const STATUS_INDEX = {
  Submitted: 0,
  Verification: 1,
  Assessment: 2,
  Settlement: 3,
  Paid: 4,
  Withdrawn: -1,
}

function serializeClaim(row, timeline = []) {
  return {
    id: row.id,
    policyId: row.policy_id,
    planId: row.plan_id,
    type: row.type,
    title: row.title,
    date: displayDate(row.incident_date),
    amount: money(row.amount_cents),
    status: row.status,
    priority: row.priority,
    adjuster: row.adjuster,
    docs: Number(row.docs || 0),
    description: row.description,
    timeline: timeline.map((step) => ({
      label: step.label,
      date: step.date_label,
      done: !!step.done,
      note: step.note,
    })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function attachTimelines(rows) {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const placeholders = ids.map((_, i) => `$${i + 1}`).join(',')
  const timeline = await many(
    `SELECT * FROM claim_timeline WHERE claim_id IN (${placeholders}) ORDER BY step_order`,
    ids,
  )
  const grouped = new Map()
  for (const step of timeline) {
    if (!grouped.has(step.claim_id)) grouped.set(step.claim_id, [])
    grouped.get(step.claim_id).push(step)
  }
  return rows.map((row) => serializeClaim(row, grouped.get(row.id) || []))
}

export async function listClaims(userId) {
  const rows = await many('SELECT * FROM claims WHERE user_id = $1 ORDER BY created_at DESC', [userId])
  return attachTimelines(rows)
}

export async function getClaim(userId, id) {
  const row = await one('SELECT * FROM claims WHERE id = $1 AND user_id = $2', [id, userId])
  if (!row) return null
  const [claim] = await attachTimelines([row])
  return claim
}

export async function getClaimAny(id) {
  const row = await one('SELECT * FROM claims WHERE id = $1', [id])
  if (!row) return null
  const [claim] = await attachTimelines([row])
  return claim
}

function newClaimId() {
  return `CLM-${crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase()}`
}

export async function createClaim(userId, { policyId, type, title, description, amountCents, incidentDate, priority }) {
  const policy = await getPolicyRowForUser(userId, policyId)
  if (!policy) throw notFound('Please select one of your active policies.')
  if (policy.status !== 'active') throw badRequest('That policy is not active.')

  const amount = Number(amountCents)
  if (!Number.isFinite(amount) || amount <= 0) throw badRequest('Enter a valid claim amount.')
  if (amount > Number(policy.coverage_cents)) {
    throw badRequest('Claim amount cannot exceed the policy cover limit.')
  }

  const incident = toDate(incidentDate)
  if (!incident) throw badRequest('Enter a valid incident date.')
  if (incident.getTime() > Date.now() + 86_400_000) {
    throw badRequest('The incident date cannot be in the future.')
  }

  const claimId = newClaimId()
  const now = new Date()

  return transaction(async (tx) => {
    await tx.query(
      `INSERT INTO claims
        (id, user_id, policy_id, plan_id, type, title, description, incident_date,
         amount_cents, status, priority, adjuster, docs, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Submitted',$10,'Being assigned',0,$11,$11)`,
      [
        claimId,
        userId,
        policyId,
        policy.plan_id,
        type,
        title,
        description,
        isoDate(incident),
        amount,
        priority,
        now,
      ],
    )

    for (let i = 0; i < DEFAULT_CLAIM_TIMELINE.length; i += 1) {
      const step = DEFAULT_CLAIM_TIMELINE[i]
      await tx.query(
        `INSERT INTO claim_timeline (id, claim_id, step_order, label, date_label, done, note)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [crypto.randomUUID(), claimId, i, step.label, step.date, step.done, step.note || ''],
      )
    }

    await tx.query(
      'UPDATE policies SET claims_count = claims_count + 1, updated_at = now() WHERE id = $1',
      [policyId],
    )

    await createNotification(
      userId,
      {
        title: `Claim ${claimId} received`,
        body: `We are reviewing your “${title}” claim and will update you within 24 hours.`,
        type: 'Claim',
        icon: 'file-check',
        tone: 'blue',
      },
      tx,
    )

    const row = await tx.query('SELECT * FROM claims WHERE id = $1', [claimId])
    const timeline = await tx.query(
      'SELECT * FROM claim_timeline WHERE claim_id = $1 ORDER BY step_order',
      [claimId],
    )
    return serializeClaim(row.rows[0], timeline.rows)
  })
}

export async function withdrawClaim(userId, id) {
  const claim = await one('SELECT * FROM claims WHERE id = $1 AND user_id = $2', [id, userId])
  if (!claim) throw notFound('Claim not found.')
  if (claim.status === 'Paid') throw badRequest('A settled claim cannot be withdrawn.')
  if (claim.status === 'Withdrawn') return getClaim(userId, id)

  await transaction(async (tx) => {
    await tx.query(
      `UPDATE claims SET status = 'Withdrawn', updated_at = now() WHERE id = $1 AND user_id = $2`,
      [id, userId],
    )
    await tx.query(
      `UPDATE claim_timeline
          SET done = true, date_label = $2, note = 'Claim withdrawn by customer'
        WHERE claim_id = $1 AND step_order = 0`,
      [id, displayDate(new Date())],
    )
    await createNotification(
      userId,
      {
        title: `Claim ${id} withdrawn`,
        body: 'Your claim has been closed. You can file a new claim at any time.',
        type: 'Claim',
        icon: 'file-check',
        tone: 'amber',
      },
      tx,
    )
  })
  return getClaim(userId, id)
}

export async function updateClaimStatus({ claimId, status, note, adjuster }) {
  const claim = await one('SELECT * FROM claims WHERE id = $1', [claimId])
  if (!claim) throw notFound('Claim not found.')
  if (!(status in STATUS_INDEX)) throw badRequest('Unknown claim status.')
  const target = STATUS_INDEX[status]

  return transaction(async (tx) => {
    await tx.query(
      `UPDATE claims SET status = $2, adjuster = COALESCE($3, adjuster), updated_at = now()
        WHERE id = $1`,
      [claimId, status, adjuster || null],
    )

    if (target >= 0) {
      const steps = await tx.query(
        'SELECT * FROM claim_timeline WHERE claim_id = $1 ORDER BY step_order',
        [claimId],
      )
      for (const step of steps.rows) {
        if (step.step_order <= target) {
          const dateLabel = step.done ? step.date_label : displayDate(new Date())
          await tx.query(
            `UPDATE claim_timeline
                SET done = true, date_label = $2,
                    note = CASE WHEN $3::text IS NULL OR $3::text = '' THEN note ELSE $3::text END
              WHERE id = $1`,
            [step.id, dateLabel, note || ''],
          )
        }
      }
    }

    await createNotification(
      claim.user_id,
      {
        title: `Claim ${claimId} updated`,
        body: note
          ? `Your claim is now at the ${status} stage. ${note}`
          : `Your claim is now at the ${status} stage.`,
        type: 'Claim',
        icon: 'file-check',
        tone: status === 'Paid' ? 'mint' : 'blue',
      },
      tx,
    )

    const row = await tx.query('SELECT * FROM claims WHERE id = $1', [claimId])
    const timeline = await tx.query(
      'SELECT * FROM claim_timeline WHERE claim_id = $1 ORDER BY step_order',
      [claimId],
    )
    return serializeClaim(row.rows[0], timeline.rows)
  })
}

export async function listAllClaims({ status = null, limit = 50, offset = 0 } = {}) {
  const rows = status
    ? await many('SELECT * FROM claims WHERE status = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3', [status, limit, offset])
    : await many('SELECT * FROM claims ORDER BY created_at DESC LIMIT $1 OFFSET $2', [limit, offset])
  return attachTimelines(rows)
}

export async function addClaimDocuments(userId, claimId, documents) {
  const claim = await one('SELECT * FROM claims WHERE id = $1 AND user_id = $2', [claimId, userId])
  if (!claim) throw notFound('Claim not found.')
  await transaction(async (tx) => {
    for (const doc of documents) {
      await tx.query(
        `INSERT INTO claim_documents (id, claim_id, name, mime, size_bytes, storage_key)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [crypto.randomUUID(), claimId, doc.name, doc.mime, doc.sizeBytes || 0, doc.storageKey || null],
      )
    }
    await tx.query('UPDATE claims SET docs = docs + $2, updated_at = now() WHERE id = $1', [
      claimId,
      documents.length,
    ])
  })
  return getClaim(userId, claimId)
}

export async function listClaimDocuments(claimId) {
  return many('SELECT * FROM claim_documents WHERE claim_id = $1 ORDER BY created_at', [claimId])
}
