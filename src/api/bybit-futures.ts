/** Публичный Bybit v5. */
const BYBIT_PUBLIC = 'https://api.bybit.com'

/** Dev: vite proxy. */
const BYBIT_DEV_PROXY = '/bybit-v5'

/**
 * Base URL Bybit (DEV → proxy).
 */
export function resolveBybitApiUrl(path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`
  if (import.meta.env.DEV) {
    return `${BYBIT_DEV_PROXY}${suffix}`
  }
  return `${BYBIT_PUBLIC}${suffix}`
}

/**
 * Chart-тикер Bybit? (`BYBIT:XAUUSDT`).
 */
export function isBybitChartTicker(code: string): boolean {
  return /^BYBIT:/i.test(String(code ?? '').trim())
}

/**
 * Символ linear: `BYBIT:XAUUSDT` → `XAUUSDT`.
 */
export function bybitSymbolFromChartTicker(code: string): string | null {
  const m = /^BYBIT:(.+)$/i.exec(String(code ?? '').trim())
  const symbol = m?.[1]?.trim().toUpperCase()
  return symbol ? symbol : null
}

/** Котировка Bybit linear. */
export interface BybitFuturesQuote {
  /** last / mark */
  last: number
  /** prevPrice24h */
  prevDay: number | null
}

/** Фандинг / плечо. */
export interface BybitPerpMeta {
  /** fundingRate (доля) */
  fundingRate: number | null
  /** Часы интервала (обычно 8 / 4 / 1) */
  fundingIntervalHours: number | null
  /** maxLeverage */
  maxLeverage: number | null
  /** Mark price (USDT) для оценки платежа */
  markPrice: number | null
}

/** Symbol Search. */
export interface BybitSymbolSearchItem {
  /** `BYBIT:XAUUSDT` */
  symbol: string
  /** Описание */
  description: string
}

const TRADEFI_MAX_LEVERAGE_FALLBACK: Record<string, number> = {
  XAUUSDT: 100,
  XAGUSDT: 100,
  XPTUSDT: 50,
  XPDUSDT: 50,
  EURUSDUSDT: 100,
  BZUSDT: 50,
  NATGASUSDT: 50,
}

/**
 * Фандинг + maxLeverage (tickers + instruments-info).
 */
export async function fetchBybitPerpMeta(
  symbols: readonly string[],
): Promise<Map<string, BybitPerpMeta>> {
  const out = new Map<string, BybitPerpMeta>()
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
  if (unique.length === 0) {
    return out
  }
  await Promise.all(
    unique.map(async (symbol) => {
      try {
        const [tickerRes, infoRes] = await Promise.all([
          fetch(
            `${resolveBybitApiUrl('/v5/market/tickers')}?category=linear&symbol=${encodeURIComponent(symbol)}`,
          ),
          fetch(
            `${resolveBybitApiUrl('/v5/market/instruments-info')}?category=linear&symbol=${encodeURIComponent(symbol)}`,
          ),
        ])
        let fundingRate: number | null = null
        let fundingIntervalHours: number | null = null
        let markPrice: number | null = null
        if (tickerRes.ok) {
          const body = (await tickerRes.json()) as {
            result?: { list?: Array<Record<string, unknown>> }
          }
          const row = body.result?.list?.[0]
          const rate = Number(row?.fundingRate)
          if (Number.isFinite(rate)) {
            fundingRate = rate
          }
          const intervalHour = Number(row?.fundingIntervalHour)
          if (Number.isFinite(intervalHour) && intervalHour > 0) {
            fundingIntervalHours = intervalHour
          }
          const mark = Number(row?.markPrice) || Number(row?.lastPrice)
          if (Number.isFinite(mark) && mark > 0) {
            markPrice = mark
          }
        }
        let maxLeverage: number | null = null
        if (infoRes.ok) {
          const body = (await infoRes.json()) as {
            result?: {
              list?: Array<{
                leverageFilter?: { maxLeverage?: string | number }
                fundingInterval?: number | string
              }>
            }
          }
          const info = body.result?.list?.[0]
          const maxLev = Number(info?.leverageFilter?.maxLeverage)
          if (Number.isFinite(maxLev) && maxLev > 0) {
            maxLeverage = maxLev
          }
          // fundingInterval — минуты
          const intervalMin = Number(info?.fundingInterval)
          if (
            fundingIntervalHours == null &&
            Number.isFinite(intervalMin) &&
            intervalMin > 0
          ) {
            fundingIntervalHours = intervalMin / 60
          }
        }
        if (maxLeverage == null) {
          maxLeverage = TRADEFI_MAX_LEVERAGE_FALLBACK[symbol] ?? null
        }
        if (fundingRate != null && fundingIntervalHours == null) {
          fundingIntervalHours = 8
        }
        out.set(symbol, {
          fundingRate,
          fundingIntervalHours,
          maxLeverage,
          markPrice,
        })
      } catch (error) {
        console.warn('Bybit perp meta', symbol, error)
        out.set(symbol, {
          fundingRate: null,
          fundingIntervalHours: null,
          maxLeverage: TRADEFI_MAX_LEVERAGE_FALLBACK[symbol] ?? null,
          markPrice: null,
        })
      }
    }),
  )
  return out
}

/**
 * Initial tickers linear.
 */
export async function fetchBybitFuturesQuotes(
  symbols: readonly string[],
): Promise<Map<string, BybitFuturesQuote>> {
  const out = new Map<string, BybitFuturesQuote>()
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
  if (unique.length === 0) {
    return out
  }
  await Promise.all(
    unique.map(async (symbol) => {
      try {
        const url = `${resolveBybitApiUrl('/v5/market/tickers')}?category=linear&symbol=${encodeURIComponent(symbol)}`
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`Bybit tickers HTTP ${response.status}`)
        }
        const body = (await response.json()) as {
          retCode?: number
          result?: { list?: Array<Record<string, unknown>> }
        }
        if (body.retCode != null && body.retCode !== 0) {
          throw new Error(`Bybit tickers retCode ${body.retCode}`)
        }
        const row = body.result?.list?.[0]
        if (!row) {
          return
        }
        const last =
          Number(row.lastPrice) || Number(row.markPrice) || Number(row.indexPrice)
        if (!(last > 0) || !Number.isFinite(last)) {
          return
        }
        const prev = Number(row.prevPrice24h)
        out.set(symbol, {
          last,
          prevDay: Number.isFinite(prev) && prev > 0 ? prev : null,
        })
      } catch (error) {
        console.warn('Bybit tickers initial', symbol, error)
      }
    }),
  )
  return out
}

/** Bybit kline interval (минуты числом / D W M). */
export type BybitKlineInterval =
  | '1'
  | '3'
  | '5'
  | '15'
  | '30'
  | '60'
  | '120'
  | '240'
  | '360'
  | '720'
  | 'D'
  | 'W'
  | 'M'

/**
 * TV/Alor tf → Bybit interval.
 */
export function mapTfToBybitInterval(tf: string): BybitKlineInterval | null {
  const key = String(tf).trim()
  const map: Record<string, BybitKlineInterval> = {
    '60': '1',
    '180': '3',
    '300': '5',
    '900': '15',
    '1800': '30',
    '3600': '60',
    '7200': '120',
    '14400': '240',
    '21600': '360',
    '43200': '720',
    D: 'D',
    '1D': 'D',
    W: 'W',
    '1W': 'W',
    M: 'M',
    '1M': 'M',
  }
  return map[key] ?? null
}

/** OHLCV (unix sec). */
export interface BybitCandleBar {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/**
 * TV `PeriodParams.to` exclusive → Bybit `end` (ms), без дубля граничной свечи.
 * Как smartmoney `fetchKlinesPages`: `endMs = oldestMs - 1`.
 */
export function bybitKlineExclusiveEndMs(toSec: number): number {
  return Math.max(0, Math.floor(toSec) * 1000 - 1)
}

/**
 * История kline linear.
 * Пагинация от `end` назад (без `start`) — иначе при start+end Bybit
 * отдаёт хвост окна, а следующий getBars с inclusive end дублирует бар.
 */
export async function fetchBybitCandles(opts: {
  symbol: string
  interval: BybitKlineInterval
  fromSec: number
  toSec: number
}): Promise<BybitCandleBar[]> {
  const symbol = opts.symbol.trim().toUpperCase()
  if (!symbol) {
    return []
  }
  const fromSec = Math.max(0, Math.floor(opts.fromSec))
  const toSec = Math.max(fromSec + 1, Math.floor(opts.toSec))
  const startMsLimit = fromSec * 1000
  let endMs = bybitKlineExclusiveEndMs(toSec)
  const merged = new Map<number, BybitCandleBar>()
  /** Как smartmoney fetchKlinesPages: добираем [from, to) страницами по 1000. */
  const maxPages = 40

  for (let page = 0; page < maxPages; page += 1) {
    if (endMs < startMsLimit) {
      break
    }
    const qs = new URLSearchParams({
      category: 'linear',
      symbol,
      interval: opts.interval,
      end: String(endMs),
      limit: '1000',
    })
    const response = await fetch(`${resolveBybitApiUrl('/v5/market/kline')}?${qs}`)
    if (!response.ok) {
      throw new Error(`Bybit kline HTTP ${response.status}`)
    }
    const body = (await response.json()) as {
      retCode?: number
      result?: { list?: unknown[] }
    }
    if (body.retCode != null && body.retCode !== 0) {
      throw new Error(`Bybit kline retCode ${body.retCode}`)
    }
    const rows = body.result?.list
    if (!Array.isArray(rows) || rows.length === 0) {
      break
    }

    let oldestMs = Number.POSITIVE_INFINITY
    for (const row of rows) {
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
      oldestMs = Math.min(oldestMs, tMs)
      const timeSec = Math.floor(tMs / 1000)
      // TV: [from, to)
      if (timeSec < fromSec || timeSec >= toSec) {
        continue
      }
      merged.set(timeSec, {
        time: timeSec,
        open,
        high,
        low,
        close,
        volume: Number.isFinite(volume) ? volume : 0,
      })
    }

    if (!(oldestMs < Number.POSITIVE_INFINITY)) {
      break
    }
    if (oldestMs <= startMsLimit || rows.length < 1000) {
      break
    }
    endMs = oldestMs - 1
  }

  return Array.from(merged.values()).sort((a, b) => a.time - b.time)
}

let cachedInstruments: BybitSymbolSearchItem[] | null = null

/**
 * Полный список linear USDT Bybit из кэша instruments-info.
 */
export async function listBybitSymbols(): Promise<BybitSymbolSearchItem[]> {
  if (!cachedInstruments) {
    const items: BybitSymbolSearchItem[] = []
    let cursor = ''
    try {
      for (let page = 0; page < 20; page += 1) {
        const qs = new URLSearchParams({
          category: 'linear',
          limit: '1000',
        })
        if (cursor) {
          qs.set('cursor', cursor)
        }
        const response = await fetch(
          `${resolveBybitApiUrl('/v5/market/instruments-info')}?${qs}`,
        )
        if (!response.ok) {
          throw new Error(`Bybit instruments-info HTTP ${response.status}`)
        }
        const body = (await response.json()) as {
          retCode?: number
          result?: {
            nextPageCursor?: string
            list?: Array<{
              symbol?: string
              status?: string
              quoteCoin?: string
            }>
          }
        }
        if (body.retCode != null && body.retCode !== 0) {
          throw new Error(`Bybit instruments-info retCode ${body.retCode}`)
        }
        for (const row of body.result?.list ?? []) {
          const symbol = String(row.symbol ?? '')
            .trim()
            .toUpperCase()
          const status = String(row.status ?? '').toUpperCase()
          const quote = String(row.quoteCoin ?? '').toUpperCase()
          if (!symbol || quote !== 'USDT') {
            continue
          }
          if (status && status !== 'TRADING') {
            continue
          }
          items.push({
            symbol: `BYBIT:${symbol}`,
            description: `${symbol} · Bybit linear`,
          })
        }
        cursor = String(body.result?.nextPageCursor ?? '').trim()
        if (!cursor) {
          break
        }
      }
      cachedInstruments = items.sort((a, b) => a.symbol.localeCompare(b.symbol))
    } catch (error) {
      console.warn('Bybit Symbol Search:', error)
      cachedInstruments = items
    }
  }
  return cachedInstruments
}

/**
 * Symbol Search linear USDT (instruments-info, пагинация cursor).
 */
export async function searchBybitSymbols(query: string): Promise<BybitSymbolSearchItem[]> {
  const needle = query.trim().toUpperCase().replace(/^BYBIT:/, '')
  const all = await listBybitSymbols()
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
