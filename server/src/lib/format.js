const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function toDate(value) {
  if (!value) return null
  if (value instanceof Date) return value
  // PostgreSQL `date` columns can come back as YYYY-MM-DD.
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    const [y, m, d] = String(value).split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d))
  }
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function displayDate(value) {
  const date = toDate(value)
  if (!date) return ''
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${day} ${MONTHS[date.getUTCMonth()]}, ${date.getUTCFullYear()}`
}

export function displayShortDate(value) {
  const date = toDate(value)
  if (!date) return ''
  return `${String(date.getUTCDate()).padStart(2, '0')}/${String(
    date.getUTCMonth() + 1,
  ).padStart(2, '0')}/${String(date.getUTCFullYear()).slice(-2)}`
}

export function isoDate(value) {
  const date = toDate(value) || new Date()
  return date.toISOString().slice(0, 10)
}

export function displayMonthYear(value) {
  const date = toDate(value) || new Date()
  const month = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(date)
  return `${month} ${date.getUTCFullYear()}`
}

export function relativeTime(value) {
  const date = toDate(value)
  if (!date) return ''
  const diff = Date.now() - date.getTime()
  if (diff < 45_000) return 'just now'
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  const weeks = Math.floor(days / 7)
  if (weeks < 5) return `${weeks}w ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months}mo ago`
  return `${Math.floor(days / 365)}y ago`
}

export function daysUntil(value) {
  const date = toDate(value)
  if (!date) return 0
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86_400_000))
}

export function addDays(date, days) {
  return new Date(date.getTime() + days * 86_400_000)
}

export function money(cents) {
  return Number(cents || 0) / 100
}
