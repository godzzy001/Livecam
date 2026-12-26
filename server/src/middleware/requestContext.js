import crypto from 'node:crypto'
import pinoHttp from 'pino-http'
import { logger } from '../logger.js'

export function requestContext() {
  return (req, res, next) => {
    const incoming = req.get('x-request-id')
    req.id = /^[a-zA-Z0-9._-]{8,100}$/.test(incoming || '') ? incoming : crypto.randomUUID()
    res.set('X-Request-Id', req.id)
    next()
  }
}

export function httpLogger() {
  return pinoHttp({
    logger,
    genReqId: (req) => req.id,
    autoLogging: {
      ignore: (req) => req.url === '/api/health' || req.url === '/health',
    },
    customLogLevel: (_req, res, err) => {
      if (err || res.statusCode >= 500) return 'error'
      if (res.statusCode >= 400) return 'warn'
      return 'info'
    },
    serializers: {
      req: (req) => ({
        id: req.id,
        method: req.method,
        url: req.url,
        remoteAddress: req.remoteAddress,
      }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  })
}
