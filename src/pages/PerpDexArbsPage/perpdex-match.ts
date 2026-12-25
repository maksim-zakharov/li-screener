import type { PerpDexArbPair } from './perpdex-types'
import { PERPDEX_VENUES, type PerpDexVenueId } from './perpdex-venues'

/** Котировка одной площадки по каноническому base. */
export interface PerpDexQuote {
  /** Id площадки. */
  venue: PerpDexVenueId
  /** Ключ ноги. */
  exchange: string
  /** Канонический base. */
  base: string
  /** Last / mark. */
  last: number
  /** QuoteSymbol для графика/стакана. */
  quoteSymbol: string
  /** Ставка фандинга, доля за период ноги. */
  fundingRate?: number
  /** Период ставки, часы. */
  fundingIntervalHours?: number
  /** Следующий фандинг, unix ms. */
  fundingNextTimeMs?: number
  /** Оборот 24ч USDT. */
  volume24hUsdt?: number
}

const VENUE_ORDER = new Map(PERPDEX_VENUES.map((venue, index) => [venue.id, index]))

/**
 * Строит DEX↔DEX пары: для каждого base все уникальные venue×venue.
 * `ratio = left.last / right.last`, порядок ног — порядок {@link PERPDEX_VENUES}.
 */
export function matchPerpDexArbs(quotes: readonly PerpDexQuote[]): PerpDexArbPair[] {
  const byBase = new Map<string, PerpDexQuote[]>()
  for (const quote of quotes) {
    if (!quote.base || !Number.isFinite(quote.last) || quote.last <= 0) {
      continue
    }
    const list = byBase.get(quote.base) ?? []
    list.push(quote)
    byBase.set(quote.base, list)
  }

  const arbs: PerpDexArbPair[] = []
  for (const [base, legs] of byBase) {
    const unique: PerpDexQuote[] = []
    const seen = new Set<PerpDexVenueId>()
    const sorted = [...legs].sort((a, b) => (VENUE_ORDER.get(a.venue) ?? 99) - (VENUE_ORDER.get(b.venue) ?? 99))
    for (const leg of sorted) {
      if (seen.has(leg.venue)) {
        continue
      }
      seen.add(leg.venue)
      unique.push(leg)
    }
    if (unique.length < 2) {
      continue
    }
    for (let i = 0; i < unique.length; i += 1) {
      for (let j = i + 1; j < unique.length; j += 1) {
        const left = unique[i]!
        const right = unique[j]!
        arbs.push({
          ticker: base,
          left: {
            exchange: left.exchange,
            last: left.last,
            quoteSymbol: left.quoteSymbol,
            ...(left.volume24hUsdt != null ? { volume24hUsdt: left.volume24hUsdt } : {}),
          },
          right: {
            exchange: right.exchange,
            last: right.last,
            quoteSymbol: right.quoteSymbol,
            ...(right.volume24hUsdt != null ? { volume24hUsdt: right.volume24hUsdt } : {}),
          },
          ratio: left.last / right.last,
        })
      }
    }
  }
  return arbs
}

/** Абсолютный спред пары в процентах. */
export function perpDexSpreadAbsPct(arb: PerpDexArbPair): number {
  return Math.abs(arb.ratio - 1) * 100
}
