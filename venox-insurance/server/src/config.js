import 'dotenv/config'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const serverRoot = path.resolve(__dirname, '..')
const repoRoot = path.resolve(serverRoot, '..')

const env = process.env
const nodeEnv = env.NODE_ENV || 'development'
const isProd = nodeEnv === 'production'
const isTest = nodeEnv === 'test'

/* ------------------------------------------------------------------ */
/* Dev secrets                                                         */
/* ------------------------------------------------------------------ */
/*
 * In production every secret MUST come from the environment (or a real
 * secrets manager injected as env vars). In development we generate
 * random secrets once and persist them to a git-ignored file so local
 * data remains decryptable across restarts. No secret is ever hardcoded.
 */
function loadDevSecrets() {
  const dir = path.join(serverRoot, '.data')
  const file = path.join(dir, 'dev-secrets.json')
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (parsed.jwtSecret && parsed.refreshSecret && parsed.encryptionKey && parsed.sandboxWebhookSecret) {
      return parsed
    }
  } catch {
    /* create below */
  }
  fs.mkdirSync(dir, { recursive: true })
  const generated = {
    jwtSecret: crypto.randomBytes(48).toString('base64url'),
    refreshSecret: crypto.randomBytes(48).toString('base64url'),
    encryptionKey: crypto.randomBytes(32).toString('base64'),
    sandboxWebhookSecret: crypto.randomBytes(32).toString('base64url'),
  }
  fs.writeFileSync(file, JSON.stringify(generated, null, 2), { mode: 0o600 })
  return generated
}

const devSecrets = isProd ? null : loadDevSecrets()

function secret(name, devValue) {
  const value = isProd ? env[name] : env[name] || devValue
  if (!value) {
    throw new Error(`Missing required secret: ${name}. See .env.example.`)
  }
  if (isProd && name !== 'DATA_ENCRYPTION_KEY' && value.length < 32) {
    throw new Error(`${name} must be at least 32 characters in production.`)
  }
  return value
}

function parseEncryptionKey(raw) {
  if (!raw) return null
  const trimmed = raw.trim()
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return Buffer.from(trimmed, 'hex')
  try {
    const buf = Buffer.from(trimmed, 'base64')
    if (buf.length === 32) return buf
  } catch {
    /* fall through */
  }
  throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes encoded as base64 or 64 hex characters.')
}

const encryptionKey = parseEncryptionKey(
  isProd ? env.DATA_ENCRYPTION_KEY : env.DATA_ENCRYPTION_KEY || devSecrets.encryptionKey,
)

if (!encryptionKey || encryptionKey.length !== 32) {
  throw new Error('A 32-byte DATA_ENCRYPTION_KEY is required.')
}

const corsOrigins = (env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

if (isProd && corsOrigins.some((o) => o === '*' || !o.startsWith('https://'))) {
  throw new Error('CORS_ORIGINS must be an explicit https:// allowlist in production.')
}

const paymentsProvider = (env.PAYMENTS_PROVIDER || (isProd ? 'stripe' : 'sandbox')).toLowerCase()
if (!['sandbox', 'stripe'].includes(paymentsProvider)) {
  throw new Error('PAYMENTS_PROVIDER must be "stripe" or "sandbox".')
}
if (isProd && paymentsProvider !== 'stripe') {
  throw new Error('The sandbox payment provider is disabled in production. Set PAYMENTS_PROVIDER=stripe.')
}
if (paymentsProvider === 'stripe' && (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET)) {
  throw new Error('Stripe payments require STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET.')
}

const bcryptRounds = Number(env.BCRYPT_ROUNDS || (isTest ? 4 : 12))
if (!Number.isInteger(bcryptRounds) || bcryptRounds < 4 || bcryptRounds > 15) {
  throw new Error('BCRYPT_ROUNDS must be an integer between 4 and 15.')
}

export const config = Object.freeze({
  env: nodeEnv,
  isProd,
  isTest,
  serverRoot,
  repoRoot,
  host: env.HOST || '127.0.0.1',
  port: Number(env.PORT || 4000),
  trustProxy: env.TRUST_PROXY === 'false' ? false : Number(env.TRUST_PROXY || 1),
  corsOrigins,
  cookie: {
    secure: isProd ? true : env.COOKIE_SECURE === 'true',
    domain: env.COOKIE_DOMAIN || undefined,
    accessName: 'venox_at',
    refreshName: 'venox_rt',
    csrfName: 'venox_csrf',
    refreshPath: '/api/auth',
  },
  jwt: {
    secret: secret('JWT_SECRET', devSecrets?.jwtSecret),
    issuer: 'venox-api',
    audience: 'venox-web',
    accessTtlSeconds: Number(env.ACCESS_TOKEN_TTL || 900),
    mfaChallengeTtlSeconds: 300,
  },
  refresh: {
    secret: secret('REFRESH_TOKEN_SECRET', devSecrets?.refreshSecret),
    ttlDays: Number(env.REFRESH_TOKEN_TTL_DAYS || 30),
  },
  encryptionKey,
  bcryptRounds,
  db: {
    driver: (env.DB_DRIVER || 'auto').toLowerCase(),
    url: env.DATABASE_URL || '',
    pgliteDir: env.PGLITE_DIR || path.join(serverRoot, '.data', 'pg'),
    poolMax: Number(env.DB_POOL_MAX || 10),
    ssl: env.DB_SSL === 'disable' ? false : { rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' },
  },
  payments: {
    provider: paymentsProvider,
    stripeSecretKey: env.STRIPE_SECRET_KEY || '',
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
    stripeSuccessUrl: env.STRIPE_SUCCESS_URL || 'http://localhost:5173/?checkout=success',
    stripeCancelUrl: env.STRIPE_CANCEL_URL || 'http://localhost:5173/?checkout=cancel',
    sandboxWebhookSecret: env.SANDBOX_WEBHOOK_SECRET || devSecrets?.sandboxWebhookSecret || '',
  },
  seed: {
    demo: isProd ? env.SEED_DEMO === 'true' : env.SEED_DEMO !== 'false',
    demoEmail: (env.DEMO_EMAIL || 'demo@venox.app').toLowerCase(),
    demoPassword: env.DEMO_PASSWORD || (isProd ? '' : 'demo1234'),
  },
  uploads: {
    dir: path.resolve(repoRoot, env.UPLOAD_DIR || 'server/.data/uploads'),
    maxBytes: Number(env.MAX_UPLOAD_BYTES || 2 * 1024 * 1024),
  },
  logLevel: env.LOG_LEVEL || (isTest ? 'silent' : 'info'),
  passwordMinLength: 8,
})

if (config.seed.demo && isProd && config.seed.demoPassword.length < 12) {
  throw new Error('SEED_DEMO is enabled in production but DEMO_PASSWORD is missing or too short.')
}
