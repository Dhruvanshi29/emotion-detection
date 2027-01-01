import axios from 'axios'

const LOOPBACK = new Set(['localhost', '127.0.0.1'])

/**
 * `localhost` and `127.0.0.1` are the same machine but different *sites*, so a
 * page on one never gets its session cookie back from an API on the other and
 * every reload signed people out. In local development, use the page's own name.
 */
function resolveApiBase(): string {
  const configured = ((import.meta.env.VITE_API_URL as string | undefined) || '').replace(/\/+$/, '')
  try {
    const url = new URL(configured)
    const here = window.location.hostname
    if (LOOPBACK.has(url.hostname) && LOOPBACK.has(here)) {
      url.hostname = here
      return url.href.replace(/\/+$/, '')
    }
  } catch {
    // Blank or relative: same-origin deployment.
  }
  return configured
}

export const API_BASE = resolveApiBase()

export const api = axios.create({
  baseURL: API_BASE,
  timeout: 300_000,
  withCredentials: true,
})

const CSRF_KEY = 'saaya_csrf_token'
let accessToken: string | null = null

export function getAccessToken(): string | null {
  return accessToken
}
export function setAccessToken(access: string) {
  // Browser sessions keep access in memory and refresh in an HttpOnly cookie.
  accessToken = access
  removeLegacyTokens()
}
export function setCsrfToken(token?: string | null) {
  if (token) localStorage.setItem(CSRF_KEY, token)
}
export function getCsrfToken(): string | null {
  return localStorage.getItem(CSRF_KEY)
}
export function clearTokens() {
  accessToken = null
  removeLegacyTokens()
  localStorage.removeItem(CSRF_KEY)
}
/** Remove any credentials left by an older Saaya build. */
function removeLegacyTokens() {
  localStorage.removeItem('ew_access_token')
  localStorage.removeItem('ew_refresh_token')
}

/** The cookie wins when readable; cross-site deployments only have the copy. */
function csrfToken(): string | null {
  const cookie = document.cookie
    .split('; ')
    .find((row) => row.startsWith('saaya_csrf='))
    ?.split('=')[1]
  return cookie ? decodeURIComponent(cookie) : getCsrfToken()
}

api.interceptors.request.use((config) => {
  const token = getAccessToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  const csrf = csrfToken()
  if (csrf && ['post', 'put', 'patch', 'delete'].includes((config.method || '').toLowerCase())) {
    config.headers['X-CSRF-Token'] = csrf
  }
  return config
})

let sessionExpired: () => void = () => {}
/** Called once the server has refused to renew the session. */
export function onSessionExpired(handler: () => void) {
  sessionExpired = handler
}

async function requestRefresh(): Promise<string | null> {
  try {
    // Read the CSRF token here, not earlier: another tab may just have renewed it.
    const csrf = csrfToken()
    const r = await axios.post(`${API_BASE}/auth/browser/refresh`, {}, {
      timeout: 15_000,
      withCredentials: true,
      headers: csrf ? { 'X-CSRF-Token': csrf } : {},
    })
    setAccessToken(r.data.access_token)
    setCsrfToken(r.data.csrf_token)
    return r.data.access_token as string
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined
    // Only a refusal ends the session. A dropped connection or a restarting
    // server must not sign anyone out.
    if (status === 401 || status === 403) {
      clearTokens()
      sessionExpired()
    }
    return null
  }
}

let refreshPromise: Promise<string | null> | null = null

/**
 * Renew the session once, however many callers ask. Refresh tokens are single
 * use and the server treats a second use as theft, so the lock also makes other
 * tabs wait their turn.
 */
export function refreshSession(): Promise<string | null> {
  refreshPromise ??= (
    navigator.locks
      ? navigator.locks.request('saaya-session-refresh', requestRefresh)
      : requestRefresh()
  ).finally(() => {
    refreshPromise = null
  })
  return refreshPromise
}

// Exact message from the API's auth guard. "Invalid current password" is also a
// 401 but must not trigger a renewal and a second attempt.
const EXPIRED = 'Invalid or expired credentials'

api.interceptors.response.use(
  (resp) => resp,
  async (error) => {
    const original = error.config
    if (
      error.response?.status === 401 &&
      error.response.data?.detail === EXPIRED &&
      original &&
      !original.__isRetry
    ) {
      original.__isRetry = true
      const newAccess = await refreshSession()
      if (newAccess) {
        original.headers.Authorization = `Bearer ${newAccess}`
        return api.request(original)
      }
    }
    return Promise.reject(error)
  },
)

/** `fetch` for streamed responses, with the same renewal the axios client has. */
export async function authorizedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const attempt = (token: string | null) =>
    fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    })
  const response = await attempt(getAccessToken())
  if (response.status !== 401) return response
  const renewed = await refreshSession()
  return renewed ? attempt(renewed) : response
}

/**
 * Readable text for any failure. FastAPI's `detail` is a string for our own
 * errors but a list of objects for validation errors, which React cannot render.
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    if (!error.response) return 'Could not reach Saaya. Check your connection and try again.'
    const detail = (error.response.data as { detail?: unknown } | undefined)?.detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail) && typeof detail[0]?.msg === 'string') return detail[0].msg
    return fallback
  }
  return error instanceof Error && error.message ? error.message : fallback
}
