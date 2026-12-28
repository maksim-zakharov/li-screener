/** Публичный Aster USDT-M fapi (Binance-совместимый). */
const ASTER_FAPI_PUBLIC = 'https://fapi.asterdex.com'

/** Dev: vite proxy без CORS. */
const ASTER_FAPI_DEV_PROXY = '/aster-fapi'

/**
 * Base URL fapi (DEV → proxy).
 */
export function resolveAsterFapiUrl(path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`
  if (import.meta.env.DEV) {
    return `${ASTER_FAPI_DEV_PROXY}${suffix}`
  }
  return `${ASTER_FAPI_PUBLIC}${suffix}`
}

/**
 * Chart-тикер Aster? (`ASTER:XAUUSDT`).
 */
export function isAsterChartTicker(code: string): boolean {
  return /^ASTER:/i.test(String(code ?? '').trim())
}

/**
 * Символ USDT-M: `ASTER:XAUUSDT` → `XAUUSDT`.
 */
export function asterSymbolFromChartTicker(code: string): string | null {
  const m = /^ASTER:(.+)$/i.exec(String(code ?? '').trim())
  const symbol = m?.[1]?.trim().toUpperCase()
  return symbol ? symbol : null
}

/** Котировка Aster futures (initial REST). */
export interface AsterFuturesQuote {
  /** last / mark */
  last: number
  /** prevClose или open 24h */
  prevDay: number | null
}

/** Фандинг и макс. плечо Aster. */
export interface AsterPerpMeta {
  /** lastFundingRate (доля за интервал) */
  fundingRate: number | null
  /** fundingIntervalHours (иначе 8) */
  fundingIntervalHours: number | null
  /** Макс. плечо */
  maxLeverage: number | null
  /** Mark price */
  markPrice: number | null
}

/** Элемент Symbol Search. */
export interface AsterSymbolSearchItem {
  /** `ASTER:XAUUSDT` */
  symbol: string
  /** Описание */
  description: string
}

const TRADEFI_MAX_LEVERAGE_FALLBACK: Record<string, number> = {
  XAUUSDT: 100,
  XAGUSDT: 100,
  XPTUSDT: 50,
  XPDUSDT: 50,
  BZUSDT: 50,
  NATGASUSDT: 50,
}

/**
 * Фандинг + maxLeverage.
 */
export async function fetchAsterPerpMeta(
  symbols: readonly string[],
): Promise<Map<string, AsterPerpMeta>> {
  const out = new Map<string, AsterPerpMeta>()
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
  if (unique.length === 0) {
    return out
  }
  const want = new Set(unique)
  const [premiumBySymbol, leverageBySymbol] = await Promise.all([
    fetchAsterPremiumIndex(unique),
    fetchAsterMaxLeverageBySymbol(want),
  ])
  for (const symbol of unique) {
    const premium = premiumBySymbol.get(symbol)
    const fundingRate = premium?.fundingRate ?? null
    out.set(symbol, {
      fundingRate,
      fundingIntervalHours: fundingRate != null ? 8 : null,
      maxLeverage: leverageBySymbol.get(symbol) ?? null,
      markPrice: premium?.markPrice ?? null,
    })
  }
  return out
}

async function fetchAsterPremiumIndex(
  symbols: readonly string[],
): Promise<Map<string, { fundingRate: number | null; markPrice: number | null }>> {
  const out = new Map<string, { fundingRate: number | null; markPrice: number | null }>()
  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        const url = `${resolveAsterFapiUrl('/fapi/v1/premiumIndex')}?symbol=${encodeURIComponent(symbol)}`
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`Aster premiumIndex HTTP ${response.status}`)
        }
        const raw = (await response.json()) as Record<string, unknown>
        const rate = Number(raw.lastFundingRate)
        const mark = Number(raw.markPrice)
        out.set(symbol, {
          fundingRate: Number.isFinite(rate) ? rate : null,
          markPrice: Number.isFinite(mark) && mark > 0 ? mark : null,
        })
      } catch (error) {
        console.warn('Aster premiumIndex', symbol, error)
      }
    }),
  )
  return out
}

async function fetchAsterMaxLeverageBySymbol(
  want: ReadonlySet<string>,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  try {
    const response = await fetch(resolveAsterFapiUrl('/fapi/v1/exchangeInfo'))
    if (!response.ok) {
      throw new Error(`Aster exchangeInfo HTTP ${response.status}`)
    }
    const raw = (await response.json()) as {
      symbols?: Array<{
        symbol?: string
        leverageFilter?: { maxLeverage?: string | number }
      }>
    }
    for (const row of raw.symbols ?? []) {
      const symbol = String(row.symbol ?? '')
        .trim()
        .toUpperCase()
      if (!symbol || !want.has(symbol)) {
        continue
      }
      const maxLev = Number(row.leverageFilter?.maxLeverage)
      if (Number.isFinite(maxLev) && maxLev > 0) {
        out.set(symbol, maxLev)
      }
    }
  } catch (error) {
    console.warn('Aster exchangeInfo leverage', error)
  }
  for (const symbol of want) {
    if (out.has(symbol)) {
      continue
    }
    const fallback = TRADEFI_MAX_LEVERAGE_FALLBACK[symbol]
    if (fallback != null) {
      out.set(symbol, fallback)
    }
  }
  return out
}

/**
 * Initial 24hr ticker.
 */
export async function fetchAsterFuturesQuotes(
  symbols: readonly string[],
): Promise<Map<string, AsterFuturesQuote>> {
  const out = new Map<string, AsterFuturesQuote>()
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
  if (unique.length === 0) {
    return out
  }
  await Promise.all(
    unique.map(async (symbol) => {
      try {
        const url = `${resolveAsterFapiUrl('/fapi/v1/ticker/24hr')}?symbol=${encodeURIComponent(symbol)}`
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`Aster 24hr HTTP ${response.status}`)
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
        console.warn('Aster 24hr initial', symbol, error)
      }
    }),
  )
  return out
}

/** Aster kline interval (как Binance). */
export type AsterKlineInterval =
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
 * TV/Alor tf → Aster interval.
 */
export function mapTfToAsterInterval(tf: string): AsterKlineInterval | null {
  const key = String(tf).trim()
  const map: Record<string, AsterKlineInterval> = {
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

/** OHLCV (time — unix sec). */
export interface AsterCandleBar {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/**
 * История klines.
 */
export async function fetchAsterCandles(opts: {
  symbol: string
  interval: AsterKlineInterval
  fromSec: number
  toSec: number
}): Promise<AsterCandleBar[]> {
  const symbol = opts.symbol.trim().toUpperCase()
  if (!symbol) {
    return []
  }
  const qs = new URLSearchParams({
    symbol,
    interval: opts.interval,
    startTime: String(Math.max(0, opts.fromSec) * 1000),
    endTime: String(Math.max(opts.fromSec + 1, opts.toSec) * 1000),
    limit: '1500',
  })
  const response = await fetch(`${resolveAsterFapiUrl('/fapi/v1/klines')}?${qs}`)
  if (!response.ok) {
    throw new Error(`Aster klines HTTP ${response.status}`)
  }
  const raw = (await response.json()) as unknown
  if (!Array.isArray(raw)) {
    return []
  }
  const out: AsterCandleBar[] = []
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

let cachedExchangeSymbols: AsterSymbolSearchItem[] | null = null

/**
 * Полный список USDT-M Aster из кэша exchangeInfo.
 */
export async function listAsterSymbols(): Promise<AsterSymbolSearchItem[]> {
  if (!cachedExchangeSymbols) {
    try {
      const response = await fetch(resolveAsterFapiUrl('/fapi/v1/exchangeInfo'))
      if (!response.ok) {
        throw new Error(`Aster exchangeInfo HTTP ${response.status}`)
      }
      const raw = (await response.json()) as {
        symbols?: Array<{ symbol?: string; status?: string; quoteAsset?: string }>
      }
      cachedExchangeSymbols = (raw.symbols ?? [])
        .filter((row) => {
          const symbol = String(row.symbol ?? '').toUpperCase()
          const status = String(row.status ?? '').toUpperCase()
          return symbol.endsWith('USDT') && (!status || status === 'TRADING')
        })
        .map((row) => {
          const symbol = String(row.symbol ?? '')
            .trim()
            .toUpperCase()
          return {
            symbol: `ASTER:${symbol}`,
            description: `${symbol} · Aster USDT-M`,
          }
        })
        .sort((a, b) => a.symbol.localeCompare(b.symbol))
    } catch (error) {
      console.warn('Aster Symbol Search:', error)
      cachedExchangeSymbols = []
    }
  }
  return cachedExchangeSymbols
}

/**
 * Symbol Search по exchangeInfo (кэш списка).
 */
export async function searchAsterSymbols(query: string): Promise<AsterSymbolSearchItem[]> {
  const needle = query.trim().toUpperCase().replace(/^ASTER:/, '')
  const all = await listAsterSymbols()
  if (!needle) {
    return all.slice(0, 100)
  }
  return all
    .filter(
      (item) =>
        item.symbol.includes(needle) || item.description.toUpperCase().includes(needle),
    )
    .slice(0, 100)
}
