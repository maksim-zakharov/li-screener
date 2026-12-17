import { useEffect, useMemo, useState } from 'react'
import { lookupMoexFortsSecurity } from '@/api/utils/moex-forts-securities-catalog'
import {
  computeFairQuarterlySpreadValue,
  fetchChartFairForeignRateSeries,
  fetchChartFairRubRateSeries,
  resolveChartFairQuarterlyOverlay,
  type ChartFairForeignRate,
  type FairRateSeries,
} from '@/chart/chart-fair-quarterly'
import { resolveFairRateAnnualAt } from '@/chart/fair-rate-series'
import { parseBacktestingMoexCancellationDateTime } from '@/pages/BacktestingPage/backtesting-quarter-range'

/** Снимок ставок fair для вкладки Инфо. */
export interface FairQuarterlyInfoSnapshot {
  /** Тикер спреда */
  ticker: string
  /** Код датированного фьючерса */
  futuresCode: string
  /** Спот fair (USDRUBF / GLDRUB_TOM…) */
  spotCode: string
  /** Нога вечника/спота на графике */
  chartSpotCode: string
  /** Валюта иностранной ставки */
  foreignRate: ChartFairForeignRate
  /** CIP инвертирован под GLDRUBF/GL-* */
  invertChartOrder: boolean
  /** Экспирация ISO (локаль) */
  expiryLabel: string | null
  /** Дней до экспирации */
  daysToExpiry: number | null
  /** τ = days/365 */
  tau: number | null
  /** r_RUB годовых (доля) */
  rubAnnual: number
  /** r_foreign годовых (доля) */
  foreignAnnual: number
  /** Fair сейчас */
  fairValue: number | null
  /** Источник RUB: live / fallback */
  rubSource: 'live' | 'fallback'
  /** Источник foreign */
  foreignSource: 'live' | 'fallback'
}

function latestAnnual(series: FairRateSeries, nowSec: number): {
  annual: number
  source: 'live' | 'fallback'
} {
  if (series.points.length > 0) {
    return {
      annual: resolveFairRateAnnualAt(series, nowSec),
      source: 'live',
    }
  }
  return {
    annual: series.fallbackAnnual > 0 ? series.fallbackAnnual : 0,
    source: 'fallback',
  }
}

/**
 * Ставки и fair для квартального спреда (SI/USDRUBF, GLDRUBF/GL-*…).
 */
export function useFairQuarterlyInfo(ticker: string): {
  /** Есть fair для тикера */
  applicable: boolean
  /** Снимок */
  info: FairQuarterlyInfoSnapshot | null
  /** Загрузка */
  loading: boolean
  /** Ошибка */
  error: string | null
} {
  const overlay = useMemo(() => resolveChartFairQuarterlyOverlay(ticker), [ticker])
  const [info, setInfo] = useState<FairQuarterlyInfoSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!overlay) {
      setInfo(null)
      setLoading(false)
      setError(null)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)

    void (async () => {
      try {
        const [row, rubSeries, foreignSeries] = await Promise.all([
          lookupMoexFortsSecurity(overlay.futuresCode),
          fetchChartFairRubRateSeries(),
          fetchChartFairForeignRateSeries(overlay.foreignRate),
        ])
        if (cancelled) {
          return
        }
        const nowSec = Math.floor(Date.now() / 1000)
        const expiry = row?.cancellation
          ? parseBacktestingMoexCancellationDateTime(row.cancellation)
          : null
        const expirySec = expiry?.unix() ?? null
        const daysToExpiry =
          expirySec != null ? Math.max(0, (expirySec - nowSec) / 86400) : null
        const tau = daysToExpiry != null ? daysToExpiry / 365 : null
        const rub = latestAnnual(rubSeries, nowSec)
        const foreign = latestAnnual(foreignSeries, nowSec)
        const fairValue =
          expirySec != null
            ? computeFairQuarterlySpreadValue(
                nowSec,
                expirySec,
                rub.annual,
                foreign.annual,
                undefined,
                overlay.invertChartOrder,
              )
            : null
        setInfo({
          ticker,
          futuresCode: overlay.futuresCode,
          spotCode: overlay.spotCode,
          chartSpotCode: overlay.chartSpotCode,
          foreignRate: overlay.foreignRate,
          invertChartOrder: overlay.invertChartOrder,
          expiryLabel: expiry ? expiry.format('DD.MM.YYYY HH:mm') : null,
          daysToExpiry,
          tau,
          rubAnnual: rub.annual,
          foreignAnnual: foreign.annual,
          fairValue,
          rubSource: rub.source,
          foreignSource: foreign.source,
        })
        setLoading(false)
      } catch (err) {
        if (cancelled) {
          return
        }
        console.warn('Fair info:', err)
        setError(err instanceof Error ? err.message : String(err))
        setInfo(null)
        setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [overlay, ticker])

  return {
    applicable: overlay != null,
    info,
    loading,
    error,
  }
}
