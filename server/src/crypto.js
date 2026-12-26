import crypto from 'node:crypto'
import { config } from './config.js'

const KEY = config.encryptionKey
const VERSION = 'v1'

/** AES-256-GCM encryption for sensitive columns (PII, MFA secrets). */
export function encrypt(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') return null
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv)
  cipher.setAAD(Buffer.from(VERSION))
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${VERSION}:${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`
}

export function decrypt(value) {
  if (!value) return null
  const parts = String(value).split(':')
  if (parts.length !== 4 || parts[0] !== VERSION) {
    // Legacy/plaintext value — never written by current code, but read
    // defensively so migrations from older data do not crash the API.
    return String(value)
  }
  try {
    const [, ivB64, tagB64, dataB64] = parts
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(ivB64, 'base64'))
    decipher.setAAD(Buffer.from(VERSION))
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    // Authentication failure: treat as unavailable rather than leaking
    // whether the ciphertext was tampered with.
    return null
  }
}

export function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(`${VERSION}:`) && value.split(':').length === 4
}

/** Deterministic blind index for lookup on encrypted columns. */
export function blindIndex(value) {
  return crypto
    .createHmac('sha256', KEY)
    .update(`blind-index:${String(value).trim().toLowerCase()}`)
    .digest('base64url')
}

/** Keyed digest for bearer tokens / one-time tokens stored in the DB. */
export function hashToken(token, purpose = 'token') {
  return crypto
    .createHmac('sha256', config.refresh.secret)
    .update(`${purpose}:${token}`)
    .digest('base64url')
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url')
}

export function timingSafeEqual(a, b) {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  if (left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex')
}

/* ------------------------------------------------------------------ */
/* TOTP (RFC 6238) — no external dependency                            */
/* ------------------------------------------------------------------ */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Encode(buffer) {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of buffer) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  return output
}

export function base32Decode(input) {
  const clean = String(input).replace(/=+$/g, '').replace(/\s+/g, '').toUpperCase()
  let bits = 0
  let value = 0
  const output = []
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char)
    if (idx === -1) throw new Error('Invalid base32 character')
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(output)
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20))
}

function hotp(secret, counter) {
  const key = base32Decode(secret)
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE(BigInt(counter))
  const digest = crypto.createHmac('sha1', key).update(buf).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3]
  return String(binary % 1_000_000).padStart(6, '0')
}

/**
 * Verify a 6-digit TOTP code.
 * Returns the matched time-step counter (for replay prevention) or null.
 */
export function verifyTotp(secret, code, { window = 1, stepSeconds = 30, now = Date.now() } = {}) {
  const normalized = String(code || '').replace(/\D/g, '')
  if (normalized.length !== 6) return null
  const counter = Math.floor(now / 1000 / stepSeconds)
  for (let offset = -window; offset <= window; offset += 1) {
    const candidate = counter + offset
    if (timingSafeEqual(hotp(secret, candidate), normalized)) return candidate
  }
  return null
}

export function totpCode(secret, { stepSeconds = 30, now = Date.now() } = {}) {
  return hotp(secret, Math.floor(now / 1000 / stepSeconds))
}

export function totpUri({ secret, email, issuer = 'Venox' }) {
  const label = encodeURIComponent(`${issuer}:${email}`)
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  })
  return `otpauth://totp/${label}?${params.toString()}`
}
