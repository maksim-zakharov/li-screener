// @ts-nocheck
/**
 * REST seed истории публичных сделок для footprint-кластеров CEX
 * (аналог Alor alltrades seed на MOEX).
 */
import { asterFuturesService } from '../../api/common/cex/aster-futures.service'
import { binanceFuturesService } from '../../api/common/cex/binance/binance-futures.service'
import { bingxFuturesService } from '../../api/common/cex/bingx/bingx-futures.service'
import { bitgetFuturesService } from '../../api/common/cex/bitget/bitget-futures.service'
import { bybitService } from '../../api/common/cex/bybit/bybit.service'
import { gateFuturesService } from '../../api/common/cex/gate/gate-futures.service'
import { hyperliquidService } from '../../api/common/cex/hyperliquid/hyperliquid.service'
import { kucoinFuturesService } from '../../api/common/cex/kucoin/kucoin-futures.service'
import { mexcFuturesService } from '../../api/common/cex/mexc/mexc.service'
import { okxFuturesService } from '../../api/common/cex/okx/okx-futures.service'
import { ourbitFuturesService } from '../../api/common/cex/ourbit-futures.service'
import { stripCexQuoteDecorators } from '../../api/utils/tickers'
import { parseScreenerCanvasTradesPayload } from '../Screener/screener-canvas-trades'
import {
  KUCOIN_FUTURES_TRADE_HISTORY_LIMIT,
  KUCOIN_SPOT_HISTORIES_LIMIT,
  RECENT_TRADES_LIMIT,
  readTradeId,
  toCompactUsdtPair,
  toUnderscoreUsdtPair,
  tradeCountMaxPages,
  tradesPageFingerprint,
  type PagedTradesPage,
} from './scalping-window-trade-count'
import type { ScalpingOrderbookTrade } from './scalping-orderbook-types'

/** Результат REST seed. */
export interface CryptoOrderbookTradesSeedResult {
  /** Сделки по возрастанию timeMs */
  trades: ScalpingOrderbookTrade[]
  /** Ключи дедупа (id или fingerprint), параллельно trades */
  keys: string[]
}

/**
 * Отпечаток сделки для дедупа REST ↔ live WS.
 */
export function scalpingOrderbookTradeFingerprint(trade: ScalpingOrderbookTrade): string {
  return `${trade.timeMs}|${trade.price}|${trade.qty}|${trade.side}`
}

function unwrapTradeList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  if (raw == null || typeof raw !== 'object') return []
  const o = raw as Record<string, unknown>
  if (Array.isArray(o.data)) return o.data
  if (o.data != null && typeof o.data === 'object') {
    const d = o.data as Record<string, unknown>
    if (Array.isArray(d.list)) return d.list
    if (Array.isArray(d.items)) return d.items
  }
  if (o.result != null && typeof o.result === 'object') {
    const r = o.result as Record<string, unknown>
    if (Array.isArray(r.list)) return r.list
  }
  return []
}

function readTradeTimeMs(rec: Record<string, unknown>): number | null {
  if (rec.create_time_ms != null && rec.create_time_ms !== '') {
    const n =
      typeof rec.create_time_ms === 'string'
        ? Number.parseFloat(rec.create_time_ms)
        : Number(rec.create_time_ms)
    if (Number.isFinite(n) && n > 0) return Math.floor(n)
  }
  for (const k of ['T', 'ts', 'time', 'timestamp', 'createTime'] as const) {
    const raw = rec[k]
    const n = typeof raw === 'string' ? Number.parseFloat(raw) : Number(raw)
    if (!Number.isFinite(n) || n <= 0) continue
    if (n > 1e15) return Math.floor(n / 1e6)
    if (n > 1e12) return Math.floor(n)
    return Math.floor(n * 1000)
  }
  return null
}

function oldestTradeId(raw: unknown): string | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  let oldestId: string | undefined
  let oldestMs: number | null = null
  for (const item of raw) {
    if (item == null || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const t = readTradeTimeMs(rec)
    const id = readTradeId(rec)
    if (t == null || id == null) continue
    if (oldestMs == null || t < oldestMs) {
      oldestMs = t
      oldestId = id
    }
  }
  return oldestId
}

function oldestTradeTimeMs(raw: unknown): number | null {
  if (!Array.isArray(raw) || raw.length === 0) return null
  let oldest: number | null = null
  for (const item of raw) {
    if (item == null || typeof item !== 'object') continue
    const t = readTradeTimeMs(item as Record<string, unknown>)
    if (t == null) continue
    if (oldest == null || t < oldest) oldest = t
  }
  return oldest
}

function readLastTradeTimeMs(raw: unknown): number | null {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const last = raw[raw.length - 1]
  if (last == null || typeof last !== 'object') return null
  return readTradeTimeMs(last as Record<string, unknown>)
}

function mapRawTradesToSeed(
  rawItems: unknown[],
  fromMs: number,
  toMs: number,
): CryptoOrderbookTradesSeedResult {
  const trades: ScalpingOrderbookTrade[] = []
  const keys: string[] = []
  const seen = new Set<string>()
  for (const item of rawItems) {
    const parsed = parseScreenerCanvasTradesPayload(item)
    const trade = parsed[0]
    if (!trade) continue
    if (trade.timeMs < fromMs || trade.timeMs > toMs) continue
    const rec = item != null && typeof item === 'object' ? (item as Record<string, unknown>) : null
    const id = rec ? readTradeId(rec) : null
    const key = id ?? scalpingOrderbookTradeFingerprint(trade)
    if (seen.has(key)) continue
    seen.add(key)
    trades.push({
      timeMs: trade.timeMs,
      price: trade.price,
      qty: trade.qty,
      quoteQty: trade.quoteQty,
      side: trade.side,
    })
    keys.push(key)
  }
  return { trades, keys }
}

/**
 * Листает страницы REST и собирает сделки в `[fromMs, toMs]`.
 */
async function collectTradesFromPages(
  fromMs: number,
  toMs: number,
  pageSize: number,
  fetchPage: (cursor: string | undefined) => Promise<PagedTradesPage>,
  signal?: AbortSignal,
  maxPages: number = tradeCountMaxPages(pageSize),
): Promise<CryptoOrderbookTradesSeedResult> {
  const trades: ScalpingOrderbookTrade[] = []
  const keys: string[] = []
  const seen = new Set<string>()
  let cursor: string | undefined
  let prevFingerprint = ''

  for (let i = 0; i < maxPages; i += 1) {
    if (signal?.aborted) break
    const page = await fetchPage(cursor)
    const items = Array.isArray(page.items) ? page.items : unwrapTradeList(page.items)
    if (items.length === 0) break
    const fingerprint = tradesPageFingerprint(items)
    if (fingerprint && fingerprint === prevFingerprint) break
    prevFingerprint = fingerprint

    const mapped = mapRawTradesToSeed(items, fromMs, toMs)
    for (let j = 0; j < mapped.trades.length; j += 1) {
      const key = mapped.keys[j]!
      if (seen.has(key)) continue
      seen.add(key)
      trades.push(mapped.trades[j]!)
      keys.push(key)
    }

    const oldestMs = oldestTradeTimeMs(items)
    const needMore =
      Boolean(page.nextCursor) &&
      items.length >= pageSize &&
      (oldestMs == null || oldestMs > fromMs)
    if (!needMore) break
    cursor = page.nextCursor
  }

  const order = trades
    .map((t, i) => ({ t, k: keys[i]! }))
    .sort((a, b) => a.t.timeMs - b.t.timeMs)
  return {
    trades: order.map((x) => x.t),
    keys: order.map((x) => x.k),
  }
}

async function seedFromSinglePage(
  raw: unknown,
  fromMs: number,
  toMs: number,
): Promise<CryptoOrderbookTradesSeedResult> {
  const items = unwrapTradeList(raw)
  const mapped = mapRawTradesToSeed(items, fromMs, toMs)
  const order = mapped.trades
    .map((t, i) => ({ t, k: mapped.keys[i]! }))
    .sort((a, b) => a.t.timeMs - b.t.timeMs)
  return {
    trades: order.map((x) => x.t),
    keys: order.map((x) => x.k),
  }
}

/**
 * Загружает историю публичных сделок CEX за окно для seed кластеров.
 * При ошибке / неподдерживаемой бирже — пустой результат (live WS уже подписан).
 */
export async function fetchCryptoOrderbookTradesSeed(params: {
  /** Биржа: BITGET / GATEIO / BYBIT / … */
  exchange: string
  /** spot | futures */
  market: 'spot' | 'futures'
  /** Символ как в стакане (BTCUSDT / BTC_USDT / с суффиксами) */
  symbol: string
  /** Начало окна, ms */
  fromMs: number
  /** Конец окна, ms */
  toMs: number
  /** Отмена */
  signal?: AbortSignal
}): Promise<CryptoOrderbookTradesSeedResult> {
  const empty: CryptoOrderbookTradesSeedResult = { trades: [], keys: [] }
  if (!(params.fromMs > 0) || !(params.toMs > params.fromMs)) return empty
  if (params.signal?.aborted) return empty

  const exchange = params.exchange.trim().toLowerCase()
  const isSpot = params.market === 'spot'
  const bareSymbol = stripCexQuoteDecorators(params.symbol)
  const underscore = toUnderscoreUsdtPair(bareSymbol)
  const compact = toCompactUsdtPair(bareSymbol)
  const fromSec = Math.floor(params.fromMs / 1000)
  const toSec = Math.ceil(params.toMs / 1000)

  try {
    if (exchange === 'gate' || exchange === 'gateio') {
      return isSpot
        ? collectTradesFromPages(
            params.fromMs,
            params.toMs,
            RECENT_TRADES_LIMIT,
            async (cursor) => {
              const page = cursor ? Number(cursor) : 1
              const raw = await gateFuturesService.fetchSpotTrades({
                currencyPair: underscore,
                fromSec,
                toSec,
                page,
                limit: RECENT_TRADES_LIMIT,
              })
              const items = unwrapTradeList(raw)
              return {
                items,
                nextCursor: items.length >= RECENT_TRADES_LIMIT ? String(page + 1) : undefined,
              }
            },
            params.signal,
          )
        : collectTradesFromPages(
            params.fromMs,
            params.toMs,
            RECENT_TRADES_LIMIT,
            async (cursor) => {
              const page = cursor ? Number(cursor) : 1
              const raw = await gateFuturesService.fetchFuturesUsdtTrades({
                contract: underscore,
                fromSec,
                toSec,
                page,
                limit: RECENT_TRADES_LIMIT,
              })
              const items = unwrapTradeList(raw)
              return {
                items,
                nextCursor: items.length >= RECENT_TRADES_LIMIT ? String(page + 1) : undefined,
              }
            },
            params.signal,
          )
    }

    if (exchange === 'bitget') {
      const pageSize = 100
      return collectTradesFromPages(
        params.fromMs,
        params.toMs,
        pageSize,
        async (cursor) => {
          const raw = await bitgetFuturesService.fetchFillsHistory({
            isSpot,
            symbol: compact,
            startTimeMs: params.fromMs,
            endTimeMs: params.toMs,
            limit: pageSize,
            idLessThan: cursor,
          })
          const items = unwrapTradeList(raw)
          return { items, nextCursor: items.length >= pageSize ? oldestTradeId(items) : undefined }
        },
        params.signal,
      )
    }

    if (exchange === 'binance') {
      return collectTradesFromPages(
        params.fromMs,
        params.toMs,
        RECENT_TRADES_LIMIT,
        async (cursor) => {
          const startMs = Number(cursor ?? params.fromMs)
          const raw = isSpot
            ? await binanceFuturesService.fetchSpotAggTrades({
                symbol: compact,
                startTimeMs: startMs,
                endTimeMs: params.toMs,
                limit: RECENT_TRADES_LIMIT,
              })
            : await binanceFuturesService.fetchFuturesAggTrades({
                symbol: compact,
                startTimeMs: startMs,
                endTimeMs: params.toMs,
                limit: RECENT_TRADES_LIMIT,
              })
          const items = unwrapTradeList(raw)
          const lastMs = readLastTradeTimeMs(items)
          return {
            items,
            nextCursor:
              items.length >= RECENT_TRADES_LIMIT && lastMs != null && lastMs < params.toMs
                ? String(lastMs + 1)
                : undefined,
          }
        },
        params.signal,
      )
    }

    if (exchange === 'aster') {
      return collectTradesFromPages(
        params.fromMs,
        params.toMs,
        RECENT_TRADES_LIMIT,
        async (cursor) => {
          const startMs = Number(cursor ?? params.fromMs)
          const raw = isSpot
            ? await asterFuturesService.fetchSpotAggTrades({
                symbol: compact,
                startTimeMs: startMs,
                endTimeMs: params.toMs,
                limit: RECENT_TRADES_LIMIT,
              })
            : await asterFuturesService.fetchFuturesAggTrades({
                symbol: compact,
                startTimeMs: startMs,
                endTimeMs: params.toMs,
                limit: RECENT_TRADES_LIMIT,
              })
          const items = unwrapTradeList(raw)
          const lastMs = readLastTradeTimeMs(items)
          return {
            items,
            nextCursor:
              items.length >= RECENT_TRADES_LIMIT && lastMs != null && lastMs < params.toMs
                ? String(lastMs + 1)
                : undefined,
          }
        },
        params.signal,
      )
    }

    if (exchange === 'mexc') {
      if (isSpot) {
        return collectTradesFromPages(
          params.fromMs,
          params.toMs,
          RECENT_TRADES_LIMIT,
          async (cursor) => {
            const startMs = Number(cursor ?? params.fromMs)
            const raw = await mexcFuturesService.fetchSpotAggTrades({
              symbol: compact,
              startTimeMs: startMs,
              endTimeMs: params.toMs,
              limit: RECENT_TRADES_LIMIT,
            })
            const items = unwrapTradeList(raw)
            const lastMs = readLastTradeTimeMs(items)
            return {
              items,
              nextCursor:
                items.length >= RECENT_TRADES_LIMIT && lastMs != null && lastMs < params.toMs
                  ? String(lastMs + 1)
                  : undefined,
            }
          },
          params.signal,
        )
      }
      const raw = await mexcFuturesService.fetchContractDeals({
        symbol: underscore,
        limit: RECENT_TRADES_LIMIT,
      })
      return seedFromSinglePage((raw as { data?: unknown })?.data ?? raw, params.fromMs, params.toMs)
    }

    if (exchange === 'ourbit') {
      if (!isSpot) return empty
      return collectTradesFromPages(
        params.fromMs,
        params.toMs,
        RECENT_TRADES_LIMIT,
        async (cursor) => {
          const startMs = Number(cursor ?? params.fromMs)
          const raw = await ourbitFuturesService.fetchSpotAggTrades({
            symbol: compact,
            startTimeMs: startMs,
            endTimeMs: params.toMs,
            limit: RECENT_TRADES_LIMIT,
          })
          const items = unwrapTradeList(raw)
          const lastMs = readLastTradeTimeMs(items)
          return {
            items,
            nextCursor:
              items.length >= RECENT_TRADES_LIMIT && lastMs != null && lastMs < params.toMs
                ? String(lastMs + 1)
                : undefined,
          }
        },
        params.signal,
      )
    }

    if (exchange === 'okx') {
      const instId = isSpot
        ? underscore.replace('_', '-')
        : `${underscore.replace('_', '-')}-SWAP`
      const pageSize = 100
      return collectTradesFromPages(
        params.fromMs,
        params.toMs,
        pageSize,
        async (cursor) => {
          const raw = await okxFuturesService.fetchMarketHistoryTrades({
            instId,
            limit: pageSize,
            after: cursor,
          })
          const items = unwrapTradeList(raw)
          return { items, nextCursor: items.length >= pageSize ? oldestTradeId(items) : undefined }
        },
        params.signal,
      )
    }

    if (exchange === 'bybit') {
      const raw = await bybitService.fetchRecentTrades({
        category: isSpot ? 'spot' : 'linear',
        symbol: compact,
        limit: RECENT_TRADES_LIMIT,
      })
      const list = (raw as { result?: { list?: unknown } })?.result?.list
      return seedFromSinglePage(list, params.fromMs, params.toMs)
    }

    if (exchange === 'hyperliquid') {
      if (isSpot) return empty
      const raw = await hyperliquidService.fetchRecentTrades(params.symbol)
      return seedFromSinglePage(raw, params.fromMs, params.toMs)
    }

    if (exchange === 'kucoin') {
      if (isSpot) {
        const raw = await kucoinFuturesService.fetchSpotMarketHistories(params.symbol)
        const data = unwrapTradeList((raw as { data?: unknown })?.data ?? raw).slice(
          0,
          KUCOIN_SPOT_HISTORIES_LIMIT,
        )
        return seedFromSinglePage(data, params.fromMs, params.toMs)
      }
      const raw = await kucoinFuturesService.fetchFuturesTradeHistory(params.symbol)
      const data = unwrapTradeList((raw as { data?: unknown })?.data ?? raw).slice(
        0,
        KUCOIN_FUTURES_TRADE_HISTORY_LIMIT,
      )
      return seedFromSinglePage(data, params.fromMs, params.toMs)
    }

    if (exchange === 'bingx') {
      if (isSpot) {
        const raw = await bingxFuturesService.fetchSpotMarketTrades({
          symbol: compact,
          limit: RECENT_TRADES_LIMIT,
        })
        const data = (raw as { data?: unknown })?.data
        return seedFromSinglePage(
          Array.isArray(data) ? data : (data as { data?: unknown })?.data,
          params.fromMs,
          params.toMs,
        )
      }
      const raw = await bingxFuturesService.fetchSwapQuoteTrades({
        symbol: compact,
        limit: RECENT_TRADES_LIMIT,
      })
      return seedFromSinglePage((raw as { data?: unknown })?.data, params.fromMs, params.toMs)
    }

    return empty
  } catch {
    return empty
  }
}
