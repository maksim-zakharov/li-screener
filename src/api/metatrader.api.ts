/**
 * MetaTrader 5 Web Terminal: login / health / market-data через локальный hub (Tauri).
 * Пресеты брокеров (хост/origin) живут на фронте; библиотека их не знает.
 */
import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Пресет брокера */
export type MetatraderBroker = 'alfaforex' | 'bcsforex' | 'gerchik'

/** Endpoint терминала */
export interface MetatraderEndpoint {
  /** WSS URL */
  wsUrl: string
  /** Origin */
  origin: string
  /** Подпись в UI */
  label: string
  /** Имя trade-server в MT5 Web (опционально). */
  tradeServer?: string
}

/** Пресеты брокеров → хост терминала. */
export const METATRADER_BROKER_PRESETS: Record<MetatraderBroker, MetatraderEndpoint> = {
  alfaforex: {
    label: 'AlfaForex',
    wsUrl: 'wss://trade.alfaforex.ru/terminal',
    origin: 'https://trade.alfaforex.ru',
  },
  bcsforex: {
    label: 'BCS Forex',
    wsUrl: 'wss://mt5.bcs-forex.ru/terminal',
    origin: 'https://mt5.bcs-forex.ru',
  },
  /** MetaTrader 5 Web: https://terminal.gerchik.co/ (`__terminal_params`). */
  gerchik: {
    label: 'Gerchik',
    wsUrl: 'wss://terminal.gerchik.co/terminal',
    origin: 'https://terminal.gerchik.co',
    tradeServer: 'GerchikCo-MT5',
  },
}

/** @deprecated один брокер — миграция в MT5_ACCOUNTS_KEY */
export const MT5_BROKER_KEY = 'metatraderBroker'
/** @deprecated */
export const MT5_LOGIN_KEY = 'metatraderLogin'
/** @deprecated */
export const MT5_PASSWORD_KEY = 'metatraderPassword'
/** @deprecated общий флаг; смотри sessions / accounts */
export const MT5_LOGGED_IN_KEY = 'metatraderLoggedIn'
/** Список сохранённых MT5-аккаунтов (несколько брокеров). */
export const MT5_ACCOUNTS_KEY = 'metatraderAccounts'
/** Событие смены MT5-настроек (логин/логаут) — для списка арбитражей. */
export const MT5_SETTINGS_CHANGED_EVENT = 'metatrader-settings-changed'

const ALFAFX_PREFIX = /^ALFAFX:/i
const BCSFX_PREFIX = /^BCSFX:/i
const GERCHIK_PREFIX = /^GERCHIK:/i

/** Сохранённый MT5-аккаунт. */
export interface MetatraderStoredAccount {
  /** Пресет брокера */
  broker: MetatraderBroker
  /** Номер счёта */
  login: string
  /** Пароль (инвесторский ок) */
  password: string
}

let cachedApiBase: string | null = null

/** Уведомить подписчиков (арбитражи) о смене MT5-сессии. */
export function notifyMetatraderSettingsChanged(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(MT5_SETTINGS_CHANGED_EVENT))
}

/** Нормализация id брокера. */
export function normalizeMetatraderBroker(raw: string): MetatraderBroker {
  const key = raw.trim().toLowerCase()
  if (key === 'bcsforex' || key === 'bcs' || key === 'bcsfx') {
    return 'bcsforex'
  }
  if (key === 'gerchik' || key === 'gerchikco' || key === 'gch') {
    return 'gerchik'
  }
  return 'alfaforex'
}

/** Брокер по UI-тикеру (`ALFAFX:XAUUSD` → alfaforex). */
export function metatraderBrokerFromTicker(code: string): MetatraderBroker | null {
  const raw = code.trim()
  if (isBcsfxChartTicker(raw)) return 'bcsforex'
  if (isGerchikChartTicker(raw)) return 'gerchik'
  if (isAlfafxChartTicker(raw)) return 'alfaforex'
  return null
}

/** Нога `ALFAFX:XAUUSD`. */
export function isAlfafxChartTicker(code: string): boolean {
  return ALFAFX_PREFIX.test(code.trim())
}

/** Нога `BCSFX:XAUUSD`. */
export function isBcsfxChartTicker(code: string): boolean {
  return BCSFX_PREFIX.test(code.trim())
}

/** Нога `GERCHIK:XAUUSD`. */
export function isGerchikChartTicker(code: string): boolean {
  return GERCHIK_PREFIX.test(code.trim())
}

/** Любая MT5-нога (Alfa / BCS / Gerchik). */
export function isMetatraderChartTicker(code: string): boolean {
  return isAlfafxChartTicker(code) || isBcsfxChartTicker(code) || isGerchikChartTicker(code)
}

/** UI-префикс по пресету брокера. */
export function metatraderTickerPrefix(broker: MetatraderBroker): 'ALFAFX' | 'BCSFX' | 'GERCHIK' {
  if (broker === 'bcsforex') {
    return 'BCSFX'
  }
  if (broker === 'gerchik') {
    return 'GERCHIK'
  }
  return 'ALFAFX'
}

/** Bare-символ без префикса брокера. */
export function metatraderBareSymbol(code: string): string {
  const raw = code.trim()
  if (ALFAFX_PREFIX.test(raw)) {
    return raw.replace(ALFAFX_PREFIX, '')
  }
  if (BCSFX_PREFIX.test(raw)) {
    return raw.replace(BCSFX_PREFIX, '')
  }
  if (GERCHIK_PREFIX.test(raw)) {
    return raw.replace(GERCHIK_PREFIX, '')
  }
  return raw
}

/** Сессия одного брокера в hub. */
export interface MetatraderSessionStatus {
  broker: string
  login: number
  symbols?: number
}

/** Статус hub (несколько сессий). */
export interface MetatraderAuthStatus {
  ready: boolean
  loggedIn: boolean
  sessions: MetatraderSessionStatus[]
  /** @deprecated первый брокер — для старого UI */
  broker?: string
  /** @deprecated */
  login?: number
  /** @deprecated */
  symbols?: number
  error?: string
}

/** Доступен ли MetaTrader (только Tauri). */
export function isMetatraderAvailable(): boolean {
  return isTauriShell()
}

/** Endpoint по пресету. */
export function metatraderEndpointForBroker(broker: MetatraderBroker): MetatraderEndpoint {
  return METATRADER_BROKER_PRESETS[broker]
}

/** Base URL hub. */
export async function resolveMetatraderApiBase(): Promise<string> {
  if (!isTauriShell()) {
    throw new Error('MetaTrader доступен только в Tauri')
  }
  if (!cachedApiBase) {
    cachedApiBase = (await invoke<string>('get_metatrader_api_base')).replace(/\/$/, '')
  }
  return cachedApiBase
}

function migrateLegacyAccountIfNeeded(): void {
  if (typeof window === 'undefined') return
  if (localStorage.getItem(MT5_ACCOUNTS_KEY)) return
  const login = localStorage.getItem(MT5_LOGIN_KEY)?.trim() ?? ''
  const password = localStorage.getItem(MT5_PASSWORD_KEY) ?? ''
  if (!login || !password) return
  const broker = normalizeMetatraderBroker(localStorage.getItem(MT5_BROKER_KEY) ?? 'alfaforex')
  saveMetatraderAccounts([{ broker, login, password }])
}

/** Список сохранённых аккаунтов. */
export function loadMetatraderAccounts(): MetatraderStoredAccount[] {
  if (typeof window === 'undefined') return []
  migrateLegacyAccountIfNeeded()
  const raw = localStorage.getItem(MT5_ACCOUNTS_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: MetatraderStoredAccount[] = []
    const seen = new Set<MetatraderBroker>()
    for (const row of parsed) {
      if (!row || typeof row !== 'object') continue
      const r = row as Record<string, unknown>
      const broker = normalizeMetatraderBroker(String(r.broker ?? ''))
      const login = String(r.login ?? '').trim()
      const password = String(r.password ?? '')
      if (!login || !password || seen.has(broker)) continue
      seen.add(broker)
      out.push({ broker, login, password })
    }
    return out
  } catch {
    return []
  }
}

export function saveMetatraderAccounts(accounts: MetatraderStoredAccount[]): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(MT5_ACCOUNTS_KEY, JSON.stringify(accounts))
  // зеркало «последнего» для старых ключей
  const last = accounts[accounts.length - 1]
  if (last) {
    localStorage.setItem(MT5_BROKER_KEY, last.broker)
    localStorage.setItem(MT5_LOGIN_KEY, last.login)
    localStorage.setItem(MT5_PASSWORD_KEY, last.password)
  } else {
    localStorage.removeItem(MT5_BROKER_KEY)
    localStorage.removeItem(MT5_LOGIN_KEY)
    localStorage.removeItem(MT5_PASSWORD_KEY)
  }
}

/** Upsert аккаунта по брокеру. */
export function upsertMetatraderAccount(account: MetatraderStoredAccount): void {
  const next = loadMetatraderAccounts().filter((a) => a.broker !== account.broker)
  next.push(account)
  saveMetatraderAccounts(next)
}

/** Удалить аккаунт брокера из localStorage. */
export function removeMetatraderAccount(broker: MetatraderBroker): void {
  saveMetatraderAccounts(loadMetatraderAccounts().filter((a) => a.broker !== broker))
}

/** @deprecated первый / последний сохранённый брокер */
export function loadMetatraderBroker(): MetatraderBroker {
  const accounts = loadMetatraderAccounts()
  if (accounts.length > 0) {
    return accounts[accounts.length - 1]!.broker
  }
  if (typeof window === 'undefined') return 'alfaforex'
  return normalizeMetatraderBroker(localStorage.getItem(MT5_BROKER_KEY) ?? 'alfaforex')
}

/** @deprecated */
export function saveMetatraderBroker(broker: MetatraderBroker): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(MT5_BROKER_KEY, broker)
}

/** @deprecated */
export function loadMetatraderLogin(): string {
  const accounts = loadMetatraderAccounts()
  const broker = loadMetatraderBroker()
  const hit = accounts.find((a) => a.broker === broker)
  if (hit) return hit.login
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(MT5_LOGIN_KEY)?.trim() ?? ''
}

/** @deprecated */
export function saveMetatraderLogin(login: string): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(MT5_LOGIN_KEY, login.trim())
}

/** @deprecated */
export function loadMetatraderPassword(): string {
  const accounts = loadMetatraderAccounts()
  const broker = loadMetatraderBroker()
  const hit = accounts.find((a) => a.broker === broker)
  if (hit) return hit.password
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(MT5_PASSWORD_KEY) ?? ''
}

/** @deprecated */
export function saveMetatraderPassword(password: string): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(MT5_PASSWORD_KEY, password)
}

function syncLoggedInFlag(sessions: MetatraderSessionStatus[]): void {
  if (typeof window === 'undefined') return
  if (sessions.length > 0) {
    localStorage.setItem(MT5_LOGGED_IN_KEY, 'true')
  } else {
    localStorage.removeItem(MT5_LOGGED_IN_KEY)
  }
}

function normalizeAuthStatus(raw: MetatraderAuthStatus & { message?: string }): MetatraderAuthStatus {
  const sessions = Array.isArray(raw.sessions)
    ? raw.sessions.map((s) => ({
        broker: normalizeMetatraderBroker(String(s.broker ?? '')),
        login: Number(s.login) || 0,
        symbols: s.symbols,
      }))
    : raw.broker
      ? [
          {
            broker: normalizeMetatraderBroker(String(raw.broker)),
            login: Number(raw.login) || 0,
            symbols: raw.symbols,
          },
        ]
      : []
  const first = sessions[0]
  return {
    ready: Boolean(raw.ready),
    loggedIn: Boolean(raw.loggedIn) || sessions.length > 0,
    sessions,
    broker: first?.broker,
    login: first?.login,
    symbols: first?.symbols,
    error: raw.error,
  }
}

/** Есть хотя бы одна MT5-сессия (флаг или сохранённые аккаунты). */
export function hasMetatraderSession(): boolean {
  if (typeof window === 'undefined') return false
  if (localStorage.getItem(MT5_LOGGED_IN_KEY) === 'true') return true
  return loadMetatraderAccounts().length > 0
}

/** Сессия конкретного брокера активна в UI (флаг + аккаунт в store). */
export function hasMetatraderBrokerSession(broker: MetatraderBroker): boolean {
  return (
    hasMetatraderSession() &&
    loadMetatraderAccounts().some((a) => a.broker === broker)
  )
}

/** Брокеры с сохранёнными credentials. */
export function listMetatraderStoredBrokers(): MetatraderBroker[] {
  return loadMetatraderAccounts().map((a) => a.broker)
}

/** Есть сохранённые учётные данные для автологина. */
export function hasMetatraderCredentials(): boolean {
  return loadMetatraderAccounts().length > 0
}

/** Health hub. */
export async function fetchMetatraderHealth(): Promise<MetatraderAuthStatus> {
  const base = await resolveMetatraderApiBase()
  const resp = await fetch(`${base}/health`)
  if (!resp.ok) {
    throw new Error(`MetaTrader health HTTP ${resp.status}`)
  }
  const raw = (await resp.json()) as MetatraderAuthStatus
  const status = normalizeAuthStatus(raw)
  syncLoggedInFlag(status.sessions)
  return status
}

let ensureSessionInflight: Promise<boolean> | null = null

/**
 * Восстановить все сохранённые MT5-сессии (после рестарта Tauri).
 */
export async function ensureMetatraderSession(): Promise<boolean> {
  if (!isTauriShell()) {
    return false
  }
  if (ensureSessionInflight) {
    return ensureSessionInflight
  }
  ensureSessionInflight = (async () => {
    const accounts = loadMetatraderAccounts()
    if (accounts.length === 0) {
      syncLoggedInFlag([])
      return false
    }

    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        await resolveMetatraderApiBase()
        break
      } catch {
        await new Promise((r) => setTimeout(r, 250))
        if (attempt === 39) {
          syncLoggedInFlag([])
          return false
        }
      }
    }

    let health: MetatraderAuthStatus | null = null
    try {
      health = await fetchMetatraderHealth()
    } catch {
      health = null
    }
    const live = new Set(
      (health?.sessions ?? []).map((s) => normalizeMetatraderBroker(s.broker)),
    )

    let anyOk = live.size > 0
    for (const account of accounts) {
      if (live.has(account.broker)) {
        continue
      }
      try {
        await loginMetatrader(account.broker, account.login, account.password, {
          silent: true,
        })
        anyOk = true
      } catch (error) {
        console.warn(`MetaTrader auto-login ${account.broker}:`, error)
      }
    }

    syncLoggedInFlag(anyOk ? accounts.map((a) => ({ broker: a.broker, login: Number(a.login) || 0 })) : [])
    if (anyOk) {
      notifyMetatraderSettingsChanged()
    }
    return anyOk
  })().finally(() => {
    ensureSessionInflight = null
  })
  return ensureSessionInflight
}

/**
 * Login одного брокера (не выкидывает другие сессии hub).
 */
export async function loginMetatrader(
  broker: MetatraderBroker,
  login: string,
  password: string,
  opts?: { silent?: boolean },
): Promise<MetatraderAuthStatus> {
  const endpoint = metatraderEndpointForBroker(broker)
  const base = await resolveMetatraderApiBase()
  const loginNum = Number(login)
  if (!Number.isFinite(loginNum) || loginNum <= 0) {
    throw new Error('Логин должен быть номером счёта MT5')
  }
  const resp = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      broker,
      wsUrl: endpoint.wsUrl,
      origin: endpoint.origin,
      login: loginNum,
      password,
    }),
  })
  const body = (await resp.json()) as MetatraderAuthStatus & { message?: string }
  if (!resp.ok) {
    throw new Error(body.message || `MetaTrader login HTTP ${resp.status}`)
  }
  upsertMetatraderAccount({ broker, login: String(loginNum), password })
  const status = normalizeAuthStatus(body)
  syncLoggedInFlag(status.sessions)
  if (!opts?.silent) {
    resetMetatraderWs()
    notifyMetatraderSettingsChanged()
  }
  return status
}

/** Logout одного брокера или всех. */
export async function logoutMetatrader(broker?: MetatraderBroker): Promise<void> {
  try {
    const base = await resolveMetatraderApiBase()
    await fetch(`${base}/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(broker ? { broker } : {}),
    })
  } finally {
    if (broker) {
      removeMetatraderAccount(broker)
    } else {
      saveMetatraderAccounts([])
    }
    resetMetatraderWs()
    const left = loadMetatraderAccounts()
    syncLoggedInFlag(left.map((a) => ({ broker: a.broker, login: Number(a.login) || 0 })))
    notifyMetatraderSettingsChanged()
  }
}

/** UI-тикер с префиксом брокера (`ALFAFX:XAUUSD` / `GERCHIK:XAUUSD`). */
export function normalizeMetatraderTicker(code: string): string {
  const raw = code.trim()
  if (!raw) {
    return raw
  }
  const bare = metatraderBareSymbol(raw).toUpperCase()
  if (isBcsfxChartTicker(raw)) {
    return `BCSFX:${bare}`
  }
  if (isGerchikChartTicker(raw)) {
    return `GERCHIK:${bare}`
  }
  if (isAlfafxChartTicker(raw)) {
    return `ALFAFX:${bare}`
  }
  return `${metatraderTickerPrefix(loadMetatraderBroker())}:${bare}`
}

/** Снимок счёта MT5 (CMD_ACCOUNT). */
export interface MetatraderAccount {
  login: number
  balance: number
  equity: number
  currency: string
  server: string
  leverage: number
  broker?: string
}

/** GET /metatrader/account?broker=… — баланс одной сессии. */
export async function fetchMetatraderAccount(
  broker: MetatraderBroker,
): Promise<MetatraderAccount | null> {
  if (!isTauriShell()) {
    return null
  }
  const ready = await ensureMetatraderSession()
  if (!ready) {
    return null
  }
  const base = await resolveMetatraderApiBase()
  const resp = await fetch(`${base}/account?broker=${encodeURIComponent(broker)}`)
  if (!resp.ok) {
    if (resp.status === 401) {
      return null
    }
    const body = (await resp.json().catch(() => ({}))) as { message?: string }
    throw new Error(body.message ?? `MetaTrader account HTTP ${resp.status}`)
  }
  const row = (await resp.json()) as {
    login?: number
    balance?: number
    equity?: number
    currency?: string
    server?: string
    leverage?: number
    broker?: string
  }
  return {
    login: Number(row.login) || 0,
    balance: Number(row.balance) || 0,
    equity: Number(row.equity) || 0,
    currency: String(row.currency ?? '').trim(),
    server: String(row.server ?? '').trim(),
    leverage: Number(row.leverage) || 0,
    broker: row.broker ? normalizeMetatraderBroker(row.broker) : broker,
  }
}

/** Балансы всех сохранённых / живых MT5-сессий. */
export async function fetchMetatraderAccounts(): Promise<MetatraderAccount[]> {
  if (!isTauriShell()) {
    return []
  }
  const ready = await ensureMetatraderSession()
  if (!ready) {
    return []
  }
  const brokers = listMetatraderStoredBrokers()
  const out: MetatraderAccount[] = []
  await Promise.all(
    brokers.map(async (broker) => {
      try {
        const acc = await fetchMetatraderAccount(broker)
        if (acc) {
          out.push(acc)
        }
      } catch (error) {
        console.warn(`MetaTrader account ${broker}:`, error)
      }
    }),
  )
  return out.sort((a, b) => String(a.broker).localeCompare(String(b.broker)))
}

/** Котировка MT5 для арбитража / графика. */
export interface MetatraderQuote {
  symbol: string
  bid: number | null
  ask: number | null
  last: number | null
  tsMs: number
}

/** Свеча MT5 (unix sec). */
export interface MetatraderBar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/**
 * REST snapshot quotes (hub подписывает символы и ждёт первый тик).
 * Ключи Map — UI-тикеры (`ALFAFX:XAUUSD`). Запросы группируются по брокеру.
 */
export async function fetchMetatraderQuotes(
  symbols: string[],
  retried = false,
): Promise<Map<string, MetatraderQuote>> {
  const out = new Map<string, MetatraderQuote>()
  if (!isTauriShell() || symbols.length === 0) {
    return out
  }
  const ready = hasMetatraderSession() || (await ensureMetatraderSession())
  if (!ready) {
    return out
  }
  const base = await resolveMetatraderApiBase()
  const uiSymbols = symbols.map(normalizeMetatraderTicker)
  const byBroker = new Map<MetatraderBroker, string[]>()
  for (const ui of uiSymbols) {
    const broker = metatraderBrokerFromTicker(ui) ?? loadMetatraderBroker()
    const bare = metatraderBareSymbol(ui).toUpperCase()
    const list = byBroker.get(broker) ?? []
    if (!list.includes(bare)) {
      list.push(bare)
    }
    byBroker.set(broker, list)
  }

  try {
    await Promise.all(
      [...byBroker.entries()].map(async ([broker, bares]) => {
        const qs = encodeURIComponent(bares.join(','))
        const resp = await fetch(
          `${base}/quotes?broker=${encodeURIComponent(broker)}&symbols=${qs}`,
        )
        if (!resp.ok) {
          if (resp.status === 401 && !retried) {
            throw new Error('MT5_UNAUTHORIZED')
          }
          throw new Error(`MetaTrader quotes HTTP ${resp.status}`)
        }
        const rows = (await resp.json()) as Array<{
          symbol: string
          bid?: number | null
          ask?: number | null
          last?: number | null
          tsMs?: number
        }>
        const byKey = new Map<string, MetatraderQuote>()
        for (const row of rows) {
          const key = normalizeMetatraderTicker(String(row.symbol ?? ''))
          if (!key) continue
          byKey.set(key, {
            symbol: key,
            bid: row.bid ?? null,
            ask: row.ask ?? null,
            last: row.last ?? null,
            tsMs: row.tsMs ?? Date.now(),
          })
        }
        for (const ui of uiSymbols) {
          if ((metatraderBrokerFromTicker(ui) ?? loadMetatraderBroker()) !== broker) {
            continue
          }
          const q =
            byKey.get(ui) ??
            byKey.get(`${metatraderTickerPrefix(broker)}:${metatraderBareSymbol(ui).toUpperCase()}`)
          if (q) {
            out.set(ui, { ...q, symbol: ui })
          }
        }
      }),
    )
  } catch (error) {
    if (!retried && String(error).includes('MT5_UNAUTHORIZED')) {
      syncLoggedInFlag([])
      const recovered = await ensureMetatraderSession()
      if (recovered) {
        return fetchMetatraderQuotes(symbols, true)
      }
    }
    throw error instanceof Error ? error : new Error(String(error))
  }
  return out
}

/** Свопы MT5-символа (как CtraderSymbolSwap для UI). */
export interface MetatraderSymbolSwap {
  symbol: string
  /** Деньги / лот / сутки (валюта прибыли) — long */
  swapLongUsdPerLot: number | null
  /** Деньги / лот / сутки — short */
  swapShortUsdPerLot: number | null
  swapLongRaw: number | null
  swapShortRaw: number | null
  calculationType: string
  currency: string
}

/**
 * Свопы символа из hub (`GET /symbol` → cmd 18).
 */
export async function fetchMetatraderSymbolSwap(
  symbol: string,
): Promise<MetatraderSymbolSwap | null> {
  if (!isTauriShell()) {
    return null
  }
  const ready = hasMetatraderSession() || (await ensureMetatraderSession())
  if (!ready) {
    return null
  }
  const base = await resolveMetatraderApiBase()
  const ui = normalizeMetatraderTicker(symbol)
  const broker = metatraderBrokerFromTicker(ui) ?? loadMetatraderBroker()
  const qs = encodeURIComponent(metatraderBareSymbol(ui))
  const resp = await fetch(
    `${base}/symbol?broker=${encodeURIComponent(broker)}&symbol=${qs}`,
  )
  if (!resp.ok) {
    throw new Error(`MetaTrader symbol HTTP ${resp.status}`)
  }
  const row = (await resp.json()) as {
    symbol?: string
    swapLongUsdPerLot?: number | null
    swapShortUsdPerLot?: number | null
    swapLongRaw?: number | null
    swapShortRaw?: number | null
    calculationType?: string
    currency?: string
  }
  if (row.swapLongUsdPerLot == null && row.swapShortUsdPerLot == null && row.swapLongRaw == null) {
    return null
  }
  return {
    symbol: normalizeMetatraderTicker(row.symbol ?? symbol),
    swapLongUsdPerLot:
      row.swapLongUsdPerLot != null && Number.isFinite(row.swapLongUsdPerLot)
        ? row.swapLongUsdPerLot
        : null,
    swapShortUsdPerLot:
      row.swapShortUsdPerLot != null && Number.isFinite(row.swapShortUsdPerLot)
        ? row.swapShortUsdPerLot
        : null,
    swapLongRaw: row.swapLongRaw ?? null,
    swapShortRaw: row.swapShortRaw ?? null,
    calculationType: row.calculationType ?? '',
    currency: row.currency ?? '',
  }
}

/**
 * История свечей (time unix sec). `from`/`to` — секунды.
 */
export async function fetchMetatraderCandles(opts: {
  symbol: string
  tf: string
  fromSec: number
  toSec: number
}): Promise<MetatraderBar[]> {
  if (!isTauriShell()) {
    return []
  }
  const ready = hasMetatraderSession() || (await ensureMetatraderSession())
  if (!ready) {
    return []
  }
  const base = await resolveMetatraderApiBase()
  const ui = normalizeMetatraderTicker(opts.symbol)
  const broker = metatraderBrokerFromTicker(ui) ?? loadMetatraderBroker()
  const symbol = encodeURIComponent(metatraderBareSymbol(ui))
  const tf = encodeURIComponent(opts.tf)
  const resp = await fetch(
    `${base}/candles?broker=${encodeURIComponent(broker)}&symbol=${symbol}&tf=${tf}&from=${opts.fromSec}&to=${opts.toSec}`,
  )
  if (!resp.ok) {
    throw new Error(`MetaTrader candles HTTP ${resp.status}`)
  }
  const rows = (await resp.json()) as Array<{
    time: number
    open: number
    high: number
    low: number
    close: number
    volume: number
  }>
  return rows
    .map((b) => ({
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
    }))
    .filter((b) => Number.isFinite(b.time))
    .sort((a, b) => a.time - b.time)
}

type QuoteListener = (quote: MetatraderQuote) => void

interface SharedMtWs {
  ws: WebSocket | null
  ready: Promise<void>
  resolveReady: (() => void) | null
  /** UI-тикер `ALFAFX:XAUUSD` → listeners */
  quoteListeners: Map<string, Set<QuoteListener>>
}

const sharedMt: SharedMtWs = {
  ws: null,
  ready: Promise.resolve(),
  resolveReady: null,
  quoteListeners: new Map(),
}

/** Сброс WS после login/logout (старый сокет к мёртвой сессии). */
function resetMetatraderWs(): void {
  try {
    sharedMt.ws?.close()
  } catch {
    // ignore
  }
  sharedMt.ws = null
}

async function ensureMetatraderWs(): Promise<WebSocket | null> {
  if (!isTauriShell()) {
    return null
  }
  if (!hasMetatraderSession()) {
    const ok = await ensureMetatraderSession()
    if (!ok) {
      return null
    }
  }
  const base = await resolveMetatraderApiBase()
  if (
    sharedMt.ws &&
    (sharedMt.ws.readyState === WebSocket.OPEN || sharedMt.ws.readyState === WebSocket.CONNECTING)
  ) {
    return sharedMt.ws
  }
  const wsUrl = `${base.replace(/^http/, 'ws')}/ws`
  let resolveReady: () => void = () => undefined
  sharedMt.ready = new Promise<void>((resolve) => {
    resolveReady = resolve
  })
  sharedMt.resolveReady = resolveReady
  const ws = new WebSocket(wsUrl)
  sharedMt.ws = ws
  ws.onopen = () => {
    sharedMt.resolveReady?.()
    for (const ui of sharedMt.quoteListeners.keys()) {
      const broker = metatraderBrokerFromTicker(ui)
      ws.send(
        JSON.stringify({
          op: 'subscribe_quotes',
          symbols: [ui],
          broker: broker ?? undefined,
        }),
      )
    }
  }
  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(String(event.data)) as {
        type?: string
        symbol?: string
        bid?: number | null
        ask?: number | null
        last?: number | null
        tsMs?: number
      }
      if (msg.type !== 'quote' || !msg.symbol) {
        return
      }
      const ui = normalizeMetatraderTicker(String(msg.symbol))
      const listeners = sharedMt.quoteListeners.get(ui)
      if (!listeners || listeners.size === 0) {
        return
      }
      const quote: MetatraderQuote = {
        symbol: ui,
        bid: msg.bid ?? null,
        ask: msg.ask ?? null,
        last: msg.last ?? null,
        tsMs: msg.tsMs ?? Date.now(),
      }
      for (const listener of listeners) {
        listener(quote)
      }
    } catch {
      // ignore malformed
    }
  }
  ws.onclose = () => {
    sharedMt.ws = null
  }
  await sharedMt.ready
  return ws
}

/**
 * Live-подписка на котировку MT5-ноги (`ALFAFX:XAUUSD` / `GERCHIK:XAUUSD`).
 */
export function subscribeMetatraderQuotes(
  symbol: string,
  onQuote: QuoteListener,
): () => void {
  const ui = normalizeMetatraderTicker(symbol)
  const broker = metatraderBrokerFromTicker(ui)
  let set = sharedMt.quoteListeners.get(ui)
  if (!set) {
    set = new Set()
    sharedMt.quoteListeners.set(ui, set)
  }
  set.add(onQuote)
  void ensureMetatraderWs().then((ws) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          op: 'subscribe_quotes',
          symbols: [ui],
          broker: broker ?? undefined,
        }),
      )
    }
  })
  return () => {
    const room = sharedMt.quoteListeners.get(ui)
    if (!room) {
      return
    }
    room.delete(onQuote)
    if (room.size === 0) {
      sharedMt.quoteListeners.delete(ui)
      const ws = sharedMt.ws
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            op: 'unsubscribe_quotes',
            symbols: [ui],
            broker: broker ?? undefined,
          }),
        )
      }
    }
  }
}
