/**
 * Локальный cTrader hub (Tauri): quotes REST/WS + candles.
 */
import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'

const FXPRO_PREFIX = /^FXPRO:/i

/** Известные bare-символы FXPRO в тикерах арбитража. */
const FXPRO_BARE = new Set([
  'XAUUSD',
  'XAGUSD',
  'XPTUSD',
  'XPDUSD',
  'USDCNH',
  'EURCNH',
  'EURUSD',
])

/**
 * Нога графика/котировок FXPRO (`FXPRO:XAUUSD`).
 */
export function isFxproChartTicker(code: string): boolean {
  const raw = code.trim()
  if (!raw) {
    return false
  }
  if (FXPRO_PREFIX.test(raw)) {
    return true
  }
  return FXPRO_BARE.has(raw.toUpperCase())
}

/**
 * Канонический UI-символ с префиксом FXPRO:.
 */
export function normalizeFxproTicker(code: string): string {
  const raw = code.trim()
  if (FXPRO_PREFIX.test(raw)) {
    return `FXPRO:${raw.replace(FXPRO_PREFIX, '')}`
  }
  return `FXPRO:${raw}`
}

let cachedBase: string | null = null

/**
 * Base URL локального hub (`http://127.0.0.1:port`).
 */
export async function getCtraderApiBase(): Promise<string | null> {
  if (!isTauriShell()) {
    return null
  }
  if (cachedBase) {
    return cachedBase
  }
  try {
    const base = await invoke<string>('get_ctrader_api_base')
    cachedBase = base.replace(/\/$/, '')
    return cachedBase
  } catch (error) {
    console.warn('cTrader hub base:', error)
    return null
  }
}

export interface CtraderQuote {
  symbol: string
  bid: number | null
  ask: number | null
  last: number | null
  tsMs: number
}

export interface CtraderBar {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/** Сводка счёта FXPRO (баланс). */
export interface CtraderSummary {
  /** ctidTraderAccountId */
  accountId: number
  /** Баланс в валюте депозита */
  balance: number
  /** moneyDigits */
  moneyDigits: number
}

/**
 * GET /ctrader/summary — баланс FXPRO.
 */
export async function fetchCtraderSummary(): Promise<CtraderSummary | null> {
  const base = await getCtraderApiBase()
  if (!base || !isTauriShell()) {
    return null
  }
  const resp = await fetch(`${base}/ctrader/summary`)
  if (!resp.ok) {
    throw new Error(`ctrader summary HTTP ${resp.status}`)
  }
  const row = (await resp.json()) as {
    accountId?: number
    balance?: number
    moneyDigits?: number
  }
  return {
    accountId: Number(row.accountId) || 0,
    balance: Number(row.balance) || 0,
    moneyDigits: Number(row.moneyDigits) || 0,
  }
}

/**
 * REST snapshot quotes.
 */
export async function fetchCtraderQuotes(symbols: string[]): Promise<Map<string, CtraderQuote>> {
  const base = await getCtraderApiBase()
  const out = new Map<string, CtraderQuote>()
  if (!base || symbols.length === 0) {
    return out
  }
  const qs = encodeURIComponent(symbols.map(normalizeFxproTicker).join(','))
  const resp = await fetch(`${base}/ctrader/quotes?symbols=${qs}`)
  if (!resp.ok) {
    throw new Error(`ctrader quotes HTTP ${resp.status}`)
  }
  const rows = (await resp.json()) as Array<{
    symbol: string
    bid?: number | null
    ask?: number | null
    last?: number | null
    tsMs?: number
  }>
  for (const row of rows) {
    const symbol = normalizeFxproTicker(row.symbol)
    out.set(symbol, {
      symbol,
      bid: row.bid ?? null,
      ask: row.ask ?? null,
      last: row.last ?? null,
      tsMs: row.tsMs ?? Date.now(),
    })
  }
  return out
}

/** Строка Symbol Search для FXPRO. */
export interface CtraderSymbolSearchItem {
  /** Тикер `FXPRO:XAUUSD` */
  symbol: string
  /** Описание (имя символа Open API) */
  description: string
}

/** Статический fallback, если hub ещё не готов. */
const FXPRO_SEARCH_FALLBACK: readonly CtraderSymbolSearchItem[] = [
  ...FXPRO_BARE,
].map((bare) => ({
  symbol: `FXPRO:${bare}`,
  description: bare,
}))

/** Свопы FXPRO-символа (USD / лот / сутки). */
export interface CtraderSymbolSwap {
  symbol: string
  /** Своп на покупку (лонг), USD/лот/сутки */
  swapLongUsdPerLot: number | null
  /** Своп на продажу (шорт), USD/лот/сутки */
  swapShortUsdPerLot: number | null
  swapLongRaw: number | null
  swapShortRaw: number | null
  calculationType: string
  currency: string
}

/**
 * Свопы символа из hub (`GET /ctrader/symbol`).
 */
export async function fetchCtraderSymbolSwap(symbol: string): Promise<CtraderSymbolSwap | null> {
  const base = await getCtraderApiBase()
  if (!base || !isTauriShell()) {
    return null
  }
  const qs = encodeURIComponent(normalizeFxproTicker(symbol))
  const resp = await fetch(`${base}/ctrader/symbol?symbol=${qs}`)
  if (!resp.ok) {
    throw new Error(`ctrader symbol HTTP ${resp.status}`)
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
  return {
    symbol: normalizeFxproTicker(String(row.symbol ?? symbol)),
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
    calculationType: String(row.calculationType ?? 'pips'),
    currency: String(row.currency ?? 'USD'),
  }
}

/**
 * Поиск символов FXPRO (hub `/ctrader/symbols` или fallback-каталог).
 */
export async function searchFxproSymbols(query: string): Promise<CtraderSymbolSearchItem[]> {
  if (!isTauriShell()) {
    return []
  }
  const q = query.trim()
  const base = await getCtraderApiBase()
  if (base) {
    try {
      const qs = encodeURIComponent(q)
      const resp = await fetch(`${base}/ctrader/symbols?q=${qs}`)
      if (resp.ok) {
        const rows = (await resp.json()) as Array<{ symbol?: string; description?: string }>
        return rows
          .map((row) => {
            const symbol = String(row.symbol ?? '').trim()
            if (!symbol) {
              return null
            }
            return {
              symbol: normalizeFxproTicker(symbol),
              description: String(row.description ?? symbol),
            }
          })
          .filter((row): row is CtraderSymbolSearchItem => row != null)
      }
    } catch (error) {
      console.warn('FXPRO symbols search:', error)
    }
  }
  const needle = q.toUpperCase().replace(/^FXPRO:/, '').trim()
  if (!needle) {
    return [...FXPRO_SEARCH_FALLBACK]
  }
  return FXPRO_SEARCH_FALLBACK.filter(
    (item) =>
      item.symbol.toUpperCase().includes(needle) ||
      item.description.toUpperCase().includes(needle),
  )
}

/**
 * История свечей (time unix sec).
 */
export async function fetchCtraderCandles(opts: {
  symbol: string
  tf: string
  fromSec: number
  toSec: number
}): Promise<CtraderBar[]> {
  const base = await getCtraderApiBase()
  if (!base) {
    return []
  }
  const symbol = encodeURIComponent(normalizeFxproTicker(opts.symbol))
  const tf = encodeURIComponent(opts.tf)
  const from = opts.fromSec * 1000
  const to = opts.toSec * 1000
  const resp = await fetch(
    `${base}/ctrader/candles?symbol=${symbol}&tf=${tf}&from=${from}&to=${to}`,
  )
  if (!resp.ok) {
    throw new Error(`ctrader candles HTTP ${resp.status}`)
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

type QuoteListener = (quote: CtraderQuote) => void
type CandleListener = (bar: CtraderBar) => void

interface SharedWs {
  ws: WebSocket | null
  ready: Promise<void>
  resolveReady: (() => void) | null
  quoteListeners: Map<string, Set<QuoteListener>>
  candleListeners: Map<string, Set<CandleListener>>
}

const shared: SharedWs = {
  ws: null,
  ready: Promise.resolve(),
  resolveReady: null,
  quoteListeners: new Map(),
  candleListeners: new Map(),
}

function candleKey(symbol: string, tf: string): string {
  return `${normalizeFxproTicker(symbol)}|${tf}`
}

async function ensureWs(): Promise<WebSocket | null> {
  const base = await getCtraderApiBase()
  if (!base) {
    return null
  }
  if (shared.ws && (shared.ws.readyState === WebSocket.OPEN || shared.ws.readyState === WebSocket.CONNECTING)) {
    return shared.ws
  }
  const wsUrl = base.replace(/^http/, 'ws') + '/ctrader/ws'
  let resolveReady: () => void = () => undefined
  shared.ready = new Promise<void>((r) => {
    resolveReady = r
  })
  shared.resolveReady = resolveReady
  const ws = new WebSocket(wsUrl)
  shared.ws = ws
  ws.onopen = () => {
    shared.resolveReady?.()
    // re-subscribe
    const quoteSyms = [...shared.quoteListeners.keys()]
    if (quoteSyms.length > 0) {
      ws.send(JSON.stringify({ op: 'subscribe_quotes', symbols: quoteSyms }))
    }
    for (const key of shared.candleListeners.keys()) {
      const [symbol, tf] = key.split('|')
      if (symbol && tf) {
        ws.send(JSON.stringify({ op: 'subscribe_candle', symbol, tf }))
      }
    }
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
        tf?: string
        bar?: CtraderBar
      }
      if (msg.type === 'quote' && msg.symbol) {
        const symbol = normalizeFxproTicker(msg.symbol)
        const quote: CtraderQuote = {
          symbol,
          bid: msg.bid ?? null,
          ask: msg.ask ?? null,
          last: msg.last ?? null,
          tsMs: msg.tsMs ?? Date.now(),
        }
        const set = shared.quoteListeners.get(symbol)
        if (set) {
          for (const fn of set) {
            fn(quote)
          }
        }
      }
      if (msg.type === 'candle' && msg.symbol && msg.tf && msg.bar) {
        const key = candleKey(msg.symbol, msg.tf)
        const set = shared.candleListeners.get(key)
        if (set) {
          for (const fn of set) {
            fn(msg.bar!)
          }
        }
      }
    } catch (error) {
      console.warn('ctrader ws message:', error)
    }
  }
  ws.onclose = () => {
    shared.ws = null
  }
  await shared.ready
  return ws
}

/**
 * Подписка на quote FXPRO-ноги.
 */
export function subscribeCtraderQuotes(
  symbol: string,
  onQuote: QuoteListener,
): () => void {
  const ui = normalizeFxproTicker(symbol)
  let set = shared.quoteListeners.get(ui)
  if (!set) {
    set = new Set()
    shared.quoteListeners.set(ui, set)
  }
  set.add(onQuote)
  void ensureWs().then((ws) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ op: 'subscribe_quotes', symbols: [ui] }))
    }
  })
  return () => {
    const room = shared.quoteListeners.get(ui)
    if (!room) {
      return
    }
    room.delete(onQuote)
    if (room.size === 0) {
      shared.quoteListeners.delete(ui)
      const ws = shared.ws
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ op: 'unsubscribe_quotes', symbols: [ui] }))
      }
    }
  }
}

/**
 * Подписка на live candle.
 */
export function subscribeCtraderCandle(
  symbol: string,
  tf: string,
  onBar: CandleListener,
): () => void {
  const ui = normalizeFxproTicker(symbol)
  const key = candleKey(ui, tf)
  let set = shared.candleListeners.get(key)
  if (!set) {
    set = new Set()
    shared.candleListeners.set(key, set)
  }
  set.add(onBar)
  void ensureWs().then((ws) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ op: 'subscribe_candle', symbol: ui, tf }))
    }
  })
  return () => {
    const room = shared.candleListeners.get(key)
    if (!room) {
      return
    }
    room.delete(onBar)
    if (room.size === 0) {
      shared.candleListeners.delete(key)
      const ws = shared.ws
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ op: 'unsubscribe_candle', symbol: ui, tf }))
      }
    }
  }
}
