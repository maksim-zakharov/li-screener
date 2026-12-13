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
const GERCHIK_PREFIX = /^GERCHIK:/i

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
  if (raw === 'bcsforex' || raw === 'bcs') {
    return 'bcsforex'
  }
  if (raw === 'gerchik' || raw === 'gerchikco' || raw === 'gch') {
    return 'gerchik'
  }
  return 'alfaforex'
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

/** Есть сохранённые учётные данные для автологина. */
export function hasMetatraderCredentials(): boolean {
  return Boolean(loadMetatraderLogin() && loadMetatraderPassword())
}

let ensureSessionInflight: Promise<boolean> | null = null

/**
 * Восстановить MT5-сессию: если hub уже loggedIn — ок;
 * иначе логин по сохранённым broker/login/password (после рестарта Tauri).
 */
export async function ensureMetatraderSession(): Promise<boolean> {
  if (!isTauriShell()) {
    return false
  }
  if (ensureSessionInflight) {
    return ensureSessionInflight
  }
  ensureSessionInflight = (async () => {
    const login = loadMetatraderLogin()
    const password = loadMetatraderPassword()
    if (!login || !password) {
      setLoggedInFlag(false)
      return false
    }

    // hub поднимается асинхронно при старте Tauri
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        await resolveMetatraderApiBase()
        break
      } catch {
        await new Promise((r) => setTimeout(r, 250))
        if (attempt === 39) {
          setLoggedInFlag(false)
          return false
        }
      }
    }

    try {
      const health = await fetchMetatraderHealth()
      if (health.loggedIn) {
        setLoggedInFlag(true)
        return true
      }
    } catch {
      // дальше — login
    }

    try {
      await loginMetatrader(loadMetatraderBroker(), login, password)
      return true
    } catch (error) {
      console.warn('MetaTrader auto-login:', error)
      setLoggedInFlag(false)
      notifyMetatraderSettingsChanged()
      return false
    }
  })().finally(() => {
    ensureSessionInflight = null
  })
  return ensureSessionInflight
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
  resetMetatraderWs()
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
    resetMetatraderWs()
    setLoggedInFlag(false)
    localStorage.removeItem(MT5_PASSWORD_KEY)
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

/** GET /metatrader/account — баланс после login. */
export async function fetchMetatraderAccount(): Promise<MetatraderAccount | null> {
  if (!isTauriShell()) {
    return null
  }
  // Всегда ensure: флаг localStorage ≠ hub loggedIn после рестарта Tauri.
  const ready = await ensureMetatraderSession()
  if (!ready) {
    return null
  }
  const base = await resolveMetatraderApiBase()
  const resp = await fetch(`${base}/account`)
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
    broker: row.broker,
  }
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
 * Ключи Map — UI-тикеры (`ALFAFX:XAUUSD`).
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
  const bareList = [...new Set(uiSymbols.map(metatraderBareSymbol))]
  const qs = encodeURIComponent(bareList.join(','))
  const resp = await fetch(`${base}/quotes?symbols=${qs}`)
  if (!resp.ok) {
    if (resp.status === 401 && !retried) {
      setLoggedInFlag(false)
      const recovered = await ensureMetatraderSession()
      if (recovered) {
        return fetchMetatraderQuotes(symbols, true)
      }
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
  const byBare = new Map<string, MetatraderQuote>()
  for (const row of rows) {
    const bare = String(row.symbol ?? '')
      .trim()
      .toUpperCase()
    if (!bare) {
      continue
    }
    byBare.set(bare, {
      symbol: bare,
      bid: row.bid ?? null,
      ask: row.ask ?? null,
      last: row.last ?? null,
      tsMs: row.tsMs ?? Date.now(),
    })
  }
  for (const ui of uiSymbols) {
    const bare = metatraderBareSymbol(ui).toUpperCase()
    const q = byBare.get(bare)
    if (!q) {
      continue
    }
    out.set(ui, { ...q, symbol: ui })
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
  const qs = encodeURIComponent(metatraderBareSymbol(symbol))
  const resp = await fetch(`${base}/symbol?symbol=${qs}`)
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
  const symbol = encodeURIComponent(metatraderBareSymbol(opts.symbol))
  const tf = encodeURIComponent(opts.tf)
  const resp = await fetch(
    `${base}/candles?symbol=${symbol}&tf=${tf}&from=${opts.fromSec}&to=${opts.toSec}`,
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
  /** bare symbol → listeners (UI-тикер передаётся в callback через map) */
  quoteListeners: Map<string, Set<QuoteListener>>
  /** bare → UI-тикеры, на которые подписаны */
  bareToUi: Map<string, Set<string>>
}

const sharedMt: SharedMtWs = {
  ws: null,
  ready: Promise.resolve(),
  resolveReady: null,
  quoteListeners: new Map(),
  bareToUi: new Map(),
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
  if (sharedMt.ws && (sharedMt.ws.readyState === WebSocket.OPEN || sharedMt.ws.readyState === WebSocket.CONNECTING)) {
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
    for (const bare of sharedMt.quoteListeners.keys()) {
      ws.send(JSON.stringify({ op: 'subscribe_quotes', symbols: [bare] }))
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
      const bare = String(msg.symbol).trim().toUpperCase()
      const listeners = sharedMt.quoteListeners.get(bare)
      if (!listeners || listeners.size === 0) {
        return
      }
      const ui =
        [...(sharedMt.bareToUi.get(bare) ?? [])][0] ?? normalizeMetatraderTicker(bare)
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
 * Live-подписка на котировку MT5-ноги (`ALFAFX:XAUUSD`).
 */
export function subscribeMetatraderQuotes(
  symbol: string,
  onQuote: QuoteListener,
): () => void {
  const ui = normalizeMetatraderTicker(symbol)
  const bare = metatraderBareSymbol(ui).toUpperCase()
  let set = sharedMt.quoteListeners.get(bare)
  if (!set) {
    set = new Set()
    sharedMt.quoteListeners.set(bare, set)
  }
  set.add(onQuote)
  let uiSet = sharedMt.bareToUi.get(bare)
  if (!uiSet) {
    uiSet = new Set()
    sharedMt.bareToUi.set(bare, uiSet)
  }
  uiSet.add(ui)
  void ensureMetatraderWs().then((ws) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ op: 'subscribe_quotes', symbols: [bare] }))
    }
  })
  return () => {
    const room = sharedMt.quoteListeners.get(bare)
    if (!room) {
      return
    }
    room.delete(onQuote)
    const uis = sharedMt.bareToUi.get(bare)
    // UI-тикер оставляем, пока есть хоть один listener (несколько подписчиков на один bare)
    if (room.size === 0) {
      sharedMt.quoteListeners.delete(bare)
      sharedMt.bareToUi.delete(bare)
      const ws = sharedMt.ws
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ op: 'unsubscribe_quotes', symbols: [bare] }))
      }
    } else if (uis) {
      // если больше никто не слушает этот ui — убрать
      const stillUsed = [...room].length > 0
      if (!stillUsed) {
        uis.delete(ui)
      }
    }
  }
}
