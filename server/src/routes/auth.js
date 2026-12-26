import crypto from 'node:crypto'
import express from 'express'
import QRCode from 'qrcode'
import { z } from 'zod'
import { config } from '../config.js'
import { one, run, transaction } from '../db/index.js'
import {
  decrypt,
  encrypt,
  generateTotpSecret,
  hashToken,
  totpUri,
  verifyTotp,
} from '../crypto.js'
import { passwordIssues } from '../security/passwords.js'
import { rateLimit, emailKey } from '../security/rateLimit.js'
import { emailSchema, passwordSchema, safeText, validate } from '../security/validate.js'
import {
  assertTrustedOrigin,
  clearAuthCookies,
  createSession,
  issueAccessToken,
  issueMfaChallenge,
  parseRefreshCookie,
  requireBearer,
  revokeAllForUser,
  revokeFamily,
  revokeSession,
  rotateSession,
  setAuthCookies,
  verifyCsrf,
  verifyMfaChallenge,
  verifyAccessToken,
} from '../security/tokens.js'
import { requireAuth } from '../middleware/auth.js'
import {
  changePassword,
  createUser,
  findUserByEmail,
  findUserById,
  isLocked,
  recordFailedLogin,
  recordSuccessfulLogin,
  serializeUser,
  verifyUserPassword,
} from '../services/users.js'
import { audit } from '../services/audit.js'
import { badRequest, conflict, unauthorized } from '../errors.js'

const router = express.Router()

const registerSchema = z.object({
  name: safeText(120, 2),
  email: emailSchema,
  password: passwordSchema,
})

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
})

const mfaSchema = z.object({
  challengeToken: z.string().min(20).max(4096),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit authenticator code.'),
})

const codeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit authenticator code.'),
})

const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
})

const forgotSchema = z.object({ email: emailSchema })

const resetSchema = z.object({
  token: z.string().min(20).max(500),
  password: passwordSchema,
})

async function completeLogin(req, res, user) {
  const session = await createSession(user.id, {
    userAgent: req.get('user-agent'),
    ip: req.ip,
  })
  const accessToken = await issueAccessToken(user.id, user.role, session.sessionId)
  setAuthCookies(res, session)
  await recordSuccessfulLogin(user)
  await audit(req, {
    action: 'auth.login',
    entityType: 'user',
    entityId: user.id,
    actorId: user.id,
    actorRole: user.role,
  })
  return res.json({
    user: serializeUser(user),
    accessToken,
    expiresIn: config.jwt.accessTtlSeconds,
  })
}

/* ------------------------------------------------------------------ */
/* Register                                                            */
/* ------------------------------------------------------------------ */

router.post(
  '/register',
  rateLimit({ name: 'register', limit: 10, windowMs: 60 * 60_000 }),
  validate({ body: registerSchema }),
  async (req, res) => {
    assertTrustedOrigin(req)
    const { name, email, password } = req.body
    const issues = passwordIssues(password)
    if (issues.length) throw badRequest(issues[0], { password: issues[0] })

    const existing = await findUserByEmail(email)
    if (existing) throw conflict('An account with these details already exists.')

    const user = await createUser({ name, email, password, role: 'customer' })
    await audit(req, {
      action: 'auth.register',
      entityType: 'user',
      entityId: user.id,
      actorId: user.id,
      actorRole: user.role,
    })
    return completeLogin(req, res, user)
  },
)

/* ------------------------------------------------------------------ */
/* Login                                                               */
/* ------------------------------------------------------------------ */

router.post(
  '/login',
  rateLimit({
    name: 'login-ip',
    limit: 15,
    windowMs: 15 * 60_000,
    keyGenerator: (req) => req.ip,
    message: 'Too many sign-in attempts. Please wait a few minutes.',
  }),
  rateLimit({
    name: 'login-account',
    limit: 8,
    windowMs: 15 * 60_000,
    keyGenerator: emailKey,
    message: 'Too many sign-in attempts for this account. Please wait a few minutes.',
  }),
  validate({ body: loginSchema }),
  async (req, res) => {
    assertTrustedOrigin(req)
    const { email, password } = req.body
    const user = await findUserByEmail(email)
    const generic = 'Incorrect email or password.'

    if (!user) {
      await verifyUserPassword(null, password)
      await audit(req, { action: 'auth.login_failed', metadata: { email } })
      throw unauthorized(generic)
    }

    if (user.disabled) {
      await audit(req, { action: 'auth.login_blocked', entityType: 'user', entityId: user.id })
      throw unauthorized('This account has been disabled. Contact support.')
    }

    if (isLocked(user)) {
      await audit(req, { action: 'auth.login_locked', entityType: 'user', entityId: user.id })
      throw unauthorized('This account is temporarily locked. Try again in 15 minutes.')
    }

    const ok = await verifyUserPassword(user, password)
    if (!ok) {
      await recordFailedLogin(user)
      await audit(req, { action: 'auth.login_failed', entityType: 'user', entityId: user.id })
      throw unauthorized(generic)
    }

    if (user.mfa_enabled) {
      const challengeToken = await issueMfaChallenge(user.id)
      await audit(req, {
        action: 'auth.mfa_challenge',
        entityType: 'user',
        entityId: user.id,
      })
      return res.json({
        mfaRequired: true,
        challengeToken,
        expiresIn: config.jwt.mfaChallengeTtlSeconds,
      })
    }

    return completeLogin(req, res, user)
  },
)

router.post(
  '/mfa/verify',
  rateLimit({
    name: 'mfa-verify',
    limit: 10,
    windowMs: 10 * 60_000,
    message: 'Too many verification attempts. Please sign in again.',
  }),
  validate({ body: mfaSchema }),
  async (req, res) => {
    assertTrustedOrigin(req)
    const payload = await verifyMfaChallenge(req.body.challengeToken)
    if (!payload?.sub) throw unauthorized('Your verification session expired. Please sign in again.')

    const user = await findUserById(payload.sub)
    if (!user || !user.mfa_enabled) throw unauthorized('Verification is not available.')

    const secret = decrypt(user.mfa_secret_enc)
    const counter = verifyTotp(secret, req.body.code)
    if (counter === null) {
      await audit(req, { action: 'auth.mfa_failed', entityType: 'user', entityId: user.id })
      throw unauthorized('That code is not valid. Try the next one.')
    }
    if (user.mfa_last_counter !== null && counter <= Number(user.mfa_last_counter)) {
      throw unauthorized('That code has already been used. Wait for the next code.')
    }

    await run('UPDATE users SET mfa_last_counter = $2, updated_at = now() WHERE id = $1', [
      user.id,
      counter,
    ])
    return completeLogin(req, res, user)
  },
)

/* ------------------------------------------------------------------ */
/* Refresh / logout                                                    */
/* ------------------------------------------------------------------ */

router.post(
  '/refresh',
  rateLimit({ name: 'refresh', limit: 120, windowMs: 15 * 60_000 }),
  async (req, res) => {
    assertTrustedOrigin(req)
    const raw = parseRefreshCookie(req)
    if (!raw) throw unauthorized('No active session.')

    const sessionId = raw.split('.')[0]
    const existing = sessionId
      ? await one('SELECT * FROM sessions WHERE id = $1', [sessionId])
      : null
    if (!existing) {
      clearAuthCookies(res)
      throw unauthorized('No active session.')
    }
    verifyCsrf(req, existing)

    const result = await rotateSession(raw, {
      userAgent: req.get('user-agent'),
      ip: req.ip,
    })

    if (!result.ok) {
      clearAuthCookies(res)
      if (result.reason === 'reuse') {
        await audit(req, {
          action: 'auth.refresh_reuse_detected',
          entityType: 'session',
          entityId: existing.id,
          actorId: existing.user_id,
        })
      }
      throw unauthorized('Your session has expired. Please sign in again.')
    }

    const user = await findUserById(result.userId)
    if (!user) {
      await revokeSession(result.session.sessionId, 'user_missing')
      clearAuthCookies(res)
      throw unauthorized('Your session has expired. Please sign in again.')
    }

    const accessToken = await issueAccessToken(user.id, user.role, result.session.sessionId)
    setAuthCookies(res, result.session)
    req.user = { id: user.id, role: user.role, name: user.name }
    await audit(req, {
      action: 'auth.refresh',
      entityType: 'session',
      entityId: result.session.sessionId,
      actorId: user.id,
      actorRole: user.role,
    })
    return res.json({
      user: serializeUser(user),
      accessToken,
      expiresIn: config.jwt.accessTtlSeconds,
    })
  },
)

router.post('/logout', async (req, res) => {
  assertTrustedOrigin(req)
  const raw = parseRefreshCookie(req)
  if (raw) {
    const sessionId = raw.split('.')[0]
    const session = sessionId ? await one('SELECT * FROM sessions WHERE id = $1', [sessionId]) : null
    if (session) {
      verifyCsrf(req, session)
      await revokeSession(session.id, 'logout')
      await audit(req, {
        action: 'auth.logout',
        entityType: 'session',
        entityId: session.id,
        actorId: session.user_id,
      })
    }
  }
  clearAuthCookies(res)
  return res.status(204).end()
})

router.post('/logout-all', requireAuth, async (req, res) => {
  await revokeAllForUser(req.user.id)
  clearAuthCookies(res)
  await audit(req, { action: 'auth.logout_all', entityType: 'user', entityId: req.user.id })
  return res.status(204).end()
})

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

router.get('/sessions', requireAuth, async (req, res) => {
  const { many } = await import('../db/index.js')
  const rows = await many(
    `SELECT id, user_agent, ip, created_at, last_used_at, expires_at, revoked_at
       FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
      ORDER BY last_used_at DESC LIMIT 20`,
    [req.user.id],
  )
  res.json({
    sessions: rows.map((row) => ({
      id: row.id,
      current: row.id === req.session.id,
      userAgent: row.user_agent,
      ip: row.ip,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      expiresAt: row.expires_at,
    })),
  })
})

router.delete('/sessions/:id', requireAuth, async (req, res) => {
  const id = z.string().uuid().parse(req.params.id)
  const session = await one('SELECT * FROM sessions WHERE id = $1 AND user_id = $2', [
    id,
    req.user.id,
  ])
  if (!session) return res.status(204).end()
  await revokeSession(id, 'revoked_by_user')
  await audit(req, { action: 'auth.session_revoked', entityType: 'session', entityId: id })
  return res.status(204).end()
})

/* ------------------------------------------------------------------ */
/* Password                                                            */
/* ------------------------------------------------------------------ */

router.post(
  '/password',
  requireAuth,
  rateLimit({ name: 'password-change', limit: 10, windowMs: 60 * 60_000 }),
  validate({ body: passwordChangeSchema }),
  async (req, res) => {
    const { currentPassword, newPassword } = req.body
    if (currentPassword === newPassword) {
      throw badRequest('Choose a password you have not used before.', {
        newPassword: 'Choose a different password.',
      })
    }
    const issues = passwordIssues(newPassword)
    if (issues.length) throw badRequest(issues[0], { newPassword: issues[0] })

    const user = await findUserById(req.user.id)
    const ok = await changePassword(user, currentPassword, newPassword)
    if (!ok) throw badRequest('Current password is incorrect.', { currentPassword: 'Incorrect password.' })

    await revokeAllForUser(user.id, req.session.id)
    await audit(req, { action: 'auth.password_changed', entityType: 'user', entityId: user.id })
    res.json({ ok: true })
  },
)

router.post(
  '/forgot-password',
  rateLimit({ name: 'forgot-password', limit: 5, windowMs: 60 * 60_000 }),
  validate({ body: forgotSchema }),
  async (req, res) => {
    assertTrustedOrigin(req)
    const user = await findUserByEmail(req.body.email)
    if (user) {
      const token = crypto.randomBytes(32).toString('base64url')
      await run(
        `INSERT INTO one_time_tokens (id, user_id, purpose, token_hash, expires_at)
         VALUES ($1,$2,'password_reset',$3, now() + interval '1 hour')`,
        [crypto.randomUUID(), user.id, hashToken(token, 'password_reset')],
      )
      await audit(req, {
        action: 'auth.password_reset_requested',
        entityType: 'user',
        entityId: user.id,
      })
      // Email delivery is intentionally pluggable; the token is never returned
      // in production and never logged.
      if (!config.isProd && process.env.DEV_RETURN_RESET_TOKEN === 'true') {
        return res.status(202).json({ ok: true, devToken: token })
      }
    }
    return res.status(202).json({ ok: true })
  },
)

router.post(
  '/reset-password',
  rateLimit({ name: 'reset-password', limit: 10, windowMs: 60 * 60_000 }),
  validate({ body: resetSchema }),
  async (req, res) => {
    assertTrustedOrigin(req)
    const issues = passwordIssues(req.body.password)
    if (issues.length) throw badRequest(issues[0], { password: issues[0] })

    const row = await one(
      `SELECT * FROM one_time_tokens
        WHERE token_hash = $1 AND purpose = 'password_reset'
          AND used_at IS NULL AND expires_at > now()`,
      [hashToken(req.body.token, 'password_reset')],
    )
    if (!row) throw badRequest('This reset link is invalid or has expired.')

    const { hashPassword } = await import('../security/passwords.js')
    const passwordHash = await hashPassword(req.body.password)
    await transaction(async (tx) => {
      await tx.query('UPDATE one_time_tokens SET used_at = now() WHERE id = $1', [row.id])
      await tx.query(
        `UPDATE users SET password_hash = $2, password_changed_at = now(), updated_at = now()
          WHERE id = $1`,
        [row.user_id, passwordHash],
      )
      await tx.query(
        `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoked_reason = 'password_reset'
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [row.user_id],
      )
    })
    await audit(req, {
      action: 'auth.password_reset',
      entityType: 'user',
      entityId: row.user_id,
      actorId: row.user_id,
    })
    return res.json({ ok: true })
  },
)

/* ------------------------------------------------------------------ */
/* MFA                                                                 */
/* ------------------------------------------------------------------ */

router.post('/mfa/setup', requireAuth, async (req, res) => {
  const user = await findUserById(req.user.id)
  if (user.mfa_enabled) throw conflict('MFA is already enabled.')

  const secret = generateTotpSecret()
  await run('UPDATE users SET mfa_pending_enc = $2, updated_at = now() WHERE id = $1', [
    user.id,
    encrypt(secret),
  ])
  const uri = totpUri({ secret, email: decrypt(user.email_enc) || user.name })
  const qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 })
  await audit(req, { action: 'auth.mfa_setup_started', entityType: 'user', entityId: user.id })
  res.json({ secret, uri, qrDataUrl })
})

router.post('/mfa/enable', requireAuth, validate({ body: codeSchema }), async (req, res) => {
  const user = await findUserById(req.user.id)
  if (user.mfa_enabled) throw conflict('MFA is already enabled.')
  const secret = decrypt(user.mfa_pending_enc)
  if (!secret) throw badRequest('Start MFA setup first.')
  const counter = verifyTotp(secret, req.body.code)
  if (counter === null) throw badRequest('That code is not valid. Try the next one.')

  await run(
    `UPDATE users SET mfa_enabled = true, mfa_secret_enc = $2, mfa_pending_enc = NULL,
            mfa_last_counter = $3, mfa_enabled_at = now(), updated_at = now()
      WHERE id = $1`,
    [user.id, encrypt(secret), counter],
  )
  await audit(req, { action: 'auth.mfa_enabled', entityType: 'user', entityId: user.id })
  res.json({ ok: true })
})

router.post(
  '/mfa/disable',
  requireAuth,
  validate({ body: z.object({ password: z.string().min(1).max(200), code: z.string().trim().min(6).max(6) }) }),
  async (req, res) => {
    const user = await findUserById(req.user.id)
    if (!user.mfa_enabled) throw badRequest('MFA is not enabled.')
    const ok = await verifyUserPassword(user, req.body.password)
    if (!ok) throw badRequest('Password is incorrect.', { password: 'Incorrect password.' })
    const secret = decrypt(user.mfa_secret_enc)
    if (verifyTotp(secret, req.body.code) === null) {
      throw badRequest('That code is not valid.', { code: 'Invalid code.' })
    }
    await run(
      `UPDATE users SET mfa_enabled = false, mfa_secret_enc = NULL, mfa_pending_enc = NULL,
              mfa_last_counter = NULL, updated_at = now() WHERE id = $1`,
      [user.id],
    )
    await audit(req, { action: 'auth.mfa_disabled', entityType: 'user', entityId: user.id })
    res.json({ ok: true })
  },
)

/* ------------------------------------------------------------------ */
/* Introspection helper used by tests / clients                        */
/* ------------------------------------------------------------------ */

router.get('/verify', async (req, res) => {
  const header = req.get('authorization') || ''
  const payload = header.startsWith('Bearer ')
    ? await verifyAccessToken(header.slice(7).trim())
    : null
  res.json({ valid: !!payload, role: payload?.role || null })
})

export { completeLogin, requireBearer }
export default router
