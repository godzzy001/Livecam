import { findUserById } from '../services/users.js'
import { getActiveSession, requireBearer, verifyAccessToken } from '../security/tokens.js'
import { forbidden, unauthorized } from '../errors.js'

export async function requireAuth(req, _res, next) {
  const token = requireBearer(req)
  const payload = await verifyAccessToken(token)
  if (!payload || !payload.sub || !payload.sid) throw unauthorized()

  const session = await getActiveSession(payload.sid)
  if (!session || session.user_id !== payload.sub) {
    throw unauthorized('Your session has expired. Please sign in again.')
  }

  const user = await findUserById(payload.sub)
  if (!user) throw unauthorized('Your session has expired. Please sign in again.')
  if (payload.role !== user.role) {
    // Role changes revoke existing privileges immediately.
    throw unauthorized('Your session has expired. Please sign in again.')
  }

  req.user = { id: user.id, role: user.role, name: user.name }
  req.userRow = user
  req.session = session
  req.accessPayload = payload
  next()
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) throw unauthorized()
    if (!roles.includes(req.user.role)) throw forbidden()
    next()
  }
}

export const requireStaff = requireRole('support_agent', 'admin')
export const requireAdmin = requireRole('admin')
