import { useEffect, useMemo, useState } from 'react'
import {
  binanceSymbolFromChartTicker,
  fetchBinancePerpMeta,
  isBinanceChartTicker,
  type BinancePerpMeta,
} from '@/api/binance-futures'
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
  /** Chart-тикер ноги (`HYPERLIQUID:…` / `BINANCE:…`) */
  code: string
  /** Биржа */
  exchange: 'hyperliquid' | 'binance'
  /** Ставка фандинга (доля за интервал) */
  fundingRate: number | null
  /** Интервал фандинга, ч */
  fundingIntervalHours: number | null
  /** Макс. плечо */
  maxLeverage: number | null
}

/**
 * Фандинг и макс. плечо HL/BN-ног выбранного спреда.
 */
export function useCexLegMeta(codes: string[]): {
  /** Meta по CEX-ногам */
  legs: CexLegMeta[]
  /** Есть HL/BN среди ног */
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
  const key = useMemo(
    () => [...hlCodes, ...bnCodes].join('|'),
    [hlCodes, bnCodes],
  )

  const [hlByCoin, setHlByCoin] = useState<Map<string, HyperliquidPerpMeta>>(
    () => new Map(),
  )
  const [bnBySymbol, setBnBySymbol] = useState<Map<string, BinancePerpMeta>>(
    () => new Map(),
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (hlCodes.length === 0 && bnCodes.length === 0) {
      setHlByCoin(new Map())
      setBnBySymbol(new Map())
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

        const [hlMeta, bnMeta] = await Promise.all([
          hlCoins.length > 0
            ? fetchHyperliquidPerpMeta(hlCoins)
            : Promise.resolve(new Map<string, HyperliquidPerpMeta>()),
          bnSymbols.length > 0
            ? fetchBinancePerpMeta(bnSymbols)
            : Promise.resolve(new Map<string, BinancePerpMeta>()),
        ])

        if (cancelled) {
          return
        }
        setHlByCoin(hlMeta)
        setBnBySymbol(bnMeta)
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
    for (const code of hlCodes) {
      const coin = hyperliquidCoinFromChartTicker(code)
      const meta = coin ? hlByCoin.get(coin) : undefined
      out.push({
        code,
        exchange: 'hyperliquid',
        fundingRate: meta?.fundingRate ?? null,
        fundingIntervalHours: meta?.fundingIntervalHours ?? 1,
        maxLeverage: meta?.maxLeverage ?? null,
      })
    }
    for (const code of bnCodes) {
      const symbol = binanceSymbolFromChartTicker(code)
      const meta = symbol ? bnBySymbol.get(symbol) : undefined
      out.push({
        code,
        exchange: 'binance',
        fundingRate: meta?.fundingRate ?? null,
        fundingIntervalHours: meta?.fundingIntervalHours ?? null,
        maxLeverage: meta?.maxLeverage ?? null,
      })
    }
    return out
  }, [hlCodes, bnCodes, hlByCoin, bnBySymbol])

  return {
    legs,
    hasCex: hlCodes.length > 0 || bnCodes.length > 0,
    loading,
    error,
  }
}
