/** Публичный Gate.io futures USDT. */
const GATE_PUBLIC = 'https://api.gateio.ws'

/** Dev: vite proxy. */
const GATE_DEV_PROXY = '/gate-api'

/**
 * Base URL Gate (DEV → proxy).
 */
export function resolveGateApiUrl(path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`
  if (import.meta.env.DEV) {
    return `${GATE_DEV_PROXY}${suffix}`
  }
  return `${GATE_PUBLIC}${suffix}`
}

/**
 * Chart-тикер Gate? (`GATEIO:XAU_USDT` / `GATE:XAU_USDT`).
 */
export function isGateChartTicker(code: string): boolean {
  const raw = String(code ?? '').trim()
  return /^GATEIO:/i.test(raw) || /^GATE:/i.test(raw)
}

/**
 * Контракт: `GATEIO:XAU_USDT` → `XAU_USDT`.
 */
export function gateSymbolFromChartTicker(code: string): string | null {
  const m = /^(?:GATEIO|GATE):(.+)$/i.exec(String(code ?? '').trim())
  const symbol = m?.[1]?.trim().toUpperCase()
  return symbol ? symbol : null
}

/** Канон `GATEIO:…`. */
export function normalizeGateTicker(code: string): string {
  const symbol = gateSymbolFromChartTicker(code)
  return symbol ? `GATEIO:${symbol}` : `GATEIO:${String(code ?? '').trim()}`
}

/** Котировка Gate futures. */
export interface GateFuturesQuote {
  /** last / mark */
  last: number
  /** last − change (если есть change_percentage) */
  prevDay: number | null
}

/** Фандинг / плечо. */
export interface GatePerpMeta {
  /** funding_rate */
  fundingRate: number | null
  /** Часы (funding_interval / 3600) */
  fundingIntervalHours: number | null
  /** leverage_max */
  maxLeverage: number | null
  /** Mark price */
  markPrice: number | null
  /** Quanto multiplier (нотионал = mark × quanto × size) */
  quantoMultiplier: number | null
}

/** Symbol Search. */
export interface GateSymbolSearchItem {
  /** `GATEIO:XAU_USDT` */
  symbol: string
  /** Описание */
  description: string
}

const TRADEFI_MAX_LEVERAGE_FALLBACK: Record<string, number> = {
  XAU_USDT: 100,
  XAG_USDT: 100,
  XPT_USDT: 50,
  XPD_USDT: 50,
  BZ_USDT: 50,
  NATGAS_USDT: 50,
}

/**
 * Фандинг + maxLeverage из tickers / contracts.
 */
export async function fetchGatePerpMeta(
  symbols: readonly string[],
): Promise<Map<string, GatePerpMeta>> {
  const out = new Map<string, GatePerpMeta>()
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
  if (unique.length === 0) {
    return out
  }
  await Promise.all(
    unique.map(async (symbol) => {
      try {
        const [tickerRes, contractRes] = await Promise.all([
          fetch(
            `${resolveGateApiUrl('/api/v4/futures/usdt/tickers')}?contract=${encodeURIComponent(symbol)}`,
          ),
          fetch(
            `${resolveGateApiUrl('/api/v4/futures/usdt/contracts')}/${encodeURIComponent(symbol)}`,
          ),
        ])
        let fundingRate: number | null = null
        let markPrice: number | null = null
        if (tickerRes.ok) {
          const raw = (await tickerRes.json()) as unknown
          const row = Array.isArray(raw) ? raw[0] : raw
          if (row && typeof row === 'object') {
            const rec = row as Record<string, unknown>
            const rate = Number(rec.funding_rate)
            if (Number.isFinite(rate)) {
              fundingRate = rate
            }
            const mark = Number(rec.mark_price) || Number(rec.last)
            if (Number.isFinite(mark) && mark > 0) {
              markPrice = mark
            }
          }
        }
        let maxLeverage: number | null = null
        let fundingIntervalHours: number | null = null
        let quantoMultiplier: number | null = null
        if (contractRes.ok) {
          const row = (await contractRes.json()) as Record<string, unknown>
          const maxLev = Number(row.leverage_max ?? row.leverage_min)
          if (Number.isFinite(maxLev) && maxLev > 0) {
            maxLeverage = maxLev
          }
          // funding_interval — секунды
          const intervalSec = Number(row.funding_interval)
          if (Number.isFinite(intervalSec) && intervalSec > 0) {
            fundingIntervalHours = intervalSec / 3600
          }
          const quanto = Number(row.quanto_multiplier)
          if (Number.isFinite(quanto) && quanto > 0) {
            quantoMultiplier = quanto
          }
          if (fundingRate == null) {
            const rate = Number(row.funding_rate)
            if (Number.isFinite(rate)) {
              fundingRate = rate
            }
          }
          if (markPrice == null) {
            const mark = Number(row.mark_price) || Number(row.last_price)
            if (Number.isFinite(mark) && mark > 0) {
              markPrice = mark
            }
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
          quantoMultiplier,
        })
      } catch (error) {
        console.warn('Gate perp meta', symbol, error)
        out.set(symbol, {
          fundingRate: null,
          fundingIntervalHours: null,
          maxLeverage: TRADEFI_MAX_LEVERAGE_FALLBACK[symbol] ?? null,
          markPrice: null,
          quantoMultiplier: null,
        })
      }
    }),
  )
  return out
}

/**
 * Initial tickers.
 */
export async function fetchGateFuturesQuotes(
  symbols: readonly string[],
): Promise<Map<string, GateFuturesQuote>> {
  const out = new Map<string, GateFuturesQuote>()
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))]
  if (unique.length === 0) {
    return out
  }
  await Promise.all(
    unique.map(async (symbol) => {
      try {
        const url = `${resolveGateApiUrl('/api/v4/futures/usdt/tickers')}?contract=${encodeURIComponent(symbol)}`
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`Gate tickers HTTP ${response.status}`)
        }
        const raw = (await response.json()) as unknown
        const row = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | undefined
        if (!row) {
          return
        }
        const last =
          Number(row.last) || Number(row.mark_price) || Number(row.index_price)
        if (!(last > 0) || !Number.isFinite(last)) {
          return
        }
        const changePct = Number(row.change_percentage)
        let prevDay: number | null = null
        if (Number.isFinite(changePct) && changePct !== -100) {
          const computed = last / (1 + changePct / 100)
          if (computed > 0 && Number.isFinite(computed)) {
            prevDay = computed
          }
        }
        out.set(symbol, { last, prevDay })
      } catch (error) {
        console.warn('Gate tickers initial', symbol, error)
      }
    }),
  )
  return out
}

/** Gate candlestick interval. */
export type GateCandleInterval =
  | '1m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '4h'
  | '8h'
  | '1d'
  | '7d'

/**
 * TV/Alor tf → Gate interval.
 */
export function mapTfToGateInterval(tf: string): GateCandleInterval | null {
  const key = String(tf).trim()
  const map: Record<string, GateCandleInterval> = {
    '60': '1m',
    '300': '5m',
    '900': '15m',
    '1800': '30m',
    '3600': '1h',
    '14400': '4h',
    '28800': '8h',
    D: '1d',
    '1D': '1d',
    W: '7d',
    '1W': '7d',
  }
  return map[key] ?? null
}

/** OHLCV (unix sec). */
export interface GateCandleBar {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/**
 * История candlesticks USDT-M.
 * Ответ: [[t, v, c, h, l, o], ...] или объекты.
 */
export async function fetchGateCandles(opts: {
  symbol: string
  interval: GateCandleInterval
  fromSec: number
  toSec: number
}): Promise<GateCandleBar[]> {
  const contract = opts.symbol.trim().toUpperCase()
  if (!contract) {
    return []
  }
  const qs = new URLSearchParams({
    contract,
    interval: opts.interval,
    from: String(Math.max(0, opts.fromSec)),
    to: String(Math.max(opts.fromSec + 1, opts.toSec)),
  })
  const response = await fetch(
    `${resolveGateApiUrl('/api/v4/futures/usdt/candlesticks')}?${qs}`,
  )
  if (!response.ok) {
    throw new Error(`Gate candlesticks HTTP ${response.status}`)
  }
  const raw = (await response.json()) as unknown
  if (!Array.isArray(raw)) {
    return []
  }
  const out: GateCandleBar[] = []
  for (const row of raw) {
    let time = 0
    let open = NaN
    let high = NaN
    let low = NaN
    let close = NaN
    let volume = 0
    if (Array.isArray(row) && row.length >= 6) {
      // [t, v, c, h, l, o]
      time = Number(row[0])
      volume = Number(row[1] ?? 0)
      close = Number(row[2])
      high = Number(row[3])
      low = Number(row[4])
      open = Number(row[5])
    } else if (row && typeof row === 'object') {
      const r = row as Record<string, unknown>
      time = Number(r.t ?? r.time)
      open = Number(r.o ?? r.open)
      high = Number(r.h ?? r.high)
      low = Number(r.l ?? r.low)
      close = Number(r.c ?? r.close)
      volume = Number(r.v ?? r.volume ?? 0)
    }
    if (!(time > 0) || ![open, high, low, close].every(Number.isFinite)) {
      continue
    }
    // Gate иногда отдаёт ms
    const timeSec = time > 1e12 ? Math.floor(time / 1000) : Math.floor(time)
    out.push({
      time: timeSec,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    })
  }
  return out.sort((a, b) => a.time - b.time)
}

let cachedContracts: GateSymbolSearchItem[] | null = null

/**
 * Полный список USDT-M Gate из кэша contracts.
 */
export async function listGateSymbols(): Promise<GateSymbolSearchItem[]> {
  if (!cachedContracts) {
    try {
      const response = await fetch(resolveGateApiUrl('/api/v4/futures/usdt/contracts'))
      if (!response.ok) {
        throw new Error(`Gate contracts HTTP ${response.status}`)
      }
      const raw = (await response.json()) as unknown
      if (!Array.isArray(raw)) {
        cachedContracts = []
      } else {
        cachedContracts = raw
          .map((row) => {
            if (!row || typeof row !== 'object') {
              return null
            }
            const r = row as Record<string, unknown>
            const name = String(r.name ?? r.contract ?? '')
              .trim()
              .toUpperCase()
            if (!name || !name.includes('_USDT')) {
              return null
            }
            if (r.in_delisting === true) {
              return null
            }
            return {
              symbol: `GATEIO:${name}`,
              description: `${name} · Gate USDT-M`,
            } satisfies GateSymbolSearchItem
          })
          .filter((item): item is GateSymbolSearchItem => item != null)
          .sort((a, b) => a.symbol.localeCompare(b.symbol))
      }
    } catch (error) {
      console.warn('Gate Symbol Search:', error)
      cachedContracts = []
    }
  }
  return cachedContracts
}

/**
 * Symbol Search по contracts USDT.
 */
export async function searchGateSymbols(query: string): Promise<GateSymbolSearchItem[]> {
  const needle = query
    .trim()
    .toUpperCase()
    .replace(/^GATEIO:/, '')
    .replace(/^GATE:/, '')
  const all = await listGateSymbols()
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
