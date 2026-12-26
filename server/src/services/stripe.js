import Stripe from 'stripe'
import { config } from '../config.js'

let client = null

export function stripeEnabled() {
  return config.payments.provider === 'stripe'
}

export function getStripe() {
  if (!stripeEnabled()) return null
  if (!client) {
    client = new Stripe(config.payments.stripeSecretKey, {
      maxNetworkRetries: 2,
      timeout: 20_000,
      appInfo: { name: 'Venox Insurance', version: '1.0.0' },
    })
  }
  return client
}

export function constructStripeEvent(rawBody, signature) {
  const stripe = getStripe()
  if (!stripe) throw new Error('Stripe is not configured')
  return stripe.webhooks.constructEvent(rawBody, signature, config.payments.stripeWebhookSecret)
}

/** Create (once) a Stripe customer for a user without storing PII twice. */
export async function getOrCreateStripeCustomer({ userRow, email, name }) {
  if (!stripeEnabled()) return null
  if (userRow.stripe_customer_id) return userRow.stripe_customer_id
  const stripe = getStripe()
  const customer = await stripe.customers.create({
    email: email || undefined,
    name: name || undefined,
    metadata: { userId: userRow.id },
  })
  const { run } = await import('../db/index.js')
  await run('UPDATE users SET stripe_customer_id = $2, updated_at = now() WHERE id = $1', [
    userRow.id,
    customer.id,
  ])
  return customer.id
}
