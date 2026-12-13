import { useEffect, useMemo, useState } from 'react'
import {
  asterSymbolFromChartTicker,
  fetchAsterPerpMeta,
  isAsterChartTicker,
  type AsterPerpMeta,
} from '@/api/aster-futures'
import {
  binanceSymbolFromChartTicker,
  fetchBinancePerpMeta,
  isBinanceChartTicker,
  type BinancePerpMeta,
} from '@/api/binance-futures'
import {
  bybitSymbolFromChartTicker,
  fetchBybitPerpMeta,
  isBybitChartTicker,
  type BybitPerpMeta,
} from '@/api/bybit-futures'
import {
  fetchGatePerpMeta,
  gateSymbolFromChartTicker,
  isGateChartTicker,
  type GatePerpMeta,
} from '@/api/gate-futures'
import {
  fetchHyperliquidPerpMeta,
  hyperliquidCoinFromChartTicker,
  isHyperliquidChartTicker,
  type HyperliquidPerpMeta,
} from '@/api/hyperliquid-info'

/** Интервал обновления CEX meta (фандинг). */
const POLL_MS = 60_000

/** Meta CEX-ноги выбранного спреда. */
export interface CexLegMeta {
  /** Chart-тикер ноги */
  code: string
  /** Биржа */
  exchange: 'hyperliquid' | 'binance' | 'aster' | 'bybit' | 'gate'
  /** Ставка фандинга (доля за интервал) */
  fundingRate: number | null
  /** Интервал фандинга, ч */
  fundingIntervalHours: number | null
  /** Макс. плечо */
  maxLeverage: number | null
  /** Mark price (USDT), если биржа отдала */
  markPrice: number | null
  /**
   * Множитель контракта к mark для нотионала 1 лота.
   * Gate quanto; иначе 1 (linear USDT-M).
   */
  contractMultiplier: number
}

type AnyPerpMeta = {
  fundingRate: number | null
  fundingIntervalHours: number | null
  maxLeverage: number | null
  markPrice?: number | null
  quantoMultiplier?: number | null
}

/**
 * Фандинг и макс. плечо CEX-ног выбранного спреда.
 */
export function useCexLegMeta(codes: string[]): {
  /** Meta по CEX-ногам */
  legs: CexLegMeta[]
  /** Есть CEX среди ног */
  hasCex: boolean
  /** Идёт загрузка */
  loading: boolean
  /** Ошибка */
  error: string | null
} {
  const hlCodes = useMemo(
    () => codes.filter((code) => isHyperliquidChartTicker(code)),
    [codes],
  )
  const bnCodes = useMemo(
    () => codes.filter((code) => isBinanceChartTicker(code)),
    [codes],
  )
  const asterCodes = useMemo(
    () => codes.filter((code) => isAsterChartTicker(code)),
    [codes],
  )
  const bybitCodes = useMemo(
    () => codes.filter((code) => isBybitChartTicker(code)),
    [codes],
  )
  const gateCodes = useMemo(
    () => codes.filter((code) => isGateChartTicker(code)),
    [codes],
  )
  const key = useMemo(
    () => [...hlCodes, ...bnCodes, ...asterCodes, ...bybitCodes, ...gateCodes].join('|'),
    [hlCodes, bnCodes, asterCodes, bybitCodes, gateCodes],
  )

  const [hlByCoin, setHlByCoin] = useState<Map<string, HyperliquidPerpMeta>>(() => new Map())
  const [bnBySymbol, setBnBySymbol] = useState<Map<string, BinancePerpMeta>>(() => new Map())
  const [asterBySymbol, setAsterBySymbol] = useState<Map<string, AsterPerpMeta>>(() => new Map())
  const [bybitBySymbol, setBybitBySymbol] = useState<Map<string, BybitPerpMeta>>(() => new Map())
  const [gateBySymbol, setGateBySymbol] = useState<Map<string, GatePerpMeta>>(() => new Map())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const empty =
      hlCodes.length === 0 &&
      bnCodes.length === 0 &&
      asterCodes.length === 0 &&
      bybitCodes.length === 0 &&
      gateCodes.length === 0
    if (empty) {
      setHlByCoin(new Map())
      setBnBySymbol(new Map())
      setAsterBySymbol(new Map())
      setBybitBySymbol(new Map())
      setGateBySymbol(new Map())
      setLoading(false)
      setError(null)
      return
    }

    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    const load = async (showLoading: boolean) => {
      if (showLoading) {
        setLoading(true)
      }
      setError(null)
      try {
        const hlCoins = hlCodes
          .map((code) => hyperliquidCoinFromChartTicker(code))
          .filter((coin): coin is string => Boolean(coin))
        const bnSymbols = bnCodes
          .map((code) => binanceSymbolFromChartTicker(code))
          .filter((symbol): symbol is string => Boolean(symbol))
        const asterSymbols = asterCodes
          .map((code) => asterSymbolFromChartTicker(code))
          .filter((symbol): symbol is string => Boolean(symbol))
        const bybitSymbols = bybitCodes
          .map((code) => bybitSymbolFromChartTicker(code))
          .filter((symbol): symbol is string => Boolean(symbol))
        const gateSymbols = gateCodes
          .map((code) => gateSymbolFromChartTicker(code))
          .filter((symbol): symbol is string => Boolean(symbol))

        const [hlMeta, bnMeta, asterMeta, bybitMeta, gateMeta] = await Promise.all([
          hlCoins.length > 0
            ? fetchHyperliquidPerpMeta(hlCoins)
            : Promise.resolve(new Map<string, HyperliquidPerpMeta>()),
          bnSymbols.length > 0
            ? fetchBinancePerpMeta(bnSymbols)
            : Promise.resolve(new Map<string, BinancePerpMeta>()),
          asterSymbols.length > 0
            ? fetchAsterPerpMeta(asterSymbols)
            : Promise.resolve(new Map<string, AsterPerpMeta>()),
          bybitSymbols.length > 0
            ? fetchBybitPerpMeta(bybitSymbols)
            : Promise.resolve(new Map<string, BybitPerpMeta>()),
          gateSymbols.length > 0
            ? fetchGatePerpMeta(gateSymbols)
            : Promise.resolve(new Map<string, GatePerpMeta>()),
        ])

        if (cancelled) {
          return
        }
        setHlByCoin(hlMeta)
        setBnBySymbol(bnMeta)
        setAsterBySymbol(asterMeta)
        setBybitBySymbol(bybitMeta)
        setGateBySymbol(gateMeta)
        setLoading(false)
      } catch (err) {
        if (cancelled) {
          return
        }
        console.warn('CEX leg meta:', err)
        setError(err instanceof Error ? err.message : String(err))
        setLoading(false)
      }
    }

    void load(true)
    timer = setInterval(() => {
      void load(false)
    }, POLL_MS)

    return () => {
      cancelled = true
      if (timer) {
        clearInterval(timer)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const legs = useMemo(() => {
    const out: CexLegMeta[] = []
    const push = (
      code: string,
      exchange: CexLegMeta['exchange'],
      meta: AnyPerpMeta | undefined,
      defaultInterval: number | null,
    ) => {
      const quanto = meta?.quantoMultiplier
      out.push({
        code,
        exchange,
        fundingRate: meta?.fundingRate ?? null,
        fundingIntervalHours: meta?.fundingIntervalHours ?? defaultInterval,
        maxLeverage: meta?.maxLeverage ?? null,
        markPrice: meta?.markPrice ?? null,
        contractMultiplier:
          quanto != null && Number.isFinite(quanto) && quanto > 0 ? quanto : 1,
      })
    }
    for (const code of hlCodes) {
      const coin = hyperliquidCoinFromChartTicker(code)
      push(code, 'hyperliquid', coin ? hlByCoin.get(coin) : undefined, 1)
    }
    for (const code of bnCodes) {
      const symbol = binanceSymbolFromChartTicker(code)
      push(code, 'binance', symbol ? bnBySymbol.get(symbol) : undefined, null)
    }
    for (const code of asterCodes) {
      const symbol = asterSymbolFromChartTicker(code)
      push(code, 'aster', symbol ? asterBySymbol.get(symbol) : undefined, null)
    }
    for (const code of bybitCodes) {
      const symbol = bybitSymbolFromChartTicker(code)
      push(code, 'bybit', symbol ? bybitBySymbol.get(symbol) : undefined, null)
    }
    for (const code of gateCodes) {
      const symbol = gateSymbolFromChartTicker(code)
      push(code, 'gate', symbol ? gateBySymbol.get(symbol) : undefined, null)
    }
    return out
  }, [
    hlCodes,
    bnCodes,
    asterCodes,
    bybitCodes,
    gateCodes,
    hlByCoin,
    bnBySymbol,
    asterBySymbol,
    bybitBySymbol,
    gateBySymbol,
  ])

  return {
    legs,
    hasCex:
      hlCodes.length > 0 ||
      bnCodes.length > 0 ||
      asterCodes.length > 0 ||
      bybitCodes.length > 0 ||
      gateCodes.length > 0,
    loading,
    error,
  }
}
