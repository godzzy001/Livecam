/**
 * Small fetch client for the Venox API.
 *
 * - Bearer access token kept in memory (sessionStorage backup for reloads).
 * - Refresh token lives in an httpOnly cookie handled by the server.
 * - CSRF token is read from the readable `venox_csrf` cookie and sent on
 *   every state-changing auth request (double-submit pattern).
 * - One transparent refresh-and-retry when an access token expires.
 */

const BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '')
const ACCESS_KEY = 'venox.access.v1'

export class ApiRequestError extends Error {
  constructor(message, { status = 0, code = 'request_failed', fields, requestId } = {}) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.fields = fields || {}
    this.requestId = requestId
  }
}

let accessToken = null
let refreshing = null
let onSessionLost = null

export function setAccessToken(token) {
  accessToken = token || null
  try {
    if (accessToken) sessionStorage.setItem(ACCESS_KEY, accessToken)
    else sessionStorage.removeItem(ACCESS_KEY)
  } catch {
    /* private mode / storage blocked */
  }
}

export function getAccessToken() {
  if (accessToken) return accessToken
  try {
    accessToken = sessionStorage.getItem(ACCESS_KEY) || null
  } catch {
    accessToken = null
  }
  return accessToken
}

export function setSessionLostHandler(handler) {
  onSessionLost = handler
}

export function readCookie(name) {
  const match = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
  if (!match) return null
  return decodeURIComponent(match.slice(name.length + 1))
}

function csrfToken() {
  return readCookie('venox_csrf')
}

async function parseResponse(res) {
  if (res.status === 204) return null
  const text = await res.text()
  let payload = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = { error: { message: text.slice(0, 200) } }
    }
  }
  if (!res.ok) {
    const err = payload?.error || {}
    throw new ApiRequestError(err.message || `Request failed (${res.status}).`, {
      status: res.status,
      code: err.code || 'request_failed',
      fields: err.fields || {},
      requestId: err.requestId,
    })
  }
  return payload
}

async function rawRequest(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
  const finalHeaders = { Accept: 'application/json', ...headers }
  const init = {
    method,
    credentials: 'include',
    headers: finalHeaders,
  }

  if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }

  if (method !== 'GET' && method !== 'HEAD') {
    const csrf = csrfToken()
    if (csrf) finalHeaders['X-CSRF-Token'] = csrf
  }

  if (auth) {
    const token = getAccessToken()
    if (token) finalHeaders.Authorization = `Bearer ${token}`
  }

  let res
  try {
    res = await fetch(`${BASE}${path}`, init)
  } catch {
    throw new ApiRequestError('Cannot reach the Venox service. Check your connection.', {
      code: 'network_error',
    })
  }
  return parseResponse(res)
}

/**
 * Refresh the session using the httpOnly cookie + double-submit CSRF token.
 * Concurrent callers share a single in-flight request.
 */
export function refreshSession() {
  if (refreshing) return refreshing
  refreshing = (async () => {
    try {
      return await rawRequest('/auth/refresh', { method: 'POST', auth: false })
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        setAccessToken(null)
        return null
      }
      throw err
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

/**
 * Authenticated request with one transparent refresh-and-retry.
 */
export async function request(path, options = {}) {
  try {
    return await rawRequest(path, options)
  } catch (err) {
    const retryable =
      err instanceof ApiRequestError &&
      err.status === 401 &&
      options.auth !== false &&
      !options.noRefresh &&
      !path.startsWith('/auth/')

    if (!retryable) throw err

    const session = await refreshSession().catch(() => null)
    if (!session?.accessToken) {
      onSessionLost?.()
      throw err
    }
    setAccessToken(session.accessToken)
    return rawRequest(path, { ...options, noRefresh: true })
  }
}

export const api = {
  get: (path, options) => request(path, { ...options, method: 'GET' }),
  post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
  patch: (path, body, options) => request(path, { ...options, method: 'PATCH', body }),
  del: (path, options) => request(path, { ...options, method: 'DELETE' }),
  raw: rawRequest,
  async upload(path, file) {
    const send = async () => {
      const headers = { Accept: 'application/json', 'Content-Type': file.type }
      const csrf = csrfToken()
      if (csrf) headers['X-CSRF-Token'] = csrf
      const token = getAccessToken()
      if (token) headers.Authorization = `Bearer ${token}`
      const res = await fetch(`${BASE}${path}`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: file,
      })
      return parseResponse(res)
    }
    try {
      return await send()
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        const session = await refreshSession().catch(() => null)
        if (session?.accessToken) {
          setAccessToken(session.accessToken)
          return send()
        }
      }
      throw err
    }
  },
}

export function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`
}
