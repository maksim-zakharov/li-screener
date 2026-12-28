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

/** Фандинг и макс. плечо Binance USDT-M. */
export interface BinancePerpMeta {
  /** lastFundingRate (доля за интервал) */
  fundingRate: number | null
  /** fundingIntervalHours (из fundingInfo, иначе 8) */
  fundingIntervalHours: number | null
  /** Макс. плечо (leverageFilter / bracket), если биржа отдала */
  maxLeverage: number | null
  /** Mark price (USDT) */
  markPrice: number | null
}

/**
 * Фандинг (premiumIndex), период (fundingInfo) и maxLeverage (exchangeInfo.leverageFilter).
 */
export async function fetchBinancePerpMeta(
  symbols: readonly string[],
): Promise<Map<string, BinancePerpMeta>> {
  const out = new Map<string, BinancePerpMeta>()
  const unique = [
    ...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)),
  ]
  if (unique.length === 0) {
    return out
  }
  const want = new Set(unique)

  const [premiumBySymbol, intervalBySymbol, leverageBySymbol] =
    await Promise.all([
      fetchBinancePremiumIndex(unique),
      fetchBinanceFundingIntervalHours(),
      fetchBinanceMaxLeverageBySymbol(want),
    ])

  for (const symbol of unique) {
    const premium = premiumBySymbol.get(symbol)
    const fundingRate = premium?.fundingRate ?? null
    const intervalRaw = intervalBySymbol.get(symbol)
    const fundingIntervalHours =
      intervalRaw != null && Number.isFinite(intervalRaw) && intervalRaw > 0
        ? intervalRaw
        : fundingRate != null
          ? 8
          : null
    out.set(symbol, {
      fundingRate,
      fundingIntervalHours,
      maxLeverage: leverageBySymbol.get(symbol) ?? null,
      markPrice: premium?.markPrice ?? null,
    })
  }
  return out
}

/** lastFundingRate + markPrice из premiumIndex. */
async function fetchBinancePremiumIndex(
  symbols: readonly string[],
): Promise<Map<string, { fundingRate: number | null; markPrice: number | null }>> {
  const out = new Map<string, { fundingRate: number | null; markPrice: number | null }>()
  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        const url = `${resolveBinanceFapiUrl('/fapi/v1/premiumIndex')}?symbol=${encodeURIComponent(symbol)}`
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`Binance premiumIndex HTTP ${response.status}`)
        }
        const raw = (await response.json()) as Record<string, unknown>
        const rate = Number(raw.lastFundingRate)
        const mark = Number(raw.markPrice)
        out.set(symbol, {
          fundingRate: Number.isFinite(rate) ? rate : null,
          markPrice: Number.isFinite(mark) && mark > 0 ? mark : null,
        })
      } catch (error) {
        console.warn('BN premiumIndex', symbol, error)
      }
    }),
  )
  return out
}

/**
 * fundingIntervalHours по всем символам (кэш ответа fundingInfo).
 */
async function fetchBinanceFundingIntervalHours(): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  try {
    const response = await fetch(resolveBinanceFapiUrl('/fapi/v1/fundingInfo'))
    if (!response.ok) {
      throw new Error(`Binance fundingInfo HTTP ${response.status}`)
    }
    const raw = (await response.json()) as unknown
    if (!Array.isArray(raw)) {
      return out
    }
    for (const row of raw) {
      if (!row || typeof row !== 'object') {
        continue
      }
      const r = row as Record<string, unknown>
      const symbol = String(r.symbol ?? '')
        .trim()
        .toUpperCase()
      const hours = Number(r.fundingIntervalHours)
      if (symbol && Number.isFinite(hours) && hours > 0) {
        out.set(symbol, hours)
      }
    }
  } catch (error) {
    console.warn('BN fundingInfo', error)
  }
  return out
}

/**
 * maxLeverage из exchangeInfo.leverageFilter (если биржа отдаёт поле).
 */
async function fetchBinanceMaxLeverageBySymbol(
  want: ReadonlySet<string>,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (want.size === 0) {
    return out
  }
  try {
    const response = await fetch(resolveBinanceFapiUrl('/fapi/v1/exchangeInfo'))
    if (!response.ok) {
      throw new Error(`Binance exchangeInfo HTTP ${response.status}`)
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
    console.warn('BN exchangeInfo leverage', error)
  }

  // Fallback: leverageBracket без подписи иногда доступен.
  const missing = [...want].filter((symbol) => !out.has(symbol))
  if (missing.length > 0) {
    await Promise.all(
      missing.map(async (symbol) => {
        try {
          const url = `${resolveBinanceFapiUrl('/fapi/v1/leverageBracket')}?symbol=${encodeURIComponent(symbol)}`
          const response = await fetch(url)
          if (!response.ok) {
            return
          }
          const raw = (await response.json()) as unknown
          const rows = Array.isArray(raw) ? raw : [raw]
          for (const row of rows) {
            if (!row || typeof row !== 'object') {
              continue
            }
            const brackets = (
              row as { brackets?: Array<{ initialLeverage?: number }> }
            ).brackets
            if (!Array.isArray(brackets) || brackets.length === 0) {
              continue
            }
            const maxLev = Number(brackets[0]?.initialLeverage)
            if (Number.isFinite(maxLev) && maxLev > 0) {
              out.set(symbol, maxLev)
            }
          }
        } catch {
          /* публично часто 401 — ок */
        }
      }),
    )
  }

  // Публичный FAPI не отдаёт maxLeverage без ключа — TradeFi fallback по листингу.
  for (const symbol of want) {
    if (out.has(symbol)) {
      continue
    }
    const fallback = BN_TRADEFI_MAX_LEVERAGE_FALLBACK[symbol]
    if (fallback != null) {
      out.set(symbol, fallback)
    }
  }
  return out
}

/**
 * Fallback max leverage TradeFi USDT-M (публичный bracket требует API-key).
 * Источник: анонсы Binance listing; при появлении leverageFilter в exchangeInfo — не используется.
 */
const BN_TRADEFI_MAX_LEVERAGE_FALLBACK: Record<string, number> = {
  XAUUSDT: 100,
  XAGUSDT: 100,
  XPTUSDT: 50,
  XPDUSDT: 50,
  BZUSDT: 50,
  NATGASUSDT: 50,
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

/** Элемент Symbol Search Binance USDT-M. */
export interface BinanceSymbolSearchItem {
  /** Chart-тикер `BINANCE:BTCUSDT` */
  symbol: string
  /** Описание */
  description: string
}

let cachedExchangeSymbols: BinanceSymbolSearchItem[] | null = null

/**
 * Полный список USDT-M Binance из кэша exchangeInfo.
 */
export async function listBinanceSymbols(): Promise<BinanceSymbolSearchItem[]> {
  if (!cachedExchangeSymbols) {
    try {
      const response = await fetch(resolveBinanceFapiUrl('/fapi/v1/exchangeInfo'))
      if (!response.ok) {
        throw new Error(`Binance exchangeInfo HTTP ${response.status}`)
      }
      const raw = (await response.json()) as {
        symbols?: Array<{ symbol?: string; status?: string; quoteAsset?: string }>
      }
      cachedExchangeSymbols = (raw.symbols ?? [])
        .filter((row) => {
          const symbol = String(row.symbol ?? '').toUpperCase()
          const status = String(row.status ?? '').toUpperCase()
          const quote = String(row.quoteAsset ?? '').toUpperCase()
          return quote === 'USDT' && symbol.endsWith('USDT') && (!status || status === 'TRADING')
        })
        .map((row) => {
          const symbol = String(row.symbol ?? '')
            .trim()
            .toUpperCase()
          return {
            symbol: `BINANCE:${symbol}`,
            description: `${symbol} · Binance USDT-M`,
          }
        })
        .sort((a, b) => a.symbol.localeCompare(b.symbol))
    } catch (error) {
      console.warn('Binance Symbol Search:', error)
      cachedExchangeSymbols = []
    }
  }
  return cachedExchangeSymbols
}

/**
 * Symbol Search по exchangeInfo (кэш списка USDT-M).
 */
export async function searchBinanceSymbols(query: string): Promise<BinanceSymbolSearchItem[]> {
  const needle = query.trim().toUpperCase().replace(/^BINANCE:/, '')
  const all = await listBinanceSymbols()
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
