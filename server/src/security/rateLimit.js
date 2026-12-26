import { one, run } from '../db/index.js'
import { ApiError } from '../errors.js'
import { logger } from '../logger.js'

/**
 * Distributed fixed-window rate limiter backed by PostgreSQL. Works across
 * multiple API instances without a Redis dependency. A production deployment
 * can swap this for Redis/Upstash without changing call sites.
 */
export function rateLimit({ name, limit, windowMs, keyGenerator, message }) {
  return async (req, res, next) => {
    try {
      const suffix = keyGenerator ? keyGenerator(req) : req.ip
      const key = `${name}:${String(suffix).slice(0, 200)}`
      const windowStart = Math.floor(Date.now() / windowMs) * windowMs
      const expiresAt = new Date(windowStart + windowMs)
      const row = await one(
        `INSERT INTO rate_limits (key, window_start, count, expires_at)
         VALUES ($1, $2, 1, $3)
         ON CONFLICT (key) DO UPDATE SET
           count = CASE WHEN rate_limits.window_start < $2 THEN 1 ELSE rate_limits.count + 1 END,
           window_start = CASE WHEN rate_limits.window_start < $2 THEN $2 ELSE rate_limits.window_start END,
           expires_at = $3
         RETURNING count, window_start`,
        [key, new Date(windowStart), expiresAt],
      )

      const count = Number(row?.count || 0)
      const remaining = Math.max(0, limit - count)
      const resetSeconds = Math.max(1, Math.ceil((new Date(row?.window_start || windowStart).getTime() + windowMs - Date.now()) / 1000))

      res.set('RateLimit-Limit', String(limit))
      res.set('RateLimit-Remaining', String(remaining))
      res.set('RateLimit-Reset', String(resetSeconds))

      if (count > limit) {
        res.set('Retry-After', String(resetSeconds))
        throw new ApiError(429, 'rate_limited', message || 'Too many requests. Please try again later.')
      }

      if (Math.random() < 0.01) {
        run('DELETE FROM rate_limits WHERE expires_at < now()').catch((err) =>
          logger.warn({ err }, 'Rate limit cleanup failed'),
        )
      }
      next()
    } catch (err) {
      if (err instanceof ApiError) return next(err)
      // Availability over strict enforcement if the limiter store is down.
      logger.error({ err, name }, 'Rate limiter unavailable')
      next()
    }
  }
}

export const ipKey = (req) => req.ip
export const emailKey = (req) => String(req.body?.email || '').trim().toLowerCase() || 'unknown'
