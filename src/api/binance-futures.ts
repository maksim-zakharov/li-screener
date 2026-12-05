/** Публичный Binance USDT-M fapi. */
const BN_FAPI_PUBLIC = 'https://fapi.binance.com'

/** Dev: vite proxy без CORS/CSP. */
const BN_FAPI_DEV_PROXY = '/binance-fapi'

/**
 * Base URL fapi (DEV → proxy).
 */
export function resolveBinanceFapiUrl(path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`
  if (import.meta.env.DEV) {
    return `${BN_FAPI_DEV_PROXY}${suffix}`
  }
  return `${BN_FAPI_PUBLIC}${suffix}`
}

/**
 * Chart-тикер Binance? (`BINANCE:XAUUSDT`).
 */
export function isBinanceChartTicker(code: string): boolean {
  return /^BINANCE:/i.test(String(code ?? '').trim())
}

/**
 * Символ USDT-M из chart-тикера: `BINANCE:XAUUSDT` → `XAUUSDT`.
 */
export function binanceSymbolFromChartTicker(code: string): string | null {
  const m = /^BINANCE:(.+)$/i.exec(String(code ?? '').trim())
  const symbol = m?.[1]?.trim().toUpperCase()
  return symbol ? symbol : null
}

/** Котировка Binance futures (initial REST). */
export interface BinanceFuturesQuote {
  /** last / mark */
  last: number
  /** prevClose или open 24h */
  prevDay: number | null
}

/**
 * Initial 24hr ticker → last + prev (дальше live через WS markPrice).
 */
export async function fetchBinanceFuturesQuotes(
  symbols: readonly string[],
): Promise<Map<string, BinanceFuturesQuote>> {
  const out = new Map<string, BinanceFuturesQuote>()
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
  if (unique.length === 0) {
    return out
  }

  await Promise.all(
    unique.map(async (symbol) => {
      try {
        const url = `${resolveBinanceFapiUrl('/fapi/v1/ticker/24hr')}?symbol=${encodeURIComponent(symbol)}`
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`Binance 24hr HTTP ${response.status}`)
        }
        const raw = (await response.json()) as Record<string, unknown>
        const last =
          Number(raw.lastPrice) || Number(raw.markPrice) || Number(raw.weightedAvgPrice)
        if (!(last > 0) || !Number.isFinite(last)) {
          return
        }
        const prevClose = Number(raw.prevClosePrice)
        const openPrice = Number(raw.openPrice)
        const priceChange = Number(raw.priceChange)
        let prevDay: number | null = null
        if (Number.isFinite(prevClose) && prevClose > 0) {
          prevDay = prevClose
        } else if (Number.isFinite(openPrice) && openPrice > 0) {
          prevDay = openPrice
        } else if (Number.isFinite(priceChange)) {
          const computed = last - priceChange
          if (computed > 0) {
            prevDay = computed
          }
        }
        out.set(symbol, { last, prevDay })
      } catch (error) {
        console.warn('BN 24hr initial', symbol, error)
      }
    }),
  )
  return out
}

/** Binance kline interval. */
export type BinanceKlineInterval =
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '6h'
  | '8h'
  | '12h'
  | '1d'
  | '3d'
  | '1w'
  | '1M'

/**
 * TV/Alor tf → Binance interval.
 */
export function mapTfToBinanceInterval(tf: string): BinanceKlineInterval | null {
  const key = String(tf).trim()
  const map: Record<string, BinanceKlineInterval> = {
    '60': '1m',
    '180': '3m',
    '300': '5m',
    '900': '15m',
    '1800': '30m',
    '3600': '1h',
    '7200': '2h',
    '14400': '4h',
    '28800': '8h',
    '43200': '12h',
    D: '1d',
    '1D': '1d',
    W: '1w',
    '1W': '1w',
    M: '1M',
    '1M': '1M',
  }
  return map[key] ?? null
}

/** OHLCV Binance (time — unix sec). */
export interface BinanceCandleBar {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/**
 * История klines USDT-M (одна страница, limit ≤1500).
 */
export async function fetchBinanceCandles(opts: {
  /** Символ `XAUUSDT` */
  symbol: string
  /** Interval */
  interval: BinanceKlineInterval
  /** from, unix sec */
  fromSec: number
  /** to, unix sec */
  toSec: number
}): Promise<BinanceCandleBar[]> {
  const symbol = opts.symbol.trim().toUpperCase()
  if (!symbol) {
    return []
  }
  const startTime = Math.max(0, opts.fromSec) * 1000
  const endTime = Math.max(opts.fromSec + 1, opts.toSec) * 1000
  const qs = new URLSearchParams({
    symbol,
    interval: opts.interval,
    startTime: String(startTime),
    endTime: String(endTime),
    limit: '1500',
  })
  const response = await fetch(`${resolveBinanceFapiUrl('/fapi/v1/klines')}?${qs}`)
  if (!response.ok) {
    throw new Error(`Binance klines HTTP ${response.status}`)
  }
  const raw = (await response.json()) as unknown
  if (!Array.isArray(raw)) {
    return []
  }
  const out: BinanceCandleBar[] = []
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) {
      continue
    }
    const tMs = Number(row[0])
    const open = Number(row[1])
    const high = Number(row[2])
    const low = Number(row[3])
    const close = Number(row[4])
    const volume = Number(row[5] ?? 0)
    if (!(tMs > 0) || ![open, high, low, close].every(Number.isFinite)) {
      continue
    }
    out.push({
      time: Math.floor(tMs / 1000),
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    })
  }
  return out.sort((a, b) => a.time - b.time)
}
