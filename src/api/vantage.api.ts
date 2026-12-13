/**
 * Vantage Web Trading: login / health / market-data через локальный hub (Tauri).
 * Пресет брокера задаёт host; email/password — Client Portal.
 */
import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Пресет брокера Vantage. */
export type VantageBroker = 'apac'

/** Endpoint REST/WS/portal. */
export interface VantageEndpoint {
  /** Подпись в UI. */
  label: string
  /** REST base. */
  apiBase: string
  /** Public WSS. */
  wsPublic: string
  /** Client Portal. */
  portalBase: string
  /** serverId. */
  serverId: number
}

/** Пресеты → хост. */
export const VANTAGE_BROKER_PRESETS: Record<VantageBroker, VantageEndpoint> = {
  apac: {
    label: 'Vantage APAC',
    // live NV trade host (portal trade_dynamic_domain); не globalvtgtechfx
    apiBase: 'https://appv2.nv.maikaihonua.com:18008',
    wsPublic: 'wss://appv2.nv.maikaihonua.com:18008/ws/v2/public',
    portalBase: 'https://secure.vantagemarketapac.com',
    serverId: 401,
  },
}

export const VANTAGE_BROKER_KEY = 'vantageBroker'
export const VANTAGE_EMAIL_KEY = 'vantageEmail'
export const VANTAGE_PASSWORD_KEY = 'vantagePassword'
export const VANTAGE_LOGGED_IN_KEY = 'vantageLoggedIn'
/** Persist trade-сессии (без повторного browser-login). */
export const VANTAGE_SESSION_KEY = 'vantageSession'
export const VANTAGE_SETTINGS_CHANGED_EVENT = 'vantage-settings-changed'

/** Сохранённая торговая сессия (localStorage). */
export interface VantageStoredSession {
  accountId: string
  crmUserId: string
  userToken: string
  tradeToken: string
}

const VANTAGE_PREFIX = /^VANTAGE:/i

let cachedApiBase: string | null = null

/** Уведомить подписчиков о смене сессии. */
export function notifyVantageSettingsChanged(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(VANTAGE_SETTINGS_CHANGED_EVENT))
}

/** Нога `VANTAGE:XAUUSD`. */
export function isVantageChartTicker(code: string): boolean {
  return VANTAGE_PREFIX.test(code.trim())
}

/** Bare-символ без префикса. */
export function vantageBareSymbol(code: string): string {
  const raw = code.trim()
  if (VANTAGE_PREFIX.test(raw)) {
    return raw.replace(VANTAGE_PREFIX, '')
  }
  return raw
}

/** Канон `VANTAGE:…`. */
export function normalizeVantageTicker(code: string): string {
  const bare = vantageBareSymbol(code)
  return `VANTAGE:${bare}`
}

export interface VantageAuthStatus {
  ready: boolean
  loggedIn: boolean
  broker?: string
  email?: string
  symbols?: number
  accountId?: string
  crmUserId?: string
  userToken?: string
  tradeToken?: string
  error?: string
}

export function isVantageAvailable(): boolean {
  return isTauriShell()
}

export function vantageEndpointForBroker(broker: VantageBroker): VantageEndpoint {
  return VANTAGE_BROKER_PRESETS[broker]
}

export async function resolveVantageApiBase(): Promise<string> {
  if (!isTauriShell()) {
    throw new Error('Vantage доступен только в Tauri')
  }
  if (!cachedApiBase) {
    cachedApiBase = (await invoke<string>('get_vantage_api_base')).replace(/\/$/, '')
  }
  return cachedApiBase
}

export function loadVantageBroker(): VantageBroker {
  return 'apac'
}

export function saveVantageBroker(broker: VantageBroker): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(VANTAGE_BROKER_KEY, broker)
}

export function loadVantageEmail(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(VANTAGE_EMAIL_KEY) ?? ''
}

export function saveVantageEmail(email: string): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(VANTAGE_EMAIL_KEY, email)
}

export function loadVantagePassword(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(VANTAGE_PASSWORD_KEY) ?? ''
}

export function saveVantagePassword(password: string): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(VANTAGE_PASSWORD_KEY, password)
}

export function hasVantageCredentials(): boolean {
  return Boolean(loadVantageEmail().trim() && loadVantagePassword())
}

export function loadVantageStoredSession(): VantageStoredSession | null {
  if (typeof window === 'undefined') return null
  const raw = localStorage.getItem(VANTAGE_SESSION_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<VantageStoredSession>
    const accountId = String(parsed.accountId ?? '').trim()
    const crmUserId = String(parsed.crmUserId ?? '').trim()
    const userToken = String(parsed.userToken ?? '').trim()
    const tradeToken = String(parsed.tradeToken ?? '').trim()
    if (!accountId || !crmUserId || !userToken || !tradeToken) {
      return null
    }
    return { accountId, crmUserId, userToken, tradeToken }
  } catch {
    return null
  }
}

export function saveVantageStoredSession(session: VantageStoredSession): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(VANTAGE_SESSION_KEY, JSON.stringify(session))
}

export function clearVantageStoredSession(): void {
  if (typeof window === 'undefined') return
  localStorage.removeItem(VANTAGE_SESSION_KEY)
}

function persistSessionFromAuth(data: VantageAuthStatus): void {
  const accountId = data.accountId?.trim() ?? ''
  const crmUserId = data.crmUserId?.trim() ?? ''
  const userToken = data.userToken?.trim() ?? ''
  const tradeToken = data.tradeToken?.trim() ?? ''
  if (accountId && crmUserId && userToken && tradeToken) {
    saveVantageStoredSession({ accountId, crmUserId, userToken, tradeToken })
  }
}

export function hasVantageSession(): boolean {
  if (typeof window === 'undefined') return false
  if (localStorage.getItem(VANTAGE_LOGGED_IN_KEY) === 'true') {
    return true
  }
  return loadVantageStoredSession() != null
}

function setLoggedInFlag(on: boolean): void {
  if (typeof window === 'undefined') return
  if (on) {
    localStorage.setItem(VANTAGE_LOGGED_IN_KEY, 'true')
  } else {
    localStorage.removeItem(VANTAGE_LOGGED_IN_KEY)
  }
}

export async function fetchVantageHealth(): Promise<VantageAuthStatus> {
  const base = await resolveVantageApiBase()
  const resp = await fetch(`${base}/health`)
  const data = (await resp.json()) as VantageAuthStatus
  return data
}

/** xtoken + crmUserId после webview-логина portal. */
interface PortalBrowserTokens {
  userToken: string
  crmUserId: string
}

/** Восстановить hub из сохранённой trade-сессии (без browser). */
async function restoreVantageSessionFromStore(
  broker: VantageBroker,
  email?: string,
): Promise<VantageAuthStatus | null> {
  const stored = loadVantageStoredSession()
  if (!stored) {
    return null
  }
  const endpoint = vantageEndpointForBroker(broker)
  const base = await resolveVantageApiBase()
  const resp = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      broker,
      apiBase: endpoint.apiBase,
      wsPublic: endpoint.wsPublic,
      portalBase: endpoint.portalBase,
      serverId: endpoint.serverId,
      email: email?.trim() || undefined,
      accountId: stored.accountId,
      crmUserId: stored.crmUserId,
      userToken: stored.userToken,
      tradeToken: stored.tradeToken,
    }),
  })
  const data = (await resp.json()) as VantageAuthStatus & { message?: string }
  if (!resp.ok || !data.loggedIn) {
    clearVantageStoredSession()
    return null
  }
  persistSessionFromAuth(data)
  setLoggedInFlag(true)
  return data
}

export async function loginVantage(
  broker: VantageBroker,
  email: string,
  password: string,
): Promise<VantageAuthStatus> {
  saveVantageBroker(broker)
  saveVantageEmail(email)
  saveVantagePassword(password)
  const endpoint = vantageEndpointForBroker(broker)
  const base = await resolveVantageApiBase()

  // Portal REST из non-browser → WAF/NECaptcha. Логин по паролю — через WebView2.
  const portal = await invoke<PortalBrowserTokens>('vantage_portal_browser_login', {
    portalBase: endpoint.portalBase,
    email: email.trim(),
    password,
  })

  const resp = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      broker,
      apiBase: endpoint.apiBase,
      wsPublic: endpoint.wsPublic,
      portalBase: endpoint.portalBase,
      serverId: endpoint.serverId,
      email: email.trim(),
      userToken: portal.userToken,
      crmUserId: portal.crmUserId,
    }),
  })
  const data = (await resp.json()) as VantageAuthStatus & { message?: string }
  if (!resp.ok) {
    setLoggedInFlag(false)
    throw new Error(data.message ?? data.error ?? `HTTP ${resp.status}`)
  }
  persistSessionFromAuth(data)
  setLoggedInFlag(Boolean(data.loggedIn))
  notifyVantageSettingsChanged()
  return data
}

export async function logoutVantage(): Promise<VantageAuthStatus> {
  const base = await resolveVantageApiBase()
  const resp = await fetch(`${base}/logout`, { method: 'POST' })
  const data = (await resp.json()) as VantageAuthStatus
  setLoggedInFlag(false)
  clearVantageStoredSession()
  if (typeof window !== 'undefined') {
    localStorage.removeItem(VANTAGE_PASSWORD_KEY)
  }
  notifyVantageSettingsChanged()
  return data
}

let ensureVantageSessionInflight: Promise<boolean> | null = null

/**
 * Поднять Vantage hub: health → restore из localStorage → portal login.
 * Не зависит от фильтров арбитражей; вызывается на старте приложения и со страницы балансов.
 */
export async function ensureVantageSession(): Promise<boolean> {
  if (!isTauriShell()) {
    return false
  }
  if (ensureVantageSessionInflight) {
    return ensureVantageSessionInflight
  }
  ensureVantageSessionInflight = (async () => {
    const hasCreds = hasVantageCredentials()
    const hasStored = loadVantageStoredSession() != null
    if (!hasCreds && !hasStored) {
      setLoggedInFlag(false)
      return false
    }
    try {
      // hub поднимается асинхронно
      for (let attempt = 0; attempt < 40; attempt++) {
        try {
          await resolveVantageApiBase()
          break
        } catch {
          await new Promise((r) => setTimeout(r, 250))
          if (attempt === 39) {
            setLoggedInFlag(false)
            return false
          }
        }
      }

      const health = await fetchVantageHealth()
      if (health.loggedIn) {
        persistSessionFromAuth(health)
        setLoggedInFlag(true)
        return true
      }

      // После рестарта Tauri — поднять hub из localStorage (без browser).
      const restored = await restoreVantageSessionFromStore(
        loadVantageBroker(),
        loadVantageEmail(),
      )
      if (restored?.loggedIn) {
        notifyVantageSettingsChanged()
        return true
      }

      // Нет валидной сессии — только если есть пароль, открываем portal.
      if (hasCreds) {
        await loginVantage(loadVantageBroker(), loadVantageEmail(), loadVantagePassword())
        return true
      }
      setLoggedInFlag(false)
      return false
    } catch {
      setLoggedInFlag(false)
      return false
    }
  })().finally(() => {
    ensureVantageSessionInflight = null
  })
  return ensureVantageSessionInflight
}

/** Снимок счёта Vantage (balance / equity). */
export interface VantageAccount {
  accountId?: string
  broker?: string
  balance: number | null
  equity: number | null
  marginUsed: number | null
  marginFree: number | null
  pnl: number | null
}

/** GET /vantage/account — баланс после login. */
export async function fetchVantageAccount(): Promise<VantageAccount | null> {
  if (!isTauriShell()) {
    return null
  }
  // Всегда ensure: флаг localStorage ≠ hub loggedIn после рестарта Tauri.
  const ready = await ensureVantageSession()
  if (!ready) {
    return null
  }
  const base = await resolveVantageApiBase()
  const resp = await fetch(`${base}/account`)
  if (!resp.ok) {
    if (resp.status === 401) {
      return null
    }
    const body = (await resp.json().catch(() => ({}))) as { message?: string }
    throw new Error(body.message ?? `vantage account HTTP ${resp.status}`)
  }
  const row = (await resp.json()) as {
    accountId?: string
    broker?: string
    balance?: number | null
    equity?: number | null
    marginUsed?: number | null
    marginFree?: number | null
    pnl?: number | null
  }
  const num = (v: number | null | undefined): number | null =>
    v != null && Number.isFinite(v) ? v : null
  return {
    accountId: row.accountId,
    broker: row.broker,
    balance: num(row.balance),
    equity: num(row.equity),
    marginUsed: num(row.marginUsed),
    marginFree: num(row.marginFree),
    pnl: num(row.pnl),
  }
}

export interface VantageQuote {
  symbol: string
  bid: number | null
  ask: number | null
  last: number | null
  tsMs: number
}

export async function fetchVantageQuotes(symbols: string[]): Promise<VantageQuote[]> {
  if (symbols.length === 0) return []
  const ready = await ensureVantageSession()
  if (!ready) {
    return []
  }
  const base = await resolveVantageApiBase()
  const bare = symbols.map(vantageBareSymbol).join(',')
  const resp = await fetch(`${base}/quotes?symbols=${encodeURIComponent(bare)}`)
  if (!resp.ok) {
    throw new Error(`vantage quotes HTTP ${resp.status}`)
  }
  return (await resp.json()) as VantageQuote[]
}

/** Снимок котировок: ключ `VANTAGE:…`. */
export async function fetchVantageQuotesMap(
  symbols: string[],
): Promise<Map<string, VantageQuote>> {
  const rows = await fetchVantageQuotes(symbols)
  const out = new Map<string, VantageQuote>()
  for (const row of rows) {
    const key = normalizeVantageTicker(row.symbol)
    out.set(key, { ...row, symbol: key })
  }
  return out
}

export interface VantageBar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export async function fetchVantageCandles(
  symbol: string,
  from: number,
  to: number,
  tf: string,
): Promise<VantageBar[]> {
  const base = await resolveVantageApiBase()
  const bare = vantageBareSymbol(symbol)
  const qs = new URLSearchParams({
    symbol: bare,
    from: String(from),
    to: String(to),
    tf,
  })
  const resp = await fetch(`${base}/candles?${qs}`)
  if (!resp.ok) {
    throw new Error(`vantage candles HTTP ${resp.status}`)
  }
  return (await resp.json()) as VantageBar[]
}

export interface VantageSymbolSwap {
  symbol: string
  swapLongUsdPerLot?: number | null
  swapShortUsdPerLot?: number | null
  swapLongRaw?: string | null
  swapShortRaw?: string | null
  swapMode?: string | null
}

export async function fetchVantageSymbolSwap(symbol: string): Promise<VantageSymbolSwap | null> {
  const base = await resolveVantageApiBase()
  const bare = vantageBareSymbol(symbol)
  const resp = await fetch(`${base}/symbol?symbol=${encodeURIComponent(bare)}`)
  if (!resp.ok) {
    return null
  }
  return (await resp.json()) as VantageSymbolSwap
}

/**
 * Live quotes WS. Возвращает unsubscribe.
 */
export function subscribeVantageQuotes(
  symbols: string[],
  onQuote: (q: VantageQuote) => void,
): () => void {
  let closed = false
  let ws: WebSocket | null = null
  void (async () => {
    try {
      const base = await resolveVantageApiBase()
      if (closed) return
      const url = base.replace(/^http/, 'ws') + '/ws'
      ws = new WebSocket(url)
      ws.onopen = () => {
        ws?.send(
          JSON.stringify({
            op: 'subscribe_quotes',
            symbols: symbols.map(vantageBareSymbol),
          }),
        )
      }
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string
            symbol?: string
            bid?: number | null
            ask?: number | null
            last?: number | null
            tsMs?: number
          }
          if (msg.type === 'quote' && msg.symbol) {
            onQuote({
              symbol: msg.symbol,
              bid: msg.bid ?? null,
              ask: msg.ask ?? null,
              last: msg.last ?? null,
              tsMs: msg.tsMs ?? Date.now(),
            })
          }
        } catch {
          /* ignore */
        }
      }
    } catch (error) {
      console.warn('Vantage WS:', error)
    }
  })()
  return () => {
    closed = true
    try {
      ws?.close()
    } catch {
      /* ignore */
    }
  }
}
