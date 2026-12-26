import { ZodError } from 'zod'
import { logger } from './logger.js'

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.expose = status < 500
  }
}

export const badRequest = (message, details) => new ApiError(400, 'bad_request', message, details)
export const unauthorized = (message = 'Authentication required.') =>
  new ApiError(401, 'unauthorized', message)
export const forbidden = (message = 'You do not have permission to do that.') =>
  new ApiError(403, 'forbidden', message)
export const notFound = (message = 'Not found.') => new ApiError(404, 'not_found', message)
export const conflict = (message, details) => new ApiError(409, 'conflict', message, details)
export const tooMany = (message = 'Too many requests. Please slow down.') =>
  new ApiError(429, 'rate_limited', message)

export function notFoundHandler(req, res, next) {
  next(new ApiError(404, 'not_found', 'The requested resource does not exist.'))
}

export function errorHandler(err, req, res, _next) {
  const requestId = req.id

  if (err instanceof ZodError) {
    return res.status(422).json({
      error: {
        code: 'validation_failed',
        message: 'Some fields are invalid.',
        fields: Object.fromEntries(
          err.issues.map((issue) => [issue.path.join('.') || '_', issue.message]),
        ),
        requestId,
      },
    })
  }

  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      error: { code: 'payload_too_large', message: 'Request body is too large.', requestId },
    })
  }

  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({
      error: { code: 'invalid_json', message: 'Request body is not valid JSON.', requestId },
    })
  }

  if (err instanceof ApiError) {
    return res.status(err.status).json({
      error: {
        code: err.code,
        message: err.expose ? err.message : 'Request failed.',
        ...(err.details ? { fields: err.details } : {}),
        requestId,
      },
    })
  }

  logger.error({ err, requestId, path: req.originalUrl, method: req.method }, 'Unhandled error')
  return res.status(500).json({
    error: {
      code: 'internal_error',
      message: 'Something went wrong. Please try again later.',
      requestId,
    },
  })
}
