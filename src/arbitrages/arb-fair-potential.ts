import { lookupMoexFortsSecurity } from '@/api/utils/moex-forts-securities-catalog'
import type { ArbPair } from '@/arbitrages/arb-pairs'
import {
  computeFairQuarterlySpreadValue,
  fetchChartFairForeignRateSeries,
  fetchChartFairRubRateSeries,
  resolveChartFairQuarterlyOverlay,
  type ChartFairQuarterlyOverlay,
} from '@/chart/chart-fair-quarterly'
import { resolveFairRateAnnualAt } from '@/chart/fair-rate-series'
import { parseBacktestingMoexCancellationDateTime } from '@/pages/BacktestingPage/backtesting-quarter-range'

/**
 * Потенциал от справедливой: (last − fair) / fair · 100.
 */
export function resolveFairPotentialDelta(
  last: number | null | undefined,
  fair: number | null | undefined,
): number | null {
  if (last == null || fair == null || !Number.isFinite(last) || !Number.isFinite(fair)) {
    return null
  }
  if (!(fair > 0)) {
    return null
  }
  return ((last - fair) / fair) * 100
}

/**
 * Потенциал от fair только для пар с GLDRUBF (GL/GL-тройник).
 */
export function resolveGldrubfFairOverlay(ticker: string): ChartFairQuarterlyOverlay | null {
  const overlay = resolveChartFairQuarterlyOverlay(ticker)
  if (!overlay || overlay.chartSpotCode !== 'GLDRUBF') {
    return null
  }
  return overlay
}

/**
 * Справедливые значения спреда для GLDRUBF-пар (сейчас, as-of).
 */
export async function fetchArbGldrubfFairValues(
  pairs: readonly ArbPair[],
): Promise<Record<string, number | null>> {
  const targets: Array<{ ticker: string; overlay: ChartFairQuarterlyOverlay }> = []
  for (const pair of pairs) {
    const overlay = resolveGldrubfFairOverlay(pair.ticker)
    if (overlay) {
      targets.push({ ticker: pair.ticker, overlay })
    }
  }
  if (targets.length === 0) {
    return {}
  }

  const foreignRates = [...new Set(targets.map((t) => t.overlay.foreignRate))]
  const [rubSeries, ...foreignSeriesList] = await Promise.all([
    fetchChartFairRubRateSeries(),
    ...foreignRates.map((rate) => fetchChartFairForeignRateSeries(rate)),
  ])
  const foreignByRate = new Map(
    foreignRates.map((rate, index) => [rate, foreignSeriesList[index]!]),
  )

  const futuresCodes = [...new Set(targets.map((t) => t.overlay.futuresCode))]
  const expiryByCode = new Map<string, number | null>()
  await Promise.all(
    futuresCodes.map(async (code) => {
      try {
        const row = await lookupMoexFortsSecurity(code)
        const expiry = row?.cancellation
          ? parseBacktestingMoexCancellationDateTime(row.cancellation)
          : null
        expiryByCode.set(code, expiry?.unix() ?? null)
      } catch (err) {
        console.warn('Fair potential expiry:', code, err)
        expiryByCode.set(code, null)
      }
    }),
  )

  const nowSec = Math.floor(Date.now() / 1000)
  const rubAnnual = resolveFairRateAnnualAt(rubSeries, nowSec)
  const out: Record<string, number | null> = {}
  for (const { ticker, overlay } of targets) {
    const expirySec = expiryByCode.get(overlay.futuresCode) ?? null
    if (expirySec == null) {
      out[ticker] = null
      continue
    }
    const foreignSeries = foreignByRate.get(overlay.foreignRate)
    const foreignAnnual = foreignSeries
      ? resolveFairRateAnnualAt(foreignSeries, nowSec)
      : 0
    out[ticker] = computeFairQuarterlySpreadValue(
      nowSec,
      expirySec,
      rubAnnual,
      foreignAnnual,
      undefined,
      overlay.invertChartOrder,
    )
  }
  return out
}
