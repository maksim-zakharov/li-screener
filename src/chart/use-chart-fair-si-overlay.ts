import { useEffect, useRef, type MutableRefObject } from 'react'
import type { EntityId, IChartingLibraryWidget } from '@/assets/charting_library'
import { resolveChartFairSiUsdrubfOverlay } from '@/chart/chart-fair-si-usdrubf'

/** Цвет линии справедливой. */
const FAIR_OVERLAY_COLOR = 'rgba(255, 193, 7, 0.95)'

/**
 * Overlay справедливой цены для SI-dated / USDRUBF на AlorChart.
 */
export function useChartFairSiOverlay(
  widgetRef: MutableRefObject<IChartingLibraryWidget | null>,
  chartReadyVersion: number,
  symbol: string,
): void {
  const studyIdRef = useRef<EntityId | null>(null)
  const genRef = useRef(0)

  useEffect(() => {
    const overlay = resolveChartFairSiUsdrubfOverlay(symbol)
    const widget = widgetRef.current
    if (!widget || chartReadyVersion <= 0) {
      return
    }

    const gen = ++genRef.current

    const removeStudy = () => {
      const id = studyIdRef.current
      studyIdRef.current = null
      if (!id) {
        return
      }
      try {
        widget.activeChart()?.removeEntity(id)
      } catch {
        // ignore
      }
    }

    if (!overlay) {
      removeStudy()
      return
    }

    let cancelled = false

    const sync = async () => {
      removeStudy()
      if (cancelled || gen !== genRef.current) {
        return
      }
      try {
        const chartApi = widget.activeChart()
        if (!chartApi) {
          return
        }
        /** forceOverlay=true — на основной панели; as-series — та же ценовая шкала. */
        const id = await chartApi.createStudy(
          'Overlay',
          true,
          false,
          { symbol: overlay.compareTicker, source: 'close' },
          {
            style: 2,
            'lineStyle.color': FAIR_OVERLAY_COLOR,
            'lineStyle.linewidth': 2,
            showPriceLine: false,
            allowExtendTimeScale: true,
            showLabelsOnPriceScale: true,
            showLegendValues: true,
          },
          { priceScale: 'as-series', disableUndo: true, checkLimit: false },
        )
        if (cancelled || gen !== genRef.current) {
          if (id) {
            try {
              chartApi.removeEntity(id)
            } catch {
              // ignore
            }
          }
          return
        }
        studyIdRef.current = id ?? null
      } catch (err) {
        console.warn('Fair SI/USDRUBF Overlay:', err)
      }
    }

    void sync()

    return () => {
      cancelled = true
      removeStudy()
    }
  }, [widgetRef, chartReadyVersion, symbol])
}
