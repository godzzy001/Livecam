import crypto from 'node:crypto'
import { config } from '../config.js'
import { one, run, transaction } from '../db/index.js'
import { blindIndex, encrypt } from '../crypto.js'
import { hashPassword } from '../security/passwords.js'
import { displayMonthYear, displayShortDate, isoDate, addDays } from '../lib/format.js'
import { PLANS, SUPPORT_TOPICS, FAQS } from '../db/content.js'
import { seedPlans } from '../services/plans.js'
import { seedSupportContent } from '../services/support.js'

const evidenceTimeline = (dates, paid = false) => [
  { label: 'Claim submitted', date: dates[0], done: true, note: 'Filed through the Venox app' },
  {
    label: 'Documents verification',
    date: dates[1] || 'Pending',
    done: !!dates[1],
    note: dates[1] ? 'Photos & invoice approved' : 'Usually completed within 24 hours',
  },
  {
    label: 'Assessment',
    date: dates[2] || 'Pending',
    done: !!dates[2],
    note: dates[2] ? 'Adjuster review completed' : 'An adjuster will review your claim',
  },
  {
    label: 'Settlement offer',
    date: dates[3] || 'Pending',
    done: !!dates[3],
    note: dates[3] ? 'Offer accepted' : '',
  },
  {
    label: 'Payment released',
    date: dates[4] || 'Pending',
    done: !!dates[4] && paid,
    note: dates[4] && paid ? 'Paid to your saved card' : '',
  },
]

export async function seedDemoUser() {
  const email = config.seed.demoEmail
  const hash = blindIndex(email)
  const existing = await one('SELECT id FROM users WHERE email_hash = $1', [hash])
  if (existing) return

  const passwordHash = await hashPassword(config.seed.demoPassword)
  const userId = crypto.randomUUID()
  const now = new Date()
  const memberSince = displayMonthYear(addDays(now, -600))

  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO users
        (id, role, name, email_enc, email_hash, password_hash, phone_enc, dob_enc, address_enc,
         avatar, kyc_status, member_since, email_verified_at, created_at, updated_at)
       VALUES ($1,'customer','Peter Axelsen',$2,$3,$4,$5,$6,$7,'/img/av1.jpg','Verified',$8,$9,$10,$10)`,
      [
        userId,
        encrypt(email),
        hash,
        passwordHash,
        encrypt('+1 (415) 555-0134'),
        encrypt('1993-06-18'),
        encrypt('2401 Market Street, San Francisco, CA 94114'),
        memberSince,
        addDays(now, -600),
        addDays(now, -600),
      ],
    )
    await tx.query('INSERT INTO user_settings (user_id) VALUES ($1)', [userId])

    if (config.payments.provider === 'sandbox') {
      await tx.query(
        `INSERT INTO payment_methods
          (id, user_id, provider, provider_method_id, brand, last4, exp_month, exp_year, is_primary)
         VALUES
          ($1,$3,'sandbox','sbx_pm_4242','Visa','4291',8,2028,true),
          ($2,$3,'sandbox','sbx_pm_8812','Mastercard','8812',2,2027,false)`,
        [crypto.randomUUID(), crypto.randomUUID(), userId],
      )
    }

    const policies = [
      {
        id: 'VNX-8842-117',
        planId: 'home',
        holder: 'Peter Axelsen',
        ref: 'HO6C8888',
        status: 'active',
        purchased: addDays(now, -30),
        expires: addDays(now, 26),
        premium: 62000,
        method: 'Visa •••• 4291',
        autoRenew: true,
        term: 'Annual',
        claims: 1,
        addons: [],
      },
      {
        id: 'VNX-5519-208',
        planId: 'gadget',
        holder: 'Peter Axelsen',
        ref: 'GA92MP44',
        status: 'active',
        purchased: addDays(now, -120),
        expires: addDays(now, 240),
        premium: 15300,
        method: 'Visa •••• 4291',
        autoRenew: false,
        term: 'Annual',
        claims: 0,
        addons: [],
      },
      {
        id: 'VNX-3320-771',
        planId: 'travel',
        holder: 'Peter Axelsen',
        ref: 'TR20WL77',
        status: 'cancelled',
        purchased: addDays(now, -380),
        expires: addDays(now, -15),
        premium: 4500,
        method: 'Apple Pay',
        autoRenew: false,
        term: 'Annual',
        claims: 0,
        addons: [],
      },
      {
        id: 'VNX-2210-445',
        planId: 'medical',
        holder: 'Peter Axelsen',
        ref: 'ME10MD44',
        status: 'cancelled',
        purchased: addDays(now, -420),
        expires: addDays(now, -55),
        premium: 21300,
        method: 'Visa •••• 4291',
        autoRenew: false,
        term: 'Monthly',
        claims: 0,
        addons: [],
      },
    ]

    for (const policy of policies) {
      const plan = PLANS.find((p) => p.id === policy.planId)
      await tx.query(
        `INSERT INTO policies
          (id, user_id, plan_id, holder, ref, status, purchased_at, expires_at,
           premium_cents, coverage_cents, deductible_cents, third_party_validity,
           payment_method_label, auto_renew, term, claims_count, addons, cancelled_at,
           created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
                 CASE WHEN $6 = 'cancelled' THEN now() ELSE NULL END, $18, $18)`,
        [
          policy.id,
          userId,
          policy.planId,
          policy.holder,
          policy.ref,
          policy.status,
          isoDate(policy.purchased),
          isoDate(policy.expires),
          policy.premium,
          plan.coverageCents,
          plan.deductibleCents,
          displayShortDate(addDays(now, 365)),
          policy.method,
          policy.autoRenew,
          policy.term,
          policy.claims,
          JSON.stringify(policy.addons),
          policy.purchased,
        ],
      )
    }

    const claims = [
      {
        id: 'CLM-4471',
        policyId: 'VNX-8842-117',
        planId: 'home',
        type: 'Home',
        title: 'Water damage — Living room',
        description:
          'Pipe leak above the living room ceiling caused damage to the plaster, flooring and a bookshelf. Emergency plumber visited the same day.',
        incident: addDays(now, -22),
        amount: 185000,
        status: 'Assessment',
        priority: 'Standard',
        adjuster: 'Maria Gonzalez',
        docs: 3,
        timeline: evidenceTimeline([
          '22 days ago',
          '21 days ago',
          '18 days ago',
          null,
          null,
        ]),
        createdAt: addDays(now, -22),
      },
      {
        id: 'CLM-4380',
        policyId: 'VNX-5519-208',
        planId: 'gadget',
        type: 'Gadget',
        title: 'Screen replacement — Laptop',
        description:
          'Accidental drop cracked the display. Repaired at an authorised service centre.',
        incident: addDays(now, -120),
        amount: 42000,
        status: 'Paid',
        priority: 'Express',
        adjuster: 'David Kim',
        docs: 2,
        timeline: evidenceTimeline(
          ['120 days ago', '120 days ago', '119 days ago', '118 days ago', '116 days ago'],
          true,
        ),
        createdAt: addDays(now, -120),
      },
    ]

    for (const claim of claims) {
      await tx.query(
        `INSERT INTO claims
          (id, user_id, policy_id, plan_id, type, title, description, incident_date,
           amount_cents, status, priority, adjuster, docs, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)`,
        [
          claim.id,
          userId,
          claim.policyId,
          claim.planId,
          claim.type,
          claim.title,
          claim.description,
          isoDate(claim.incident),
          claim.amount,
          claim.status,
          claim.priority,
          claim.adjuster,
          claim.docs,
          claim.createdAt,
        ],
      )
      for (let i = 0; i < claim.timeline.length; i += 1) {
        const step = claim.timeline[i]
        await tx.query(
          `INSERT INTO claim_timeline (id, claim_id, step_order, label, date_label, done, note)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [crypto.randomUUID(), claim.id, i, step.label, step.date, step.done, step.note],
        )
      }
    }

    const transactions = [
      {
        id: 'TXN-71842',
        policyId: 'VNX-8842-117',
        kind: 'purchase',
        title: 'Home Insurance — Annual premium',
        amount: 62000,
        method: 'Visa •••• 4291',
        status: 'Paid',
        date: addDays(now, -30),
      },
      {
        id: 'TXN-71843',
        policyId: 'VNX-5519-208',
        kind: 'purchase',
        title: 'Gadget Insurance — Annual premium',
        amount: 15300,
        method: 'Visa •••• 4291',
        status: 'Paid',
        date: addDays(now, -120),
      },
      {
        id: 'TXN-70114',
        policyId: 'VNX-3320-771',
        kind: 'purchase',
        title: 'Travel Insurance — Winter top-up',
        amount: 4500,
        method: 'Apple Pay',
        status: 'Paid',
        date: addDays(now, -380),
      },
      {
        id: 'TXN-69820',
        policyId: 'VNX-2210-445',
        kind: 'purchase',
        title: 'Medical Insurance — Monthly premium',
        amount: 21300,
        method: 'Visa •••• 4291',
        status: 'Refunded',
        date: addDays(now, -420),
      },
      {
        id: 'TXN-69401',
        policyId: null,
        kind: 'purchase',
        title: 'MMP Insurance — Monthly premium',
        amount: 7400,
        method: 'Mastercard •••• 8812',
        status: 'Failed',
        date: addDays(now, -460),
      },
    ]

    for (const txn of transactions) {
      await tx.query(
        `INSERT INTO transactions
          (id, user_id, policy_id, kind, title, amount_cents, currency, method, status, provider, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,'usd',$7,$8,'seed',$9)`,
        [
          txn.id,
          userId,
          txn.policyId,
          txn.kind,
          txn.title,
          txn.amount,
          txn.method,
          txn.status,
          txn.date,
        ],
      )
    }

    const notifications = [
      {
        title: 'Policy expires in 26 days',
        body: 'Home Insurance (VNX-8842-117) is up for renewal soon.',
        type: 'Reminder',
        icon: 'clock',
        tone: 'amber',
        read: false,
        hoursAgo: 2,
      },
      {
        title: 'Claim CLM-4471 updated',
        body: 'Your assessor scheduled the inspection for next week at 10:00.',
        type: 'Claim',
        icon: 'file-check',
        tone: 'blue',
        read: false,
        hoursAgo: 5,
      },
      {
        title: 'Payment received',
        body: '$620.00 premium paid successfully with Visa •••• 4291.',
        type: 'Payment',
        icon: 'card',
        tone: 'mint',
        read: true,
        hoursAgo: 26,
      },
      {
        title: '1,200 reward points unlocked',
        body: 'Keep your policies active to unlock premium rewards and cashback.',
        type: 'Reward',
        icon: 'gift',
        tone: 'violet',
        read: true,
        hoursAgo: 50,
      },
      {
        title: 'Profile verification complete',
        body: 'Your identity documents were approved. You can now file claims instantly.',
        type: 'Account',
        icon: 'badge-check',
        tone: 'mint',
        read: true,
        hoursAgo: 170,
      },
    ]

    for (const n of notifications) {
      await tx.query(
        `INSERT INTO notifications (id, user_id, title, body, type, icon, tone, read, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          crypto.randomUUID(),
          userId,
          n.title,
          n.body,
          n.type,
          n.icon,
          n.tone,
          n.read,
          new Date(now.getTime() - n.hoursAgo * 3_600_000),
        ],
      )
    }
  })
}

export async function seedDatabase() {
  await seedPlans()
  await seedSupportContent(SUPPORT_TOPICS, FAQS)
  if (config.seed.demo && config.seed.demoPassword) {
    await seedDemoUser()
  }
}
