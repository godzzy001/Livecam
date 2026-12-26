import crypto from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { one, run } from '../db/index.js'
import { config } from '../config.js'
import { hashToken, randomToken, timingSafeEqual } from '../crypto.js'
import { forbidden, unauthorized } from '../errors.js'

const secretKey = new TextEncoder().encode(config.jwt.secret)

export async function issueAccessToken(userId, role, sessionId) {
  return new SignJWT({ role, sid: sessionId, typ: 'access' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(userId))
    .setIssuer(config.jwt.issuer)
    .setAudience(config.jwt.audience)
    .setIssuedAt()
    .setJti(crypto.randomUUID())
    .setExpirationTime(`${config.jwt.accessTtlSeconds}s`)
    .sign(secretKey)
}

export async function issueMfaChallenge(userId) {
  return new SignJWT({ typ: 'mfa' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(userId))
    .setIssuer(config.jwt.issuer)
    .setAudience(config.jwt.audience)
    .setIssuedAt()
    .setJti(crypto.randomUUID())
    .setExpirationTime(`${config.jwt.mfaChallengeTtlSeconds}s`)
    .sign(secretKey)
}

async function verifyToken(token, expectedType) {
  try {
    const { payload } = await jwtVerify(token, secretKey, {
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      algorithms: ['HS256'],
      clockTolerance: 5,
    })
    if (payload.typ !== expectedType) return null
    return payload
  } catch {
    return null
  }
}

export function verifyAccessToken(token) {
  return verifyToken(token, 'access')
}

export function verifyMfaChallenge(token) {
  return verifyToken(token, 'mfa')
}

/* ------------------------------------------------------------------ */
/* Refresh sessions                                                    */
/* ------------------------------------------------------------------ */

function parseRefreshToken(raw) {
  const value = String(raw || '')
  const dot = value.indexOf('.')
  if (dot < 1) return null
  const sessionId = value.slice(0, dot)
  const secret = value.slice(dot + 1)
  if (!/^[0-9a-f-]{36}$/i.test(sessionId) || secret.length < 20) return null
  return { sessionId, secret, raw: value }
}

export async function createSession(userId, { userAgent = null, ip = null, familyId = null, expiresDays } = {}) {
  const sessionId = crypto.randomUUID()
  const secret = randomToken(32)
  const csrfToken = randomToken(24)
  const family = familyId || crypto.randomUUID()
  const days = expiresDays || config.refresh.ttlDays
  const expiresAt = new Date(Date.now() + days * 86_400_000)

  await run(
    `INSERT INTO sessions
      (id, user_id, secret_hash, csrf_hash, family_id, user_agent, ip, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      sessionId,
      userId,
      hashToken(secret, 'refresh'),
      hashToken(csrfToken, 'csrf'),
      family,
      userAgent ? String(userAgent).slice(0, 300) : null,
      ip ? String(ip).slice(0, 64) : null,
      expiresAt,
    ],
  )

  return {
    sessionId,
    familyId: family,
    refreshToken: `${sessionId}.${secret}`,
    csrfToken,
    expiresAt,
  }
}

export async function getSession(sessionId) {
  return one('SELECT * FROM sessions WHERE id = $1', [sessionId])
}

export async function getActiveSession(sessionId) {
  return one(
    `SELECT * FROM sessions
      WHERE id = $1 AND revoked_at IS NULL AND expires_at > now()`,
    [sessionId],
  )
}

export async function rotateSession(rawToken, { userAgent = null, ip = null } = {}) {
  const parsed = parseRefreshToken(rawToken)
  if (!parsed) return { ok: false, reason: 'invalid' }

  const session = await getSession(parsed.sessionId)
  if (!session) return { ok: false, reason: 'invalid' }

  if (session.revoked_at) {
    if (session.revoked_reason === 'rotated') {
      // A rotated token was replayed: assume theft and revoke the whole family.
      await revokeFamily(session.family_id, 'reuse_detected')
      return { ok: false, reason: 'reuse' }
    }
    return { ok: false, reason: 'revoked' }
  }

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await revokeSession(session.id, 'expired')
    return { ok: false, reason: 'expired' }
  }

  if (!timingSafeEqual(hashToken(parsed.secret, 'refresh'), session.secret_hash)) {
    return { ok: false, reason: 'invalid' }
  }

  const next = await createSession(session.user_id, {
    userAgent,
    ip,
    familyId: session.family_id,
  })

  await run(
    `UPDATE sessions
        SET revoked_at = now(), revoked_reason = 'rotated', replaced_by = $2, last_used_at = now()
      WHERE id = $1 AND revoked_at IS NULL`,
    [session.id, next.sessionId],
  )

  return { ok: true, session: next, userId: session.user_id, previous: session }
}

export async function revokeSession(sessionId, reason = 'logout') {
  await run(
    `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoked_reason = $2
      WHERE id = $1`,
    [sessionId, reason],
  )
}

export async function revokeFamily(familyId, reason = 'logout') {
  await run(
    `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoked_reason = $2
      WHERE family_id = $1 AND revoked_at IS NULL`,
    [familyId, reason],
  )
}

export async function revokeAllForUser(userId, exceptSessionId = null) {
  if (exceptSessionId) {
    await run(
      `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoked_reason = 'password_change'
        WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [userId, exceptSessionId],
    )
    return
  }
  await run(
    `UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoked_reason = 'logout_all'
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  )
}

export function setAuthCookies(res, session) {
  const maxAge = Math.max(0, new Date(session.expiresAt).getTime() - Date.now())
  const base = {
    secure: config.cookie.secure,
    sameSite: 'strict',
    ...(config.cookie.domain ? { domain: config.cookie.domain } : {}),
  }
  res.cookie(config.cookie.refreshName, session.refreshToken, {
    ...base,
    httpOnly: true,
    path: config.cookie.refreshPath,
    maxAge,
  })
  res.cookie(config.cookie.csrfName, session.csrfToken, {
    ...base,
    httpOnly: false,
    path: '/',
    maxAge,
  })
}

export function clearAuthCookies(res) {
  const base = {
    secure: config.cookie.secure,
    sameSite: 'strict',
    ...(config.cookie.domain ? { domain: config.cookie.domain } : {}),
  }
  res.clearCookie(config.cookie.refreshName, { ...base, httpOnly: true, path: config.cookie.refreshPath })
  res.clearCookie(config.cookie.csrfName, { ...base, httpOnly: false, path: '/' })
}

/**
 * Double-submit CSRF check for the cookie-authenticated auth endpoints.
 * Requires: header === cookie and header hash === session.csrf_hash.
 */
export function verifyCsrf(req, session) {
  const header = req.get('x-csrf-token')
  const cookie = req.cookies?.[config.cookie.csrfName]
  if (!header || !cookie || !timingSafeEqual(header, cookie)) {
    throw forbidden('Invalid or missing CSRF token.')
  }
  if (!timingSafeEqual(hashToken(header, 'csrf'), session.csrf_hash)) {
    throw forbidden('Invalid or missing CSRF token.')
  }
}

export function assertTrustedOrigin(req) {
  const origin = req.get('origin')
  if (!origin) return // non-browser clients still need the CSRF token
  if (!config.corsOrigins.includes(origin)) {
    throw forbidden('Request origin is not allowed.')
  }
}

export async function cleanupSessions() {
  await run('DELETE FROM sessions WHERE expires_at < now() - interval \'7 days\'')
  await run('DELETE FROM one_time_tokens WHERE expires_at < now() - interval \'7 days\'')
  await run('DELETE FROM rate_limits WHERE expires_at < now()')
}

export function parseRefreshCookie(req) {
  return req.cookies?.[config.cookie.refreshName] || null
}

export function requireBearer(req) {
  const header = req.get('authorization') || ''
  if (!header.startsWith('Bearer ')) throw unauthorized()
  return header.slice(7).trim()
}
