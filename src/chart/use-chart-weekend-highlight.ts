import { useEffect, type MutableRefObject } from 'react'
import type { EntityId, IChartingLibraryWidget, IChartWidgetApi } from '@/assets/charting_library'
import {
  applyChartWeekendHighlightShapes,
  clearChartWeekendHighlightShapes,
  collectChartWeekendBandsForVisibleRange,
} from '@/chart/chart-weekend-highlight'
import {
  chartSessionPartsFromTicker,
  isChartHyperliquidSessionPart,
  isChartMoexSessionPart,
} from '@/chart/chart-session'

/** Debounce перед перерисовкой полос выходных. */
const CHART_WEEKEND_APPLY_DEBOUNCE_MS = 200

/**
 * Спред MOEX + Hyperliquid: на графике выделяем выходные, как на фронте.
 */
export function shouldHighlightChartWeekendsForTicker(symbol: string): boolean {
  const parts = chartSessionPartsFromTicker(symbol)
  return parts.some(isChartMoexSessionPart) && parts.some(isChartHyperliquidSessionPart)
}

/**
 * Подсветка сб–вс на графике арбитража MOEX ↔ Hyperliquid.
 */
export function useChartWeekendHighlight(
  widgetRef: MutableRefObject<IChartingLibraryWidget | null>,
  symbol: string,
  chartReadyVersion: number,
): void {
  useEffect(() => {
    const chartWidget = widgetRef.current
    const ticker = symbol.trim()
    if (!ticker || !chartWidget || chartReadyVersion <= 0) {
      return
    }
    if (!shouldHighlightChartWeekendsForTicker(ticker)) {
      return
    }

    let cancelled = false
    let applyTimer: number | null = null
    let generation = 0
    let entityIds: EntityId[] = []
    let lastFingerprint = ''
    let rangeUnsub: (() => void) | null = null

    const getChart = (): IChartWidgetApi | null => {
      try {
        return chartWidget.activeChart()
      } catch {
        return null
      }
    }

    const clearShapes = () => {
      const chart = getChart()
      if (chart && entityIds.length > 0) {
        clearChartWeekendHighlightShapes(chart, entityIds)
      }
      entityIds = []
      lastFingerprint = ''
    }

    const flush = async () => {
      if (cancelled) {
        return
      }
      const chart = getChart()
      if (!chart) {
        return
      }
      let fromSec = 0
      let toSec = 0
      try {
        const range = chart.getVisibleRange()
        if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to)) {
          return
        }
        fromSec = Number(range.from)
        toSec = Number(range.to)
      } catch {
        return
      }

      const bands = collectChartWeekendBandsForVisibleRange(fromSec, toSec)
      const fingerprint = bands.map((band) => `${band.startSec}-${band.endSec}`).join(',')
      if (fingerprint === lastFingerprint) {
        return
      }

      const currentGeneration = ++generation
      clearChartWeekendHighlightShapes(chart, entityIds)
      entityIds = []
      const created = await applyChartWeekendHighlightShapes(chart, bands)
      if (cancelled || currentGeneration !== generation) {
        clearChartWeekendHighlightShapes(chart, created)
        return
      }
      entityIds = created
      lastFingerprint = fingerprint
    }

    const scheduleSync = () => {
      if (applyTimer != null) {
        window.clearTimeout(applyTimer)
      }
      applyTimer = window.setTimeout(() => {
        applyTimer = null
        void flush()
      }, CHART_WEEKEND_APPLY_DEBOUNCE_MS)
    }

    const chart = getChart()
    if (chart) {
      try {
        const onRangeChange = () => {
          scheduleSync()
        }
        chart.onVisibleRangeChanged().subscribe(null, onRangeChange)
        rangeUnsub = () => {
          try {
            chart.onVisibleRangeChanged().unsubscribe(null, onRangeChange)
          } catch {
            // ignore
          }
        }
      } catch {
        rangeUnsub = null
      }
    }

    void flush()

    return () => {
      cancelled = true
      generation += 1
      if (applyTimer != null) {
        window.clearTimeout(applyTimer)
      }
      rangeUnsub?.()
      clearShapes()
    }
  }, [chartReadyVersion, symbol, widgetRef])
}
