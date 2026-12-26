import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isTauriShell } from '@/tauri/is-tauri-shell'
import { enrichArbForDisplay, sumFundingRaw } from './perpdex-enrich'
import { fetchPerpDexVenueTickers, type PerpDexVenueTickersResult } from './perpdex-fetch-tickers'
import { matchPerpDexArbs, perpDexSpreadAbsPct, type PerpDexQuote } from './perpdex-match'
import { perpDexArbStorageKey, perpDexFundingMapKey } from './perpdex-slug'
import type { PerpDexArbsSettings } from './perpdex-storage'
import { SortType, type EnrichedArbDisplay, type FundingMapEntry, type PerpDexArbPair } from './perpdex-types'
import { isPerpDexArbVenuesEnabled, isPerpDexExchangeEnabled, listPerpDexVenues, PERPDEX_VENUES } from './perpdex-venues'

const SORT_EPS = 1e-9
const LIST_LIMIT = 50

/** Состояние списка PerpDex. */
export interface UsePerpDexArbListResult {
  /** Все DEX↔DEX пары. */
  allArbs: PerpDexArbPair[]
  /** Топ-50 после фильтра. */
  enrichedArbs: EnrichedArbDisplay[]
  /** Карта фандинга `${ticker}_${exchange}`. */
  fundingMap: Record<string, FundingMapEntry>
  /** Ошибки площадок. */
  venueErrors: PerpDexVenueTickersResult[]
  /** Первая загрузка. */
  loading: boolean
  /** Идёт poll. */
  refreshing: boolean
}

function pollIntervalMs(): number {
  return import.meta.env.DEV || isTauriShell() ? 5000 : 15000
}

function fundingMapFromQuotes(quotes: readonly PerpDexQuote[]): Record<string, FundingMapEntry> {
  const map: Record<string, FundingMapEntry> = {}
  for (const quote of quotes) {
    if (quote.fundingRate == null || !Number.isFinite(quote.fundingRate)) {
      continue
    }
    map[perpDexFundingMapKey(quote.base, quote.exchange)] = {
      rate: quote.fundingRate,
      nextFundingTime: null,
      nextFundingTimeMs: quote.fundingNextTimeMs ?? null,
      intervalHours: quote.fundingIntervalHours ?? null,
    }
  }
  return map
}

/**
 * Пара проходит фильтры списка: биржи, поиск, спред, фандинг, мин. объём 24ч на тонкой ноге.
 */
export function perpDexArbMatchesSettings(
  arb: PerpDexArbPair,
  settings: PerpDexArbsSettings,
  fundingMap: Record<string, FundingMapEntry>,
  excludedTickers: readonly string[] = [],
): boolean {
  if (excludedTickers.includes(arb.ticker)) {
    return false
  }
  if (!isPerpDexArbVenuesEnabled(arb, settings.enabledExchanges)) {
    return false
  }
  const search = settings.listSearch.trim().toLowerCase()
  if (search) {
    const hay = `${arb.ticker} ${arb.left.exchange} ${arb.right.exchange}`.toLowerCase()
    if (!hay.includes(search)) {
      return false
    }
  }
  if (perpDexSpreadAbsPct(arb) <= settings.minSpread) {
    return false
  }
  const funding = sumFundingRaw(arb, fundingMap) * 100
  if (Number.isFinite(settings.minFunding) && funding < settings.minFunding) {
    return false
  }
  if (Number.isFinite(settings.maxFunding) && funding > settings.maxFunding) {
    return false
  }
  const leftVol = arb.left.volume24hUsdt
  const rightVol = arb.right.volume24hUsdt
  const minVol = leftVol != null && rightVol != null ? Math.min(leftVol, rightVol) : (leftVol ?? rightVol)
  if (Number.isFinite(settings.volumeMin) && (minVol == null || minVol < settings.volumeMin)) {
    return false
  }
  return true
}

/**
 * Poll тикеров PerpDEX, матчинг и топ-50 списка.
 */
export function usePerpDexArbList(
  settings: PerpDexArbsSettings,
  selectedArbKey: string | null,
  excludedTickers: readonly string[] = [],
): UsePerpDexArbListResult {
  const [quotes, setQuotes] = useState<PerpDexQuote[]>([])
  const [venueErrors, setVenueErrors] = useState<PerpDexVenueTickersResult[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const inFlightRef = useRef(false)
  const quotesByVenueRef = useRef<Map<string, PerpDexQuote[]>>(new Map())
  const enabledExchangesRef = useRef(settings.enabledExchanges)
  enabledExchangesRef.current = settings.enabledExchanges
  const enabledExchangesKey = settings.enabledExchanges
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean)
    .sort()
    .join('|')

  const dropDisabledVenueQuotes = useCallback(() => {
    const enabled = enabledExchangesRef.current
    let changed = false
    for (const venue of PERPDEX_VENUES) {
      const runtimeOff = !listPerpDexVenues().some((item) => item.id === venue.id)
      const disabled = runtimeOff || !isPerpDexExchangeEnabled(venue.exchange, enabled)
      if (disabled && quotesByVenueRef.current.delete(venue.id)) {
        changed = true
      }
    }
    if (changed) {
      setQuotes(Array.from(quotesByVenueRef.current.values()).flat())
    }
  }, [])

  const load = useCallback(
    async (isFirst: boolean) => {
      if (inFlightRef.current) {
        return
      }
      inFlightRef.current = true
      if (!isFirst) {
        setRefreshing(true)
      }
      try {
        const errors: PerpDexVenueTickersResult[] = []
        const enabled = enabledExchangesRef.current
        await fetchPerpDexVenueTickers((result) => {
          const venue = PERPDEX_VENUES.find((item) => item.id === result.venue)
          if (!venue || !isPerpDexExchangeEnabled(venue.exchange, enabledExchangesRef.current)) {
            quotesByVenueRef.current.delete(result.venue)
            return
          }
          if (result.error) {
            errors.push(result)
          } else {
            quotesByVenueRef.current.set(result.venue, result.quotes)
          }
          setQuotes(Array.from(quotesByVenueRef.current.values()).flat())
          setVenueErrors([...errors])
          setLoading(false)
        }, enabled)
        dropDisabledVenueQuotes()
      } finally {
        inFlightRef.current = false
        setLoading(false)
        setRefreshing(false)
      }
    },
    [dropDisabledVenueQuotes],
  )

  useEffect(() => {
    dropDisabledVenueQuotes()
    void load(true)
    const timer = window.setInterval(() => {
      void load(false)
    }, pollIntervalMs())
    return () => {
      window.clearInterval(timer)
    }
  }, [dropDisabledVenueQuotes, enabledExchangesKey, load])

  const allArbs = useMemo(() => matchPerpDexArbs(quotes), [quotes])
  const fundingMap = useMemo(() => fundingMapFromQuotes(quotes), [quotes])

  const enrichedArbs = useMemo(() => {
    const filtered = allArbs.filter((arb) => perpDexArbMatchesSettings(arb, settings, fundingMap, excludedTickers))
    const sorted = [...filtered].sort((a, b) => {
      if (settings.sortType === SortType.Funding) {
        const dF = sumFundingRaw(b, fundingMap) - sumFundingRaw(a, fundingMap)
        if (Math.abs(dF) > SORT_EPS) {
          return dF
        }
      }
      return perpDexSpreadAbsPct(b) - perpDexSpreadAbsPct(a)
    })
    return sorted.slice(0, LIST_LIMIT).map((arb) => enrichArbForDisplay(arb, fundingMap, selectedArbKey))
  }, [allArbs, excludedTickers, fundingMap, selectedArbKey, settings])

  return { allArbs, enrichedArbs, fundingMap, venueErrors, loading, refreshing }
}

export { perpDexArbStorageKey }
