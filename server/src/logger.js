import pino from 'pino'
import { config } from './config.js'

export const logger = pino({
  level: config.logLevel,
  base: { service: 'venox-api', env: config.env },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-csrf-token"]',
      'res.headers["set-cookie"]',
      'password',
      'currentPassword',
      'newPassword',
      'confirmPassword',
      'code',
      'token',
      'challengeToken',
      'refreshToken',
      'accessToken',
      'card',
      'card.number',
      'card.cvv',
      '*.password',
      '*.passwordHash',
      '*.mfaSecret',
      '*.secret',
    ],
    censor: '[redacted]',
  },
})
