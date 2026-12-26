import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import { z } from 'zod'
import { config } from '../config.js'
import { run } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import {
  findUserById,
  getSettings,
  serializeUser,
  updateSettings,
  updateUserProfile,
} from '../services/users.js'
import { validate, emailSchema, safeText } from '../security/validate.js'
import { audit } from '../services/audit.js'
import { decrypt, encrypt } from '../crypto.js'
import { badRequest } from '../errors.js'

const router = express.Router()

const profileSchema = z.object({
  name: safeText(120, 2).optional(),
  email: emailSchema.optional(),
  phone: z
    .string()
    .trim()
    .max(40)
    .refine((v) => !v || v.replace(/\D/g, '').length >= 7, { message: 'Enter a valid phone number.' })
    .optional(),
  dob: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.')
    .refine((v) => {
      const date = new Date(`${v}T00:00:00Z`)
      return !Number.isNaN(date.getTime()) && date.getTime() < Date.now()
    }, 'Enter a valid date of birth.')
    .or(z.literal(''))
    .optional(),
  address: z.string().trim().max(300).optional(),
  avatar: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => !v || /^(https?:\/\/|\/img\/|\/uploads\/avatars\/)/.test(v),
      'Invalid avatar URL.',
    )
    .nullable()
    .optional(),
})

const settingsSchema = z
  .object({
    push: z.boolean().optional(),
    email: z.boolean().optional(),
    sms: z.boolean().optional(),
    marketing: z.boolean().optional(),
    biometric: z.boolean().optional(),
    autoRenew: z.boolean().optional(),
  })
  .strict()

router.get('/me', requireAuth, async (req, res) => {
  const user = await findUserById(req.user.id)
  res.json({ user: serializeUser(user), settings: await getSettings(user.id) })
})

router.patch('/me', requireAuth, validate({ body: profileSchema }), async (req, res) => {
  const emailChanged = req.body.email !== undefined
  const user = await updateUserProfile(req.user.id, req.body)
  await audit(req, {
    action: 'account.profile_updated',
    entityType: 'user',
    entityId: req.user.id,
    metadata: { fields: Object.keys(req.body), emailChanged },
  })
  res.json({ user: serializeUser(user) })
})

router.get('/me/settings', requireAuth, async (req, res) => {
  res.json({ settings: await getSettings(req.user.id) })
})

/**
 * Avatar upload — binary body, strict MIME allow-list and magic-byte check.
 * Filenames are random; the JSON parser above ignores image/* content types.
 */
const AVATAR_TYPES = {
  'image/jpeg': { ext: 'jpg', sniff: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': {
    ext: 'png',
    sniff: (b) =>
      b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a,
  },
  'image/webp': {
    ext: 'webp',
    sniff: (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
}

router.post(
  '/avatar',
  requireAuth,
  express.raw({ type: Object.keys(AVATAR_TYPES), limit: config.uploads.maxBytes }),
  async (req, res) => {
    const mime = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase()
    const type = AVATAR_TYPES[mime]
    if (!type) throw badRequest('Upload a JPEG, PNG or WebP image.')
    if (!Buffer.isBuffer(req.body) || req.body.length < 16) throw badRequest('The image file is empty.')
    if (req.body.length > config.uploads.maxBytes) throw badRequest('Image must be under 2 MB.')
    if (!type.sniff(req.body)) throw badRequest('The file does not look like a valid image.')

    const dir = path.join(config.uploads.dir, 'avatars')
    fs.mkdirSync(dir, { recursive: true })
    const filename = `${req.user.id}-${crypto.randomBytes(8).toString('hex')}.${type.ext}`
    fs.writeFileSync(path.join(dir, filename), req.body, { mode: 0o600 })
    const url = `/uploads/avatars/${filename}`
    await run('UPDATE users SET avatar = $2, updated_at = now() WHERE id = $1', [req.user.id, url])
    await audit(req, { action: 'account.avatar_updated', entityType: 'user', entityId: req.user.id })
    const user = await findUserById(req.user.id)
    res.status(201).json({ url, user: serializeUser(user) })
  },
)

router.patch('/me/settings', requireAuth, validate({ body: settingsSchema }), async (req, res) => {
  const settings = await updateSettings(req.user.id, req.body)
  await audit(req, {
    action: 'account.settings_updated',
    entityType: 'user',
    entityId: req.user.id,
    metadata: { fields: Object.keys(req.body) },
  })
  res.json({ settings })
})

router.get('/me/export', requireAuth, async (req, res) => {
  const { many } = await import('../db/index.js')
  const user = await findUserById(req.user.id)
  const [policies, claims, transactions] = await Promise.all([
    many('SELECT * FROM policies WHERE user_id = $1 ORDER BY created_at DESC', [user.id]),
    many('SELECT * FROM claims WHERE user_id = $1 ORDER BY created_at DESC', [user.id]),
    many('SELECT * FROM transactions WHERE user_id = $1 ORDER BY created_at DESC', [user.id]),
  ])
  await audit(req, { action: 'account.data_exported', entityType: 'user', entityId: user.id })
  res.set('Content-Disposition', 'attachment; filename="venox-data-export.json"')
  res.json({
    exportedAt: new Date().toISOString(),
    profile: serializeUser(user),
    policies,
    claims,
    transactions,
  })
})

/* GDPR-style deletion: blocked while active cover exists. */
router.delete('/me', requireAuth, async (req, res) => {
  const { one, run } = await import('../db/index.js')
  const active = await one(
    `SELECT count(*)::int AS n FROM policies WHERE user_id = $1 AND status = 'active'`,
    [req.user.id],
  )
  if (Number(active?.n || 0) > 0) {
    return res.status(409).json({
      error: {
        code: 'active_policies',
        message: 'Cancel your active policies before deleting your account.',
      },
    })
  }
  const placeholder = `deleted-${req.user.id}@invalid.local`
  await run(
    `UPDATE users SET disabled = true, name = 'Deleted member',
            email_enc = $2, email_hash = $3, phone_enc = NULL, dob_enc = NULL,
            address_enc = NULL, avatar = NULL, mfa_secret_enc = NULL, mfa_pending_enc = NULL,
            mfa_enabled = false, updated_at = now()
      WHERE id = $1`,
    [req.user.id, encrypt(placeholder), `deleted-${req.user.id}`],
  )
  await run(
    `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoked_reason = 'account_deleted'
      WHERE user_id = $1`,
    [req.user.id],
  )
  await audit(req, { action: 'account.deleted', entityType: 'user', entityId: req.user.id })
  res.status(204).end()
})

export { decrypt }
export default router
