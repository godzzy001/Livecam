import { z } from 'zod'
import { ApiError } from '../errors.js'

/** Reject strings containing control characters that could be used for log/CRLF injection. */
export const safeText = (max = 5000, min = 0) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value), {
      message: 'Contains invalid control characters.',
    })

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .email('Enter a valid email address.')

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(200, 'Password is too long.')

export const uuidSchema = z.string().uuid('Invalid identifier.')
export const idSchema = z.string().trim().min(1).max(64)

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
})

/**
 * Validate and replace request data with the parsed (trimmed) values.
 * Anything not declared in the schema is stripped.
 */
export function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    try {
      if (body) req.body = body.parse(req.body ?? {})
      if (query) req.validatedQuery = query.parse(req.query ?? {})
      if (params) req.params = params.parse(req.params ?? {})
      next()
    } catch (err) {
      if (err instanceof z.ZodError) {
        throw new ApiError(422, 'validation_failed', 'Some fields are invalid.', {
          ...Object.fromEntries(err.issues.map((i) => [i.path.join('.') || '_', i.message])),
        })
      }
      throw err
    }
  }
}

export { z }
