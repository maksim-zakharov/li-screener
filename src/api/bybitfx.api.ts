/**
 * BybitFX (Bybit TradFi CFD): каталог / свопы / свечи / live через локальный hub.
 * Только Tauri. Не путать с crypto `BYBIT:`.
 */
import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'

const BYBITFX_PREFIX = /^BYBITFX:/i

let cachedApiBase: string | null = null
let cachedSymbols: { rows: BybitFxSymbolRow[]; expiresAt: number } | null = null
const SYMBOLS_CACHE_TTL_MS = 60_000

/** Котировка BybitFX. */
export interface BybitFxQuote {
  /** Канон `BYBITFX:…` на фронте, bare на hub */
  symbol: string
  bid: number | null
  ask: number | null
  last: number | null
  prevClose?: number | null
  tsMs: number
}

/** Свеча hub. */
export interface BybitFxBar {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/** Строка live-каталога. */
export interface BybitFxSymbolRow {
  symbol: string
  name?: string
  group?: string
  symbolType?: string
  enable?: number
  status?: string
  /** Размер 1 лота (XAUUSD+ = 100 oz, EURUSD+ = 100000) */
  contractSize?: number
  /** Макс. плечо символа */
  leverage?: number
  currency?: string
  priceCurrency?: string
  profitCurrency?: string
}

/** Своп Bybit CFD. */
export interface BybitFxSymbolSwap {
  symbol: string
  swapLong?: number | null
  swapShort?: number | null
  swapLongUsdPerLot?: number | null
  swapShortUsdPerLot?: number | null
  swap3Days?: string | null
  swapType?: string | null
  swapMode?: string | null
  contractSize?: number | null
  leverage?: number | null
  currency?: string | null
  priceCurrency?: string | null
  profitCurrency?: string | null
}

type QuoteListener = (quote: BybitFxQuote) => void
type CandleListener = (bar: BybitFxBar & { symbol: string; tf: string }) => void

interface SharedFx {
  ws: WebSocket | null
  ready: Promise<void> | null
  quoteListeners: Map<string, Set<QuoteListener>>
  candleListeners: Map<string, Set<CandleListener>>
}

const sharedFx: SharedFx = {
  ws: null,
  ready: null,
  quoteListeners: new Map(),
  candleListeners: new Map(),
}

/** Площадка доступна только в Tauri. */
export function isBybitfxAvailable(): boolean {
  return isTauriShell()
}

/** Нога `BYBITFX:XAUUSD+`. */
export function isBybitfxChartTicker(code: string): boolean {
  return BYBITFX_PREFIX.test(code.trim())
}

/** Bare-символ без префикса. Регистр и `+` сохраняем. */
export function bybitfxBareSymbol(code: string): string {
  const raw = code.trim()
  if (BYBITFX_PREFIX.test(raw)) {
    return raw.replace(BYBITFX_PREFIX, '')
  }
  return raw
}

/** Канон `BYBITFX:…`. */
export function normalizeBybitfxTicker(code: string): string {
  return `BYBITFX:${bybitfxBareSymbol(code)}`
}

/** Канонический ключ ТФ (`900` / `15` → `15m`). */
export function canonicalBybitfxTf(tf: string): string {
  const raw = String(tf ?? '').trim()
  if (!raw) {
    return '15m'
  }
  if (raw === '1M' || raw === 'M') {
    return raw
  }
  const lower = raw.toLowerCase()
  if (lower === 'd' || lower === '1d' || lower === '86400' || lower === '1440') {
    return '1d'
  }
  if (lower === 'w' || lower === '1w' || lower === '604800') {
    return '1w'
  }
  const bySec: Record<string, string> = {
    '60': '1m',
    '300': '5m',
    '900': '15m',
    '1800': '30m',
    '3600': '1h',
    '7200': '2h',
    '14400': '4h',
    '1': '1m',
    '5': '5m',
    '15': '15m',
    '30': '30m',
    '240': '4h',
  }
  if (bySec[lower]) {
    return bySec[lower]!
  }
  if (/^\d+m$/.test(lower) || /^\d+h$/.test(lower)) {
    return lower
  }
  return raw
}

/** Base URL локального hub. */
export async function resolveBybitfxApiBase(): Promise<string> {
  if (!isTauriShell()) {
    throw new Error('BybitFX доступен только в Tauri')
  }
  if (!cachedApiBase) {
    cachedApiBase = (await invoke<string>('get_bybitfx_api_base')).replace(/\/$/, '')
  }
  return cachedApiBase
}

async function hubGet<T>(path: string): Promise<T> {
  const base = await resolveBybitfxApiBase()
  const resp = await fetch(`${base}${path}`)
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { message?: string }
    throw new Error(body.message ?? `BybitFX HTTP ${resp.status}`)
  }
  return (await resp.json()) as T
}

function finiteNumber(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : undefined
}

function normalizeBybitfxSymbolRow(row: BybitFxSymbolRow): BybitFxSymbolRow {
  return {
    ...row,
    contractSize: finiteNumber(row.contractSize),
    leverage: finiteNumber(row.leverage),
  }
}

/** Live-каталог CFD. */
export async function fetchBybitfxSymbols(): Promise<BybitFxSymbolRow[]> {
  if (!isBybitfxAvailable()) {
    return []
  }
  const now = Date.now()
  if (cachedSymbols && cachedSymbols.expiresAt > now) {
    return cachedSymbols.rows
  }
  const rows = (await hubGet<BybitFxSymbolRow[]>('/symbols')).map(normalizeBybitfxSymbolRow)
  cachedSymbols = { rows, expiresAt: now + SYMBOLS_CACHE_TTL_MS }
  return rows
}

/**
 * Каталог по bare-символу (`XAUUSD+`).
 */
export async function fetchBybitfxSymbolMetaMap(
  symbols: string[],
): Promise<Map<string, BybitFxSymbolRow>> {
  const out = new Map<string, BybitFxSymbolRow>()
  if (!isBybitfxAvailable() || symbols.length === 0) {
    return out
  }
  const want = new Set(symbols.map((code) => bybitfxBareSymbol(code).toUpperCase()))
  const list = await fetchBybitfxSymbols()
  for (const row of list) {
    const bare = bybitfxBareSymbol(row.symbol).toUpperCase()
    if (want.has(bare)) {
      out.set(bare, row)
    }
  }
  return out
}

/**
 * Нотионал 1 лота в USD: USD-quote → last × contractSize;
 * USD-base (USDCNH+) → contractSize.
 */
export function calcBybitfxUsdNotionalPerLot(
  last: number | null | undefined,
  meta: Pick<BybitFxSymbolRow, 'contractSize' | 'currency' | 'priceCurrency'> | null | undefined,
): number | null {
  const size =
    meta?.contractSize != null && Number.isFinite(meta.contractSize) && meta.contractSize > 0
      ? meta.contractSize
      : 1
  const priceCcy = (meta?.priceCurrency ?? '').trim().toUpperCase()
  const baseCcy = (meta?.currency ?? '').trim().toUpperCase()
  if (priceCcy && priceCcy !== 'USD' && baseCcy === 'USD') {
    return size
  }
  if (last == null || !(last > 0) || !Number.isFinite(last)) {
    return null
  }
  return last * size
}

/** Поиск по каталогу. */
export async function searchBybitfxSymbols(
  query: string,
): Promise<Array<{ symbol: string; description: string; symbolType: string }>> {
  const needle = query.trim().toUpperCase()
  const list = await fetchBybitfxSymbols()
  const rows = list
    .filter((row) => {
      if (!needle) {
        return true
      }
      const symbol = row.symbol.toUpperCase()
      const name = (row.name ?? '').toUpperCase()
      return symbol.includes(needle) || name.includes(needle)
    })
    .slice(0, 80)
    .map((row) => ({
      symbol: normalizeBybitfxTicker(row.symbol),
      description: row.name || row.symbol,
      symbolType: row.symbolType || 'forex',
    }))
  return rows
}

/** Снимок котировок, ключ `BYBITFX:…`. */
export async function fetchBybitfxQuotesMap(
  symbols: string[],
): Promise<Map<string, BybitFxQuote>> {
  const out = new Map<string, BybitFxQuote>()
  if (!isBybitfxAvailable() || symbols.length === 0) {
    return out
  }
  const bare = symbols.map(bybitfxBareSymbol).join(',')
  const rows = await hubGet<
    Array<{
      symbol: string
      bid?: number | null
      ask?: number | null
      last?: number | null
      prevClose?: number | null
      tsMs?: number
    }>
  >(`/quotes?symbols=${encodeURIComponent(bare)}`)
  for (const row of rows) {
    const key = normalizeBybitfxTicker(row.symbol)
    out.set(key, {
      symbol: key,
      bid: row.bid ?? null,
      ask: row.ask ?? null,
      last: row.last ?? null,
      prevClose: row.prevClose ?? null,
      tsMs: row.tsMs ?? Date.now(),
    })
  }
  return out
}

/** История свечей. */
export async function fetchBybitfxCandles(
  symbol: string,
  from: number,
  to: number,
  tf: string,
): Promise<BybitFxBar[]> {
  if (!isBybitfxAvailable()) {
    return []
  }
  const bare = bybitfxBareSymbol(symbol)
  const qs = new URLSearchParams({
    symbol: bare,
    from: String(from),
    to: String(to),
    tf,
  })
  return hubGet<BybitFxBar[]>(`/candles?${qs}`)
}

/** Своп символа. */
export async function fetchBybitfxSymbolSwap(symbol: string): Promise<BybitFxSymbolSwap | null> {
  if (!isBybitfxAvailable()) {
    return null
  }
  const bare = bybitfxBareSymbol(symbol)
  try {
    const row = await hubGet<BybitFxSymbolSwap>(`/symbol?symbol=${encodeURIComponent(bare)}`)
    return {
      ...row,
      contractSize: finiteNumber(row.contractSize) ?? null,
      leverage: finiteNumber(row.leverage) ?? null,
    }
  } catch {
    return null
  }
}

function candleKey(symbol: string, tf: string): string {
  return `${normalizeBybitfxTicker(symbol)}|${canonicalBybitfxTf(tf)}`
}

async function ensureBybitfxWs(): Promise<WebSocket | null> {
  if (!isBybitfxAvailable()) {
    return null
  }
  if (sharedFx.ws && sharedFx.ws.readyState === WebSocket.OPEN) {
    return sharedFx.ws
  }
  if (sharedFx.ready) {
    await sharedFx.ready
    return sharedFx.ws
  }
  sharedFx.ready = (async () => {
    const base = await resolveBybitfxApiBase()
    const url = `${base.replace(/^http/, 'ws')}/ws`
    const ws = new WebSocket(url)
    sharedFx.ws = ws
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve()
      ws.onerror = () => reject(new Error('BybitFX WS'))
    })
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type?: string
          symbol?: string
          tf?: string
          bid?: number | null
          ask?: number | null
          last?: number | null
          prevClose?: number | null
          tsMs?: number
          time?: number
          open?: number
          high?: number
          low?: number
          close?: number
          volume?: number
        }
        if (msg.type === 'quote' && msg.symbol) {
          const ui = normalizeBybitfxTicker(msg.symbol)
          const listeners = sharedFx.quoteListeners.get(ui)
          if (!listeners) {
            return
          }
          const quote: BybitFxQuote = {
            symbol: ui,
            bid: msg.bid ?? null,
            ask: msg.ask ?? null,
            last: msg.last ?? null,
            prevClose: msg.prevClose ?? null,
            tsMs: msg.tsMs ?? Date.now(),
          }
          for (const listener of listeners) {
            listener(quote)
          }
          return
        }
        if (msg.type === 'candle' && msg.symbol && msg.tf && msg.time != null) {
          const key = candleKey(msg.symbol, msg.tf)
          const listeners = sharedFx.candleListeners.get(key)
          if (!listeners) {
            return
          }
          const bar = {
            symbol: normalizeBybitfxTicker(msg.symbol),
            tf: msg.tf,
            time: msg.time,
            open: Number(msg.open),
            high: Number(msg.high),
            low: Number(msg.low),
            close: Number(msg.close),
            volume: Number(msg.volume ?? 0),
          }
          for (const listener of listeners) {
            listener(bar)
          }
        }
      } catch {
        /* ignore */
      }
    }
    ws.onclose = () => {
      sharedFx.ws = null
      sharedFx.ready = null
    }
  })()
  try {
    await sharedFx.ready
  } catch (error) {
    sharedFx.ready = null
    sharedFx.ws = null
    console.warn('BybitFX WS:', error)
    return null
  }
  return sharedFx.ws
}

function sendOp(payload: unknown): void {
  void ensureBybitfxWs().then((ws) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload))
    }
  })
}

/** Live-котировка ноги `BYBITFX:…`. */
export function subscribeBybitfxQuotes(symbol: string, onQuote: QuoteListener): () => void {
  const ui = normalizeBybitfxTicker(symbol)
  let set = sharedFx.quoteListeners.get(ui)
  if (!set) {
    set = new Set()
    sharedFx.quoteListeners.set(ui, set)
  }
  set.add(onQuote)
  sendOp({ op: 'subscribe_quotes', symbols: [bybitfxBareSymbol(ui)] })
  return () => {
    const room = sharedFx.quoteListeners.get(ui)
    if (!room) {
      return
    }
    room.delete(onQuote)
    if (room.size === 0) {
      sharedFx.quoteListeners.delete(ui)
      sendOp({ op: 'unsubscribe_quotes', symbols: [bybitfxBareSymbol(ui)] })
    }
  }
}

/** Live-свечи ноги `BYBITFX:…`. `tf` — секунды Alor / ключ. */
export function subscribeBybitfxCandles(
  symbol: string,
  tf: string,
  onCandle: CandleListener,
): () => void {
  const ui = normalizeBybitfxTicker(symbol)
  const key = candleKey(ui, tf)
  let set = sharedFx.candleListeners.get(key)
  if (!set) {
    set = new Set()
    sharedFx.candleListeners.set(key, set)
  }
  set.add(onCandle)
  sendOp({
    op: 'subscribe_candles',
    symbol: bybitfxBareSymbol(ui),
    tf,
  })
  return () => {
    const room = sharedFx.candleListeners.get(key)
    if (!room) {
      return
    }
    room.delete(onCandle)
    if (room.size === 0) {
      sharedFx.candleListeners.delete(key)
      sendOp({
        op: 'unsubscribe_candles',
        symbol: bybitfxBareSymbol(ui),
        tf,
      })
    }
  }
}
