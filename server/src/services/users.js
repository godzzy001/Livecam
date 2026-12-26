import crypto from 'node:crypto'
import { one, run, transaction } from '../db/index.js'
import { blindIndex, decrypt, encrypt } from '../crypto.js'
import { hashPassword, verifyPassword } from '../security/passwords.js'
import { displayMonthYear } from '../lib/format.js'
import { conflict } from '../errors.js'
import { config } from '../config.js'

const MAX_FAILED = 5
const LOCK_MINUTES = 15

export function serializeUser(row) {
  if (!row) return null
  const email = decrypt(row.email_enc)
  return {
    id: row.id,
    name: row.name,
    email,
    phone: decrypt(row.phone_enc) || '',
    dob: decrypt(row.dob_enc) || '',
    address: decrypt(row.address_enc) || '',
    avatar: row.avatar || null,
    memberSince: row.member_since,
    kyc: row.kyc_status,
    role: row.role,
    mfaEnabled: !!row.mfa_enabled,
    createdAt: row.created_at,
    // Lets the client hide demo-only affordances (e.g. resetting demo data).
    isDemo: !!email && email.toLowerCase() === config.seed.demoEmail,
  }
}

export async function findUserByEmail(email) {
  const hash = blindIndex(String(email).trim().toLowerCase())
  return one('SELECT * FROM users WHERE email_hash = $1 AND disabled = false', [hash])
}

export async function findUserById(id) {
  return one('SELECT * FROM users WHERE id = $1 AND disabled = false', [id])
}

export async function emailExists(email, excludeUserId = null) {
  const hash = blindIndex(String(email).trim().toLowerCase())
  const row = await one('SELECT id FROM users WHERE email_hash = $1', [hash])
  if (!row) return false
  return !excludeUserId || row.id !== excludeUserId
}

export async function createUser({
  name,
  email,
  password,
  role = 'customer',
  kycStatus = 'Pending',
  avatar = null,
  phone = '',
  dob = '',
  address = '',
  id = crypto.randomUUID(),
  memberSince = displayMonthYear(new Date()),
  emailVerified = false,
  passwordAlreadyHashed = false,
}) {
  const normalizedEmail = String(email).trim().toLowerCase()
  if (await emailExists(normalizedEmail)) {
    throw conflict('An account with these details already exists.')
  }
  const passwordHash = passwordAlreadyHashed ? password : await hashPassword(password)
  const now = new Date()

  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO users
        (id, role, name, email_enc, email_hash, password_hash, phone_enc, dob_enc, address_enc,
         avatar, kyc_status, member_since, email_verified_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)`,
      [
        id,
        role,
        name,
        encrypt(normalizedEmail),
        blindIndex(normalizedEmail),
        passwordHash,
        encrypt(phone || ''),
        encrypt(dob || ''),
        encrypt(address || ''),
        avatar,
        kycStatus,
        memberSince,
        emailVerified ? now : null,
        now,
      ],
    )
    await tx.query(
      `INSERT INTO user_settings (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [id],
    )
  })

  return findUserById(id)
}

export async function verifyUserPassword(user, password) {
  return verifyPassword(password, user?.password_hash)
}

export async function recordFailedLogin(user) {
  if (!user) return
  const count = Number(user.failed_login_count || 0) + 1
  const lockedUntil = count >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null
  await run(
    `UPDATE users
        SET failed_login_count = $2,
            locked_until = COALESCE($3, locked_until),
            updated_at = now()
      WHERE id = $1`,
    [user.id, count, lockedUntil],
  )
}

export async function recordSuccessfulLogin(user) {
  await run(
    `UPDATE users
        SET failed_login_count = 0, locked_until = NULL, updated_at = now()
      WHERE id = $1`,
    [user.id],
  )
}

export function isLocked(user) {
  return !!(user?.locked_until && new Date(user.locked_until).getTime() > Date.now())
}

export async function updateUserProfile(userId, patch) {
  const fields = []
  const values = []
  const add = (sql, value) => {
    values.push(value)
    fields.push(`${sql} = $${values.length}`)
  }

  if (patch.name !== undefined) add('name', patch.name)
  if (patch.avatar !== undefined) add('avatar', patch.avatar || null)
  if (patch.phone !== undefined) add('phone_enc', encrypt(patch.phone))
  if (patch.dob !== undefined) add('dob_enc', encrypt(patch.dob))
  if (patch.address !== undefined) add('address_enc', encrypt(patch.address))

  if (patch.email !== undefined) {
    const email = String(patch.email).trim().toLowerCase()
    if (await emailExists(email, userId)) {
      throw conflict('That email address is already in use.', { email: 'That email address is already in use.' })
    }
    add('email_enc', encrypt(email))
    add('email_hash', blindIndex(email))
    add('email_verified_at', null)
  }

  if (!fields.length) return findUserById(userId)
  values.push(userId)
  await run(
    `UPDATE users SET ${fields.join(', ')}, updated_at = now() WHERE id = $${values.length}`,
    values,
  )
  return findUserById(userId)
}

export async function setPassword(userId, newPassword) {
  const hash = await hashPassword(newPassword)
  await run(
    `UPDATE users SET password_hash = $2, password_changed_at = now(), updated_at = now() WHERE id = $1`,
    [userId, hash],
  )
}

export async function changePassword(user, currentPassword, newPassword) {
  if (!(await verifyUserPassword(user, currentPassword))) return false
  await setPassword(user.id, newPassword)
  return true
}

export async function getSettings(userId) {
  const row = await one('SELECT * FROM user_settings WHERE user_id = $1', [userId])
  return {
    push: row?.push ?? true,
    email: row?.email ?? true,
    sms: row?.sms ?? false,
    marketing: row?.marketing ?? false,
    biometric: row?.biometric ?? true,
    autoRenew: row?.auto_renew ?? true,
  }
}

export async function updateSettings(userId, patch) {
  const map = {
    push: 'push',
    email: 'email',
    sms: 'sms',
    marketing: 'marketing',
    biometric: 'biometric',
    autoRenew: 'auto_renew',
  }
  const fields = []
  const values = []
  for (const [key, column] of Object.entries(map)) {
    if (patch[key] !== undefined) {
      values.push(!!patch[key])
      fields.push(`${column} = $${values.length}`)
    }
  }
  if (!fields.length) return getSettings(userId)
  values.push(userId)
  await run(
    `UPDATE user_settings SET ${fields.join(', ')}, updated_at = now() WHERE user_id = $${values.length}`,
    values,
  )
  return getSettings(userId)
}

export async function listUsers({ limit = 25, offset = 0 } = {}) {
  return one(
    `SELECT
       (SELECT count(*) FROM users)::int AS total,
       COALESCE(json_agg(json_build_object(
         'id', u.id, 'name', u.name, 'role', u.role,
         'kyc', u.kyc_status, 'createdAt', u.created_at, 'disabled', u.disabled
       ) ORDER BY u.created_at DESC), '[]'::json) AS rows
     FROM (
       SELECT * FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2
     ) u`,
    [limit, offset],
  )
}
