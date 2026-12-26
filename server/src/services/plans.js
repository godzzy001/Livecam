import { many, one, run } from '../db/index.js'
import { money } from '../lib/format.js'
import { badRequest, notFound } from '../errors.js'
import { PLANS } from '../db/content.js'

export function serializePlan(row) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    short: row.short_name,
    tagline: row.tagline,
    icon: row.icon,
    tone: row.tone,
    price: money(row.price_cents),
    monthly: money(row.monthly_cents),
    coverage: money(row.coverage_cents),
    deductible: money(row.deductible_cents),
    rating: Number(row.rating),
    reviews: Number(row.reviews),
    popular: !!row.popular,
    about: row.about,
    covers: Array.isArray(row.covers) ? row.covers : [],
    excludes: Array.isArray(row.excludes) ? row.excludes : [],
    addons: (Array.isArray(row.addons) ? row.addons : []).map((a) => ({
      id: a.id,
      label: a.label,
      price: money(a.priceCents),
    })),
  }
}

export async function listPlans({ activeOnly = true } = {}) {
  const rows = await many(
    `SELECT * FROM plans ${activeOnly ? 'WHERE active = true' : ''} ORDER BY sort_order, name`,
  )
  return rows.map(serializePlan)
}

export async function getPlanRow(id) {
  return one('SELECT * FROM plans WHERE id = $1 AND active = true', [id])
}

export async function getPlan(id) {
  return serializePlan(await getPlanRow(id))
}

/**
 * Server-authoritative pricing. The client may choose a term and add-ons,
 * never an amount.
 */
export async function pricePlan(planId, term = 'Annual', addonIds = []) {
  if (!['Monthly', 'Annual'].includes(term)) {
    throw badRequest('Term must be Monthly or Annual.')
  }
  const plan = await getPlanRow(planId)
  if (!plan) throw notFound('That plan does not exist.')
  const available = Array.isArray(plan.addons) ? plan.addons : []
  const requested = Array.isArray(addonIds) ? [...new Set(addonIds)] : []
  const unknown = requested.filter((id) => !available.some((a) => a.id === id))
  if (unknown.length) throw badRequest('One or more add-ons are not available for this plan.')

  const baseCents = term === 'Monthly' ? Number(plan.monthly_cents) : Number(plan.price_cents)
  const addonCents = requested.reduce(
    (sum, id) => sum + Number(available.find((a) => a.id === id)?.priceCents || 0),
    0,
  )
  return {
    plan,
    term,
    addonIds: requested,
    baseCents,
    addonCents,
    amountCents: baseCents + addonCents,
    currency: 'usd',
    coverageCents: Number(plan.coverage_cents),
    deductibleCents: Number(plan.deductible_cents),
  }
}

export async function seedPlans() {
  for (let index = 0; index < PLANS.length; index += 1) {
    const p = PLANS[index]
    await run(
      `INSERT INTO plans
        (id, name, short_name, tagline, icon, tone, price_cents, monthly_cents,
         coverage_cents, deductible_cents, rating, reviews, popular, about,
         covers, excludes, addons, active, sort_order, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,true,$18,now())
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, short_name = EXCLUDED.short_name,
         tagline = EXCLUDED.tagline, icon = EXCLUDED.icon, tone = EXCLUDED.tone,
         price_cents = EXCLUDED.price_cents, monthly_cents = EXCLUDED.monthly_cents,
         coverage_cents = EXCLUDED.coverage_cents,
         deductible_cents = EXCLUDED.deductible_cents,
         rating = EXCLUDED.rating, reviews = EXCLUDED.reviews,
         popular = EXCLUDED.popular, about = EXCLUDED.about,
         covers = EXCLUDED.covers, excludes = EXCLUDED.excludes,
         addons = EXCLUDED.addons, active = true, sort_order = EXCLUDED.sort_order,
         updated_at = now()`,
      [
        p.id,
        p.name,
        p.short,
        p.tagline,
        p.icon,
        p.tone,
        p.priceCents,
        p.monthlyCents,
        p.coverageCents,
        p.deductibleCents,
        p.rating,
        p.reviews,
        p.popular,
        p.about,
        JSON.stringify(p.covers),
        JSON.stringify(p.excludes),
        JSON.stringify(p.addons),
        index,
      ],
    )
  }
}
