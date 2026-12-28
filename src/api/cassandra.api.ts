/**
 * Cassandra (Lite-Invest Prop): login / session / Account.
 * В Tauri — через локальный hub (`get_cassandra_*_base`).
 */
import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Ключ accessToken */
export const CASSANDRA_ACCESS_TOKEN_KEY = 'cassandraAccessToken'
/** Ключ refreshToken */
export const CASSANDRA_REFRESH_TOKEN_KEY = 'cassandraRefreshToken'
/** Ключ email */
export const CASSANDRA_EMAIL_KEY = 'cassandraEmail'
/** Ключ пароля */
export const CASSANDRA_PASSWORD_KEY = 'cassandraPassword'
/** Ключ expire */
export const CASSANDRA_EXPIRE_AT_KEY = 'cassandraExpireAt'
/** Ключ account cache */
export const CASSANDRA_ACCOUNT_KEY = 'cassandraAccount'
/** Ключ торгового счёта */
export const CASSANDRA_TRADE_ACCOUNT_KEY = 'cassandraTradeAccountNumber'
/** Событие refresh токена */
export const CASSANDRA_TOKEN_REFRESHED_EVENT = 'cassandra-token-refreshed'
/** x-frontend */
export const CASSANDRA_FRONTEND_HEADER = 'Terminal v.1.0.1'
/** Refresh для локального hub после рестарта Tauri */
export const CASSANDRA_REFRESH_HEADER = 'x-cassandra-refresh-token'
/** Access, если hub сам обновил сессию */
export const CASSANDRA_ACCESS_OUT_HEADER = 'x-cassandra-access-token'

let cachedApiBase: string | null = null
let cachedAuthBase: string | null = null

let reauthPromise: Promise<boolean> | null = null
let ensureSessionPromise: Promise<boolean> | null = null

/** Ответ Login */
export interface CassandraLoginResponse {
  accessToken: string
  refreshToken: string
  expireMinute?: number
}

/** Профиль Account */
export interface CassandraAccountData {
  email: string
  capexAccountNumber: string
  tradeAccountAndBoardPairs: Array<{ tradeAccountNumber: string; board: number }>
  fullName: string
}

/**
 * Ждёт, пока Tauri поднимет локальный hub.
 */
async function waitForCassandraHub(): Promise<void> {
  if (!isTauriShell()) {
    return
  }
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const api = (await invoke<string>('get_cassandra_api_base')).replace(/\/$/, '')
      const auth = (await invoke<string>('get_cassandra_auth_base')).replace(/\/$/, '')
      cachedApiBase = api
      cachedAuthBase = auth
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
  throw new Error('Cassandra hub ещё не запущен')
}

/**
 * Резолвит API base (Tauri hub / DEV proxy / prod).
 */
export async function resolveCassandraApiBase(): Promise<string> {
  if (isTauriShell()) {
    if (!cachedApiBase) {
      await waitForCassandraHub()
    }
    return cachedApiBase ?? 'http://127.0.0.1:0/cassandra-api'
  }
  if (import.meta.env.DEV) {
    return '/cassandra-api'
  }
  return 'https://api-cassandra.lite-invest.com'
}

/**
 * Резолвит auth base.
 */
export async function resolveCassandraAuthBase(): Promise<string> {
  if (isTauriShell()) {
    if (!cachedAuthBase) {
      await waitForCassandraHub()
    }
    return cachedAuthBase ?? 'http://127.0.0.1:0/cassandra-auth-api'
  }
  if (import.meta.env.DEV) {
    return '/cassandra-auth-api'
  }
  return 'https://cassandra.lite-invest.com'
}

/** Синхронный API base после ensure (иначе prod/dev fallback). */
export function getCassandraApiBaseSync(): string {
  if (cachedApiBase) {
    return cachedApiBase
  }
  if (isTauriShell()) {
    return cachedApiBase ?? 'http://127.0.0.1:0/cassandra-api'
  }
  return import.meta.env.DEV ? '/cassandra-api' : 'https://api-cassandra.lite-invest.com'
}

/**
 * Подтягивает bases в кэш (вызывать перед хабами).
 */
export async function ensureCassandraBases(): Promise<void> {
  await Promise.all([resolveCassandraApiBase(), resolveCassandraAuthBase()])
}

export function loadCassandraAccessToken(): string | null {
  if (typeof window === 'undefined') return null
  const t = localStorage.getItem(CASSANDRA_ACCESS_TOKEN_KEY)?.trim() ?? ''
  return t || null
}

export function loadCassandraRefreshToken(): string | null {
  if (typeof window === 'undefined') return null
  const t = localStorage.getItem(CASSANDRA_REFRESH_TOKEN_KEY)?.trim() ?? ''
  return t || null
}

export function loadCassandraEmail(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(CASSANDRA_EMAIL_KEY)?.trim() ?? ''
}

export function loadCassandraPassword(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(CASSANDRA_PASSWORD_KEY) ?? ''
}

export function loadCassandraTradeAccountNumber(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(CASSANDRA_TRADE_ACCOUNT_KEY)?.trim() ?? ''
}

/** Запас до истечения accessToken, после которого делаем Refresh. */
const CASSANDRA_ACCESS_REFRESH_SKEW_MS = 60_000

/**
 * Access ещё живой: не гоняем Refresh на каждый ensure/negotiate.
 */
export function isCassandraAccessFresh(now = Date.now()): boolean {
  if (typeof window === 'undefined') return false
  if (!loadCassandraAccessToken() || !loadCassandraEmail()) {
    return false
  }
  const expireAt = Number(localStorage.getItem(CASSANDRA_EXPIRE_AT_KEY) ?? 0)
  return Number.isFinite(expireAt) && expireAt - CASSANDRA_ACCESS_REFRESH_SKEW_MS > now
}

export function saveCassandraPassword(password: string): void {
  localStorage.setItem(CASSANDRA_PASSWORD_KEY, password)
}

export function saveCassandraSession(
  tokens: { accessToken: string; refreshToken: string; expireMinute?: number; accessTokenExpiresInMinutes?: number },
  email?: string,
): void {
  localStorage.setItem(CASSANDRA_ACCESS_TOKEN_KEY, tokens.accessToken)
  localStorage.setItem(CASSANDRA_REFRESH_TOKEN_KEY, tokens.refreshToken)
  const minutes = Math.max(
    1,
    Number(tokens.expireMinute ?? tokens.accessTokenExpiresInMinutes ?? 30) || 30,
  )
  localStorage.setItem(CASSANDRA_EXPIRE_AT_KEY, String(Date.now() + minutes * 60_000))
  const trimmed = email?.trim() ?? ''
  if (trimmed) {
    localStorage.setItem(CASSANDRA_EMAIL_KEY, trimmed)
  }
}

export function clearCassandraSession(): void {
  localStorage.removeItem(CASSANDRA_ACCESS_TOKEN_KEY)
  localStorage.removeItem(CASSANDRA_REFRESH_TOKEN_KEY)
  localStorage.removeItem(CASSANDRA_EXPIRE_AT_KEY)
  localStorage.removeItem(CASSANDRA_ACCOUNT_KEY)
  localStorage.removeItem(CASSANDRA_TRADE_ACCOUNT_KEY)
  localStorage.removeItem(CASSANDRA_PASSWORD_KEY)
}

export function saveCassandraTradeAccountNumber(value: string): void {
  localStorage.setItem(CASSANDRA_TRADE_ACCOUNT_KEY, value.trim())
}

export function saveCassandraAccount(account: CassandraAccountData): void {
  localStorage.setItem(CASSANDRA_ACCOUNT_KEY, JSON.stringify(account))
  if (account.email?.trim()) {
    localStorage.setItem(CASSANDRA_EMAIL_KEY, account.email.trim())
  }
  const current = loadCassandraTradeAccountNumber()
  const numbers = (account.tradeAccountAndBoardPairs ?? [])
    .map((p) => String(p.tradeAccountNumber ?? '').trim())
    .filter(Boolean)
  const unique = [...new Set(numbers)]
  if (!current || !unique.includes(current)) {
    if (unique[0]) {
      localStorage.setItem(CASSANDRA_TRADE_ACCOUNT_KEY, unique[0])
    }
  }
}

function notifyTokenRefreshed(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(CASSANDRA_TOKEN_REFRESHED_EVENT))
}

/**
 * Подхватывает токены, если hub сам сделал refresh.
 */
export function absorbCassandraTokensFromResponse(response: Response): void {
  const access = response.headers.get(CASSANDRA_ACCESS_OUT_HEADER)?.trim() ?? ''
  const refresh = response.headers.get(CASSANDRA_REFRESH_HEADER)?.trim() ?? ''
  if (!access || !refresh) {
    return
  }
  if (access === loadCassandraAccessToken() && refresh === loadCassandraRefreshToken()) {
    return
  }
  saveCassandraSession({ accessToken: access, refreshToken: refresh })
  notifyTokenRefreshed()
}

/**
 * Заголовки API: Bearer + refresh для пустой сессии hub.
 */
function cassandraAuthHeaders(init?: HeadersInit): Headers {
  const headers = new Headers(init)
  headers.set('Accept', 'application/json, text/plain, */*')
  headers.set('x-frontend', CASSANDRA_FRONTEND_HEADER)
  const token = loadCassandraAccessToken()
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  const refresh = loadCassandraRefreshToken()
  if (refresh) {
    headers.set(CASSANDRA_REFRESH_HEADER, refresh)
  }
  return headers
}

/**
 * Login → токены в localStorage + пароль.
 */
export async function loginCassandra(email: string, password: string): Promise<CassandraLoginResponse> {
  await ensureCassandraBases()
  const authBase = await resolveCassandraAuthBase()
  const trimmedEmail = email.trim()
  if (!trimmedEmail || !password) {
    throw new Error('Cassandra: нужны email и пароль')
  }
  const response = await fetch(`${authBase}/api/Authentication/Login`, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: trimmedEmail, password }),
  })
  const data = (await response.json().catch(() => null)) as CassandraLoginResponse | null
  if (!response.ok || !data?.accessToken) {
    throw new Error(
      (data && typeof data === 'object' && 'message' in data
        ? String((data as { message?: string }).message ?? '')
        : '') || `Cassandra login HTTP ${response.status}`,
    )
  }
  saveCassandraSession(data, trimmedEmail)
  saveCassandraPassword(password)
  notifyTokenRefreshed()
  return data
}

async function requestRefresh(accessToken: string, refreshToken: string) {
  const authBase = await resolveCassandraAuthBase()
  const response = await fetch(`${authBase}/api/Authentication/Refresh`, {
    method: 'POST',
    headers: {
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ accessToken, refreshToken }),
  })
  const raw = (await response.json().catch(() => null)) as Record<string, unknown> | null
  const nextAccess = String(raw?.accessToken ?? raw?.AccessToken ?? '').trim()
  const nextRefresh = String(raw?.refreshToken ?? raw?.RefreshToken ?? refreshToken).trim()
  if (!response.ok || !nextAccess) {
    throw new Error(`Cassandra refresh HTTP ${response.status}`)
  }
  return {
    accessToken: nextAccess,
    refreshToken: nextRefresh || refreshToken,
    accessTokenExpiresInMinutes: Number(raw?.accessTokenExpiresInMinutes ?? 30) || 30,
  }
}

/**
 * Refresh → Login fallback при 401.
 */
export async function reloginCassandraFromStoredCredentials(): Promise<boolean> {
  if (reauthPromise) {
    return reauthPromise
  }
  reauthPromise = (async () => {
    try {
      await ensureCassandraBases()
      const accessToken = loadCassandraAccessToken()
      const refreshToken = loadCassandraRefreshToken()
      if (accessToken && refreshToken) {
        try {
          const refreshed = await requestRefresh(accessToken, refreshToken)
          saveCassandraSession(refreshed)
          notifyTokenRefreshed()
          return true
        } catch {
          // fallback login
        }
      }
      const email = loadCassandraEmail()
      const password = loadCassandraPassword()
      if (!email || !password) {
        return false
      }
      await loginCassandra(email, password)
      return true
    } catch {
      return false
    } finally {
      reauthPromise = null
    }
  })()
  return reauthPromise
}

/**
 * После рестарта Tauri: дождаться hub и восстановить сессию (refresh → login).
 */
export async function ensureCassandraSession(): Promise<boolean> {
  if (ensureSessionPromise) {
    return ensureSessionPromise
  }
  ensureSessionPromise = (async () => {
    const hasTokens = Boolean(loadCassandraAccessToken() && loadCassandraRefreshToken())
    const hasCreds = Boolean(loadCassandraEmail() && loadCassandraPassword())
    if (!hasTokens && !hasCreds) {
      return false
    }
    try {
      await ensureCassandraBases()
      if (isCassandraAccessFresh()) {
        return true
      }
      if (hasTokens) {
        const restored = await reloginCassandraFromStoredCredentials()
        if (restored) {
          return true
        }
      }
      if (hasCreds) {
        await loginCassandra(loadCassandraEmail(), loadCassandraPassword())
        return true
      }
      return hasCassandraSession()
    } catch {
      return false
    }
  })().finally(() => {
    ensureSessionPromise = null
  })
  return ensureSessionPromise
}

/**
 * Authenticated fetch к API с retry после 401/502.
 */
export async function cassandraApiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  await ensureCassandraBases()
  const apiBase = await resolveCassandraApiBase()
  const url = path.startsWith('http') ? path : `${apiBase}${path.startsWith('/') ? path : `/${path}`}`
  const headers = cassandraAuthHeaders(init.headers)
  let response = await fetch(url, { ...init, headers })
  absorbCassandraTokensFromResponse(response)
  if (response.status === 401 || response.status === 502) {
    const ok = await reloginCassandraFromStoredCredentials()
    if (ok) {
      const retryHeaders = cassandraAuthHeaders(init.headers)
      response = await fetch(url, { ...init, headers: retryHeaders })
      absorbCassandraTokensFromResponse(response)
    }
  }
  return response
}

/**
 * GET /api/Account.
 */
export async function fetchCassandraAccount(): Promise<CassandraAccountData> {
  const response = await cassandraApiFetch('/api/Account')
  const body = (await response.json().catch(() => null)) as {
    success?: boolean
    message?: string | null
    data?: CassandraAccountData | null
  } | null
  if (!response.ok || !body?.success || !body.data) {
    throw new Error(body?.message || `Account HTTP ${response.status}`)
  }
  saveCassandraAccount(body.data)
  return body.data
}

/**
 * Есть ли сессия (access + email).
 */
export function hasCassandraSession(): boolean {
  return Boolean(loadCassandraAccessToken() && loadCassandraEmail())
}
