import { config } from '../config.js'
import { forbidden } from '../errors.js'

/**
 * Defence-in-depth against CSRF and cross-site request forgery:
 * every state-changing browser request must come from an allow-listed
 * origin. Non-browser clients that send no Origin are still protected by
 * bearer tokens / CSRF tokens, never cookies alone.
 */
export function trustedOriginGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
  const origin = req.get('origin')
  if (!origin) return next()
  if (!config.corsOrigins.includes(origin)) {
    return next(forbidden('Request origin is not allowed.'))
  }
  return next()
}

/** Reject state-changing bodies that are not JSON (blocks form-based CSRF). */
export function jsonContentGuard(req, _res, next) {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next()
  if (req.path.startsWith('/api/webhooks/')) return next()
  // Avatar uploads use a raw image body, validated strictly in the route.
  if (req.path === '/api/account/avatar') return next()
  if (!req.is('application/json') && req.headers['content-length'] !== '0') {
    return next(forbidden('Content-Type must be application/json.'))
  }
  return next()
}
