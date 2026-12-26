import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import compression from 'compression'
import cookieParser from 'cookie-parser'
import { config } from './config.js'
import { dbHealth } from './db/index.js'
import { requestContext, httpLogger } from './middleware/requestContext.js'
import { jsonContentGuard, trustedOriginGuard } from './middleware/origin.js'
import { rateLimit } from './security/rateLimit.js'
import { errorHandler, notFoundHandler } from './errors.js'
import authRoutes from './routes/auth.js'
import accountRoutes from './routes/account.js'
import planRoutes from './routes/plans.js'
import policyRoutes from './routes/policies.js'
import claimRoutes from './routes/claims.js'
import paymentRoutes from './routes/payments.js'
import notificationRoutes from './routes/notifications.js'
import supportRoutes, { supportStaffRouter } from './routes/support.js'
import adminRoutes from './routes/admin.js'
import devRoutes from './routes/dev.js'
import webhookRoutes from './routes/webhooks.js'
import { logger } from './logger.js'

/**
 * Build the Express application. Kept as a factory so tests can import it
 * without starting a listener, and so configuration is read after NODE_ENV
 * has been set by the test runner.
 */
export function createApp() {
  const app = express()

  app.disable('x-powered-by')
  app.set('trust proxy', config.trustProxy)

  /* ------------------------------------------------------------------ */
  /* Security headers                                                    */
  /* ------------------------------------------------------------------ */
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'no-referrer' },
      hsts: config.isProd
        ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
        : false,
    }),
  )

  app.use(requestContext())
  app.use(httpLogger())

  /* ------------------------------------------------------------------ */
  /* CORS — explicit allow-list, credentials only for our own origins    */
  /* ------------------------------------------------------------------ */
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, false)
        return callback(null, config.corsOrigins.includes(origin))
      },
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Token',
        'Idempotency-Key',
        'X-Request-Id',
      ],
      exposedHeaders: ['X-Request-Id', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Retry-After'],
      maxAge: 600,
    }),
  )

  /* ------------------------------------------------------------------ */
  /* Health (before parsers so probes are cheap and unauthenticated)      */
  /* ------------------------------------------------------------------ */
  app.get('/api/health', async (_req, res) => {
    const db = await dbHealth()
    res.status(db.ok ? 200 : 503).json({
      ok: db.ok,
      env: config.env,
      service: 'venox-api',
      database: db,
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
    })
  })

  app.get('/api/health/live', (_req, res) => res.json({ ok: true }))
  app.get('/api/health/ready', async (_req, res) => {
    const db = await dbHealth()
    res.status(db.ok ? 200 : 503).json({ ok: db.ok })
  })

  /* ------------------------------------------------------------------ */
  /* User-uploaded images (random, non-guessable filenames)              */
  /* ------------------------------------------------------------------ */
  app.use(
    '/uploads',
    express.static(config.uploads.dir, {
      fallthrough: false,
      index: false,
      dotfiles: 'deny',
      maxAge: '7d',
      setHeaders(res) {
        res.set('X-Content-Type-Options', 'nosniff')
        res.set('Cross-Origin-Resource-Policy', 'same-site')
      },
    }),
  )

  /* ------------------------------------------------------------------ */
  /* Webhooks need the raw body — mount before the JSON parser.          */
  /* ------------------------------------------------------------------ */
  app.use('/webhooks', webhookRoutes)

  /* ------------------------------------------------------------------ */
  /* Parsers and CSRF/content guards                                     */
  /* ------------------------------------------------------------------ */
  app.use(compression())
  app.use(cookieParser())
  app.use(express.json({ limit: '100kb', strict: true }))
  app.use(trustedOriginGuard)
  app.use(jsonContentGuard)

  // Never cache authenticated API responses unless a route opts in.
  app.use('/api', (req, res, next) => {
    if (req.path === '/health' || req.path === '/health/live' || req.path === '/health/ready') {
      return next()
    }
    res.set('Cache-Control', 'no-store')
    next()
  })

  // Coarse per-IP ceiling. Individual sensitive endpoints apply tighter limits.
  app.use(
    '/api',
    rateLimit({
      name: 'api-global',
      limit: Number(process.env.API_RATE_LIMIT || 1200),
      windowMs: 15 * 60_000,
    }),
  )

  /* ------------------------------------------------------------------ */
  /* Routes                                                              */
  /* ------------------------------------------------------------------ */
  app.use('/api/auth', authRoutes)
  app.use('/api/account', accountRoutes)
  app.use('/api/plans', planRoutes)
  app.use('/api/policies', policyRoutes)
  app.use('/api/claims', claimRoutes)
  app.use('/api/payments', paymentRoutes)
  app.use('/api/notifications', notificationRoutes)
  app.use('/api/support/staff', supportStaffRouter)
  app.use('/api/support', supportRoutes)
  app.use('/api/admin', adminRoutes)
  if (!config.isProd) app.use('/api/dev', devRoutes)

  app.use('/api', notFoundHandler)
  app.use(notFoundHandler)
  app.use(errorHandler)

  if (!config.isTest) {
    logger.info({ env: config.env, cors: config.corsOrigins }, 'HTTP application configured')
  }

  return app
}

export default createApp
