import {
  fetchAsterPerpDexTickers,
  fetchEdgexPerpDexTickers,
  fetchHyperliquidPerpDexTickers,
} from '@/api/perpdex-tickers'
import { normalizeHyperliquidFuturesSymbol, normalizePerpDexBase, perpDexQuoteSymbolFromRow } from './perpdex-normalize'
import type { PerpDexQuote } from './perpdex-match'
import type { PerpDexTickerInfo } from './perpdex-types'
import { isPerpDexExchangeEnabled, listPerpDexVenues, PERPDEX_VENUES, type PerpDexVenueId } from './perpdex-venues'

/** Результат poll одной площадки. */
export interface PerpDexVenueTickersResult {
  /** Id площадки. */
  venue: PerpDexVenueId
  /** Нормализованные котировки. */
  quotes: PerpDexQuote[]
  /** Ошибка загрузки, если была. */
  error?: string
}

function asTickerRows(rows: unknown): PerpDexTickerInfo[] {
  return Array.isArray(rows) ? (rows as PerpDexTickerInfo[]) : []
}

function pickLast(row: PerpDexTickerInfo): number | null {
  const raw = row.lastPrice ?? row.last ?? row.markPrice
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : null
}

function pickFundingRate(row: PerpDexTickerInfo): number | undefined {
  const raw = row.fundingRate ?? row.funding_rate ?? row.lastFundingRate
  const value = Number(raw)
  return Number.isFinite(value) ? value : undefined
}

function pickFundingNextTimeMs(row: PerpDexTickerInfo): number | undefined {
  const raw = row.fundingNextTimeMs ?? row.nextFundingTime ?? row.fundingNextTime ?? row.nextFundingTimeMs
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : undefined
}

function pickVolume24hUsdt(row: PerpDexTickerInfo): number | undefined {
  const raw = row.volume24hUsdt ?? row.quoteVolume ?? row.dayNtlVlm
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

function defaultFundingIntervalHours(venue: PerpDexVenueId): number {
  if (venue === 'hyperliquid') return 1
  if (venue === 'edgex') return 4
  return 8
}

function pickFundingIntervalHours(venue: PerpDexVenueId, row: PerpDexTickerInfo): number {
  const hoursRaw = row.fundingIntervalHours ?? row.funding_interval_hours
  const hours = Number(hoursRaw)
  if (Number.isFinite(hours) && hours > 0) {
    return hours
  }
  const minutesRaw = row.fundingIntervalMinutes ?? row.funding_interval_minutes ?? row.fundingRateIntervalMin
  const minutes = Number(minutesRaw)
  if (Number.isFinite(minutes) && minutes > 0) {
    return minutes / 60
  }
  return defaultFundingIntervalHours(venue)
}

function quotesFromRows(venue: PerpDexVenueId, exchange: string, rows: PerpDexTickerInfo[]): PerpDexQuote[] {
  const quotes: PerpDexQuote[] = []
  for (const row of rows) {
    const base = normalizePerpDexBase(venue, row)
    if (!base) {
      continue
    }
    const last = pickLast(row)
    if (last == null) {
      continue
    }
    const volume24hUsdt = pickVolume24hUsdt(row)
    const fundingRate = pickFundingRate(row)
    const fundingIntervalHours = pickFundingIntervalHours(venue, row)
    const fundingNextTimeMs = pickFundingNextTimeMs(row)
    const quoteBase =
      venue === 'hyperliquid'
        ? normalizeHyperliquidFuturesSymbol(String(row.symbol ?? row.rawSymbol ?? '').replace(/^HYPERLIQUID:/i, '')) ||
          base
        : base
    quotes.push({
      venue,
      exchange,
      base,
      last,
      quoteSymbol: perpDexQuoteSymbolFromRow(venue, exchange, quoteBase, row),
      ...(fundingRate != null ? { fundingRate, fundingIntervalHours } : {}),
      ...(fundingNextTimeMs != null ? { fundingNextTimeMs } : {}),
      ...(volume24hUsdt != null ? { volume24hUsdt } : {}),
    })
  }
  return dedupePerpDexQuotesByVenueBase(quotes)
}

/**
 * На одной площадке оставляет один рынок на base: выше оборот 24ч.
 */
export function dedupePerpDexQuotesByVenueBase(quotes: readonly PerpDexQuote[]): PerpDexQuote[] {
  const best = new Map<string, PerpDexQuote>()
  for (const quote of quotes) {
    const key = `${quote.venue}:${quote.base}`
    const current = best.get(key)
    if (!current || (quote.volume24hUsdt ?? 0) > (current.volume24hUsdt ?? 0)) {
      best.set(key, quote)
    }
  }
  return Array.from(best.values())
}

async function fetchVenueRows(venue: PerpDexVenueId): Promise<PerpDexTickerInfo[]> {
  switch (venue) {
    case 'hyperliquid':
      return asTickerRows(await fetchHyperliquidPerpDexTickers())
    case 'aster':
      return asTickerRows(await fetchAsterPerpDexTickers())
    case 'edgex':
      return asTickerRows(await fetchEdgexPerpDexTickers())
    default:
      return []
  }
}

const VENUE_FETCH_TIMEOUT_MS = 45_000

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error(`${label}: таймаут ${ms} мс`))
    }, ms)
    promise.then(
      (value) => {
        globalThis.clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        globalThis.clearTimeout(timer)
        reject(error)
      },
    )
  })
}

async function fetchOneVenue(venue: (typeof PERPDEX_VENUES)[number]): Promise<PerpDexVenueTickersResult> {
  try {
    const rows = await withTimeout(fetchVenueRows(venue.id), VENUE_FETCH_TIMEOUT_MS, venue.label)
    return {
      venue: venue.id,
      quotes: quotesFromRows(venue.id, venue.exchange, rows),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Ошибка загрузки тикеров'
    return { venue: venue.id, quotes: [], error: message }
  }
}

/**
 * Параллельно грузит тикеры включённых площадок.
 * Выключенные площадки не опрашиваются.
 */
export async function fetchPerpDexVenueTickers(
  onVenue?: (result: PerpDexVenueTickersResult) => void,
  enabledExchanges?: readonly string[],
): Promise<PerpDexVenueTickersResult[]> {
  const available = listPerpDexVenues()
  const venues =
    enabledExchanges == null
      ? available
      : available.filter((venue) => isPerpDexExchangeEnabled(venue.exchange, enabledExchanges))
  const results = await Promise.all(
    venues.map(async (venue) => {
      const result = await fetchOneVenue(venue)
      onVenue?.(result)
      return result
    }),
  )
  return results
}
