import bcrypt from 'bcryptjs'
import { config } from '../config.js'

/*
 * A fixed bcrypt hash used to equalise timing when an account does not
 * exist. It is not a credential and never matches any user password.
 */
const DUMMY_HASH = '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy'

export function hashPassword(password) {
  return bcrypt.hash(password, config.bcryptRounds)
}

export async function verifyPassword(password, hash) {
  if (!hash) {
    // Spend comparable time so account enumeration via timing is harder.
    await bcrypt.compare(String(password), DUMMY_HASH)
    return false
  }
  return bcrypt.compare(String(password), hash)
}

export function passwordIssues(password) {
  const value = String(password || '')
  const issues = []
  if (value.length < config.passwordMinLength) {
    issues.push(`Password must be at least ${config.passwordMinLength} characters.`)
  }
  if (value.length > 200) issues.push('Password is too long.')
  if (/^\s|\s$/.test(value)) issues.push('Password must not start or end with whitespace.')
  const common = new Set([
    'password', 'password1', 'password123', '12345678', '123456789', 'qwerty123',
    'letmein1', 'iloveyou', 'admin123', 'welcome1', 'changeme', 'venox123',
  ])
  if (common.has(value.toLowerCase())) issues.push('Choose a less common password.')
  return issues
}
