/**
 * MetaTrader 5 Web Terminal: login / health / market-data через локальный hub (Tauri).
 * Пресеты брокеров (хост/origin) живут на фронте; библиотека их не знает.
 */
import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Пресет брокера */
export type MetatraderBroker = 'alfaforex' | 'bcsforex'

/** Endpoint терминала */
export interface MetatraderEndpoint {
  /** WSS URL */
  wsUrl: string
  /** Origin */
  origin: string
  /** Подпись в UI */
  label: string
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
}

/** Ключ брокера */
export const MT5_BROKER_KEY = 'metatraderBroker'
/** Ключ логина */
export const MT5_LOGIN_KEY = 'metatraderLogin'
/** Ключ пароля */
export const MT5_PASSWORD_KEY = 'metatraderPassword'
/** Флаг успешного входа в этой сессии UI */
export const MT5_LOGGED_IN_KEY = 'metatraderLoggedIn'
/** Событие смены MT5-настроек (логин/логаут) — для списка арбитражей. */
export const MT5_SETTINGS_CHANGED_EVENT = 'metatrader-settings-changed'

const ALFAFX_PREFIX = /^ALFAFX:/i
const BCSFX_PREFIX = /^BCSFX:/i

let cachedApiBase: string | null = null

/** Уведомить подписчиков (арбитражи) о смене MT5-сессии. */
export function notifyMetatraderSettingsChanged(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(MT5_SETTINGS_CHANGED_EVENT))
}

/** Нога `ALFAFX:XAUUSD`. */
export function isAlfafxChartTicker(code: string): boolean {
  return ALFAFX_PREFIX.test(code.trim())
}

/** Нога `BCSFX:XAUUSD`. */
export function isBcsfxChartTicker(code: string): boolean {
  return BCSFX_PREFIX.test(code.trim())
}

/** Любая MT5-нога (Alfa / BCS). */
export function isMetatraderChartTicker(code: string): boolean {
  return isAlfafxChartTicker(code) || isBcsfxChartTicker(code)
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
  return raw
}

/** Статус hub */
export interface MetatraderAuthStatus {
  ready: boolean
  loggedIn: boolean
  broker?: string
  login?: number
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

export function loadMetatraderBroker(): MetatraderBroker {
  if (typeof window === 'undefined') return 'alfaforex'
  const raw = localStorage.getItem(MT5_BROKER_KEY)?.trim().toLowerCase() ?? ''
  return raw === 'bcsforex' || raw === 'bcs' ? 'bcsforex' : 'alfaforex'
}

export function saveMetatraderBroker(broker: MetatraderBroker): void {
  localStorage.setItem(MT5_BROKER_KEY, broker)
}

export function loadMetatraderLogin(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(MT5_LOGIN_KEY)?.trim() ?? ''
}

export function saveMetatraderLogin(login: string): void {
  localStorage.setItem(MT5_LOGIN_KEY, login.trim())
}

export function loadMetatraderPassword(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(MT5_PASSWORD_KEY) ?? ''
}

export function saveMetatraderPassword(password: string): void {
  localStorage.setItem(MT5_PASSWORD_KEY, password)
}

export function hasMetatraderSession(): boolean {
  if (typeof window === 'undefined') return false
  return localStorage.getItem(MT5_LOGGED_IN_KEY) === 'true'
}

function setLoggedInFlag(value: boolean): void {
  if (value) {
    localStorage.setItem(MT5_LOGGED_IN_KEY, 'true')
  } else {
    localStorage.removeItem(MT5_LOGGED_IN_KEY)
  }
}

/** Health hub. */
export async function fetchMetatraderHealth(): Promise<MetatraderAuthStatus> {
  const base = await resolveMetatraderApiBase()
  const resp = await fetch(`${base}/health`)
  if (!resp.ok) {
    throw new Error(`MetaTrader health HTTP ${resp.status}`)
  }
  return (await resp.json()) as MetatraderAuthStatus
}

/** Login → hub connect (хост из фронтового пресета). */
export async function loginMetatrader(
  broker: MetatraderBroker,
  login: string,
  password: string,
): Promise<MetatraderAuthStatus> {
  saveMetatraderBroker(broker)
  saveMetatraderLogin(login)
  saveMetatraderPassword(password)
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
    setLoggedInFlag(false)
    throw new Error(body.message || `MetaTrader login HTTP ${resp.status}`)
  }
  setLoggedInFlag(Boolean(body.loggedIn))
  notifyMetatraderSettingsChanged()
  return body
}

/** Logout. */
export async function logoutMetatrader(): Promise<void> {
  try {
    const base = await resolveMetatraderApiBase()
    await fetch(`${base}/logout`, { method: 'POST' })
  } finally {
    setLoggedInFlag(false)
    localStorage.removeItem(MT5_PASSWORD_KEY)
    notifyMetatraderSettingsChanged()
  }
}
