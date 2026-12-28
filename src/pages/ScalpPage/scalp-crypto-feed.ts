import { subscribeAsterOrderbook, subscribeAsterTrades } from '@/api/aster-futures-ws-hub'
import { resolveBinanceFapiUrl } from '@/api/binance-futures'
import { resolveBybitApiUrl } from '@/api/bybit-futures'
import { subscribeEdgexOrderbook, subscribeEdgexTrades } from '@/api/edgex-ws-hub'
import { resolveGateApiUrl } from '@/api/gate-futures'
import { subscribeHyperliquidOrderbook, subscribeHyperliquidTrades } from '@/api/hyperliquid-ws-hub'
import type { ScalpingOrderbookBook, ScalpingOrderbookTrade } from '@/pages/Scalping/scalping-orderbook-types'
import { parseScalpCryptoTicker, type ScalpCryptoTicker } from '@/pages/ScalpPage/scalp-crypto'

const BOOK_POLL_MS = 400
const TAPE_POLL_MS = 800

type BookHandler = (book: ScalpingOrderbookBook) => void
type TradeHandler = (trades: ScalpingOrderbookTrade[]) => void

/**
 * Live-стакан крипто-тикера скальпа.
 */
export function subscribeScalpCryptoOrderbook(symbol: string, onBook: BookHandler): () => void {
  const parsed = parseScalpCryptoTicker(symbol)
  if (!parsed) return () => undefined

  if (parsed.venue === 'aster') {
    return subscribeAsterOrderbook(parsed.quoteSymbol, (book) => onBook(normalizeBook(book)))
  }
  if (parsed.venue === 'edgex') {
    return subscribeEdgexOrderbook(parsed.quoteSymbol, (book) => onBook(normalizeBook(book)))
  }
  if (parsed.venue === 'hyperliquid') {
    return subscribeHyperliquidOrderbook(parsed.quoteSymbol, (book) => onBook(normalizeBook(book)))
  }

  return startPoll(BOOK_POLL_MS, async (signal) => {
    const book = await fetchCexOrderbook(parsed, signal)
    if (book) onBook(book)
  })
}

/**
 * Лента сделок крипто-тикера скальпа.
 */
export function subscribeScalpCryptoTrades(symbol: string, onTrades: TradeHandler): () => void {
  const parsed = parseScalpCryptoTicker(symbol)
  if (!parsed) return () => undefined

  if (parsed.venue === 'aster') {
    return subscribeAsterTrades(parsed.quoteSymbol, (trades) => onTrades(trades.map(mapWsTrade)))
  }
  if (parsed.venue === 'edgex') {
    return subscribeEdgexTrades(parsed.quoteSymbol, (trades) => onTrades(trades.map(mapWsTrade)))
  }
  if (parsed.venue === 'hyperliquid') {
    return subscribeHyperliquidTrades(parsed.quoteSymbol, (trades) => onTrades(trades.map(mapWsTrade)))
  }

  return startPoll(TAPE_POLL_MS, async (signal) => {
    const trades = await fetchCexTrades(parsed, signal)
    if (trades.length > 0) onTrades(trades)
  })
}

/**
 * Шаг цены по знакам уровней, без ложного микрошага из float.
 */
export function inferScalpCryptoPriceTick(book: ScalpingOrderbookBook | null): number | null {
  if (!book) return null
  let maxDec = 0
  let seen = false
  for (const row of [...book.bids, ...book.asks]) {
    if (!(Number.isFinite(row.price) && row.price > 0)) continue
    seen = true
    maxDec = Math.max(maxDec, countPriceDecimals(row.price))
  }
  if (!seen) return null
  const tick = Number((10 ** -maxDec).toFixed(Math.min(10, maxDec)))
  return Number.isFinite(tick) && tick > 0 ? tick : null
}

function countPriceDecimals(price: number): number {
  const text = String(Number(price.toFixed(10)))
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

function startPoll(intervalMs: number, tick: (signal: AbortSignal) => Promise<void>): () => void {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | null = null

  const run = () => {
    void tick(abort.signal)
      .catch(() => undefined)
      .finally(() => {
        if (abort.signal.aborted) return
        timer = setTimeout(run, intervalMs)
      })
  }
  run()

  return () => {
    abort.abort()
    if (timer != null) clearTimeout(timer)
  }
}

async function fetchCexOrderbook(
  parsed: ScalpCryptoTicker,
  signal: AbortSignal,
): Promise<ScalpingOrderbookBook | null> {
  if (parsed.venue === 'binance') {
    const url = `${resolveBinanceFapiUrl('/fapi/v1/depth')}?symbol=${encodeURIComponent(parsed.quoteSymbol)}&limit=20`
    const raw = (await fetchJson(url, signal)) as { bids?: unknown; asks?: unknown } | null
    if (!raw) return null
    return normalizeBook({ bids: parsePairLevels(raw.bids), asks: parsePairLevels(raw.asks) })
  }
  if (parsed.venue === 'bybit') {
    const qs = new URLSearchParams({ category: 'linear', symbol: parsed.quoteSymbol, limit: '25' })
    const raw = (await fetchJson(`${resolveBybitApiUrl('/v5/market/orderbook')}?${qs}`, signal)) as {
      result?: { b?: unknown; a?: unknown }
    } | null
    if (!raw?.result) return null
    return normalizeBook({ bids: parsePairLevels(raw.result.b), asks: parsePairLevels(raw.result.a) })
  }
  if (parsed.venue === 'gate') {
    const qs = new URLSearchParams({ contract: parsed.quoteSymbol, limit: '20' })
    const raw = (await fetchJson(`${resolveGateApiUrl('/api/v4/futures/usdt/order_book')}?${qs}`, signal)) as {
      bids?: unknown
      asks?: unknown
    } | null
    if (!raw) return null
    return normalizeBook({ bids: parseGateLevels(raw.bids), asks: parseGateLevels(raw.asks) })
  }
  return null
}

async function fetchCexTrades(parsed: ScalpCryptoTicker, signal: AbortSignal): Promise<ScalpingOrderbookTrade[]> {
  if (parsed.venue === 'binance') {
    const url = `${resolveBinanceFapiUrl('/fapi/v1/trades')}?symbol=${encodeURIComponent(parsed.quoteSymbol)}&limit=40`
    const raw = (await fetchJson(url, signal)) as unknown
    if (!Array.isArray(raw)) return []
    return raw.map(mapBinanceTrade).filter((row): row is ScalpingOrderbookTrade => row != null)
  }
  if (parsed.venue === 'bybit') {
    const qs = new URLSearchParams({ category: 'linear', symbol: parsed.quoteSymbol, limit: '40' })
    const raw = (await fetchJson(`${resolveBybitApiUrl('/v5/market/recent-trade')}?${qs}`, signal)) as {
      result?: { list?: unknown }
    } | null
    const list = Array.isArray(raw?.result?.list) ? raw.result.list : []
    return list.map(mapBybitTrade).filter((row): row is ScalpingOrderbookTrade => row != null)
  }
  if (parsed.venue === 'gate') {
    const qs = new URLSearchParams({ contract: parsed.quoteSymbol, limit: '40' })
    const raw = (await fetchJson(`${resolveGateApiUrl('/api/v4/futures/usdt/trades')}?${qs}`, signal)) as unknown
    if (!Array.isArray(raw)) return []
    return raw.map(mapGateTrade).filter((row): row is ScalpingOrderbookTrade => row != null)
  }
  return []
}

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal })
  if (!response.ok) return null
  return response.json() as Promise<unknown>
}

function normalizeBook(book: {
  bids: ReadonlyArray<{ price: number; qty: number }>
  asks: ReadonlyArray<{ price: number; qty: number }>
}): ScalpingOrderbookBook {
  return {
    bids: book.bids
      .map((row) => ({ price: roundFeedNumber(row.price), qty: roundFeedNumber(row.qty) }))
      .filter(isValidLevel)
      .sort((a, b) => b.price - a.price),
    asks: book.asks
      .map((row) => ({ price: roundFeedNumber(row.price), qty: roundFeedNumber(row.qty) }))
      .filter(isValidLevel)
      .sort((a, b) => a.price - b.price),
  }
}

function isValidLevel(row: { price: number; qty: number }): boolean {
  return Number.isFinite(row.price) && Number.isFinite(row.qty) && row.price > 0 && row.qty > 0
}

function parsePairLevels(raw: unknown): Array<{ price: number; qty: number }> {
  if (!Array.isArray(raw)) return []
  const out: Array<{ price: number; qty: number }> = []
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 2) continue
    const price = Number(row[0])
    const qty = Number(row[1])
    if (Number.isFinite(price) && Number.isFinite(qty)) {
      out.push({ price: roundFeedNumber(price), qty: roundFeedNumber(qty) })
    }
  }
  return out
}

function roundFeedNumber(value: number): number {
  return Number(value.toFixed(10))
}

function parseGateLevels(raw: unknown): Array<{ price: number; qty: number }> {
  if (!Array.isArray(raw)) return []
  const out: Array<{ price: number; qty: number }> = []
  for (const row of raw) {
    if (Array.isArray(row) && row.length >= 2) {
      out.push({ price: Number(row[0]), qty: Number(row[1]) })
      continue
    }
    if (!row || typeof row !== 'object') continue
    const rec = row as { p?: unknown; s?: unknown; price?: unknown; size?: unknown }
    out.push({
      price: Number(rec.p ?? rec.price),
      qty: Math.abs(Number(rec.s ?? rec.size)),
    })
  }
  return out
}

function mapWsTrade(trade: {
  timeMs: number
  price: number
  qty: number
  side: 'buy' | 'sell'
}): ScalpingOrderbookTrade {
  return {
    timeMs: trade.timeMs,
    price: trade.price,
    qty: trade.qty,
    quoteQty: trade.price * trade.qty,
    side: trade.side,
  }
}

function mapBinanceTrade(raw: unknown): ScalpingOrderbookTrade | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as { price?: unknown; qty?: unknown; time?: unknown; isBuyerMaker?: unknown }
  const price = Number(row.price)
  const qty = Number(row.qty)
  const timeMs = Number(row.time)
  if (!(price > 0) || !(qty > 0) || !Number.isFinite(timeMs)) return null
  return {
    timeMs,
    price,
    qty,
    quoteQty: price * qty,
    side: row.isBuyerMaker === true ? 'sell' : 'buy',
  }
}

function mapBybitTrade(raw: unknown): ScalpingOrderbookTrade | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as { price?: unknown; size?: unknown; time?: unknown; side?: unknown }
  const price = Number(row.price)
  const qty = Number(row.size)
  const timeMs = Number(row.time)
  if (!(price > 0) || !(qty > 0) || !Number.isFinite(timeMs)) return null
  const sideRaw = String(row.side ?? '').toLowerCase()
  return {
    timeMs,
    price,
    qty,
    quoteQty: price * qty,
    side: sideRaw === 'sell' ? 'sell' : 'buy',
  }
}

function mapGateTrade(raw: unknown): ScalpingOrderbookTrade | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as { price?: unknown; size?: unknown; create_time_ms?: unknown; create_time?: unknown }
  const price = Number(row.price)
  const size = Number(row.size)
  const qty = Math.abs(size)
  const timeMs = Number(row.create_time_ms ?? Number(row.create_time) * 1000)
  if (!(price > 0) || !(qty > 0) || !Number.isFinite(timeMs)) return null
  return {
    timeMs,
    price,
    qty,
    quoteQty: price * qty,
    side: size < 0 ? 'sell' : 'buy',
  }
}
