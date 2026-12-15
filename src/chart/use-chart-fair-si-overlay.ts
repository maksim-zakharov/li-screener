import { useEffect, useRef, type MutableRefObject } from 'react'
import type { EntityId, IChartingLibraryWidget } from '@/assets/charting_library'
import {
  parseChartFairSiUsdrubfAlias,
  resolveChartFairSiUsdrubfOverlay,
} from '@/chart/chart-fair-si-usdrubf'

/** Цвет линии справедливой. */
const FAIR_OVERLAY_COLOR = 'rgba(255, 193, 7, 0.95)'

function isOverlayStudyName(name: string): boolean {
  const n = name.toLowerCase()
  return n === 'overlay' || n.includes('overlay')
}

/**
 * Читает symbol из inputs Overlay study.
 */
function readOverlayStudySymbol(
  chartApi: ReturnType<IChartingLibraryWidget['activeChart']>,
  studyId: EntityId,
): string | null {
  try {
    const study = chartApi.getStudyById(studyId)
    const inputs = study?.getInputValues?.() as Array<{ id?: string; value?: unknown }> | undefined
    if (!Array.isArray(inputs)) {
      return null
    }
    const symbolInput = inputs.find((item) => item.id === 'symbol' || item.id === 'Symbol')
    const value = symbolInput?.value
    return typeof value === 'string' && value.trim() ? value.trim() : null
  } catch {
    return null
  }
}

/**
 * Сносит все Overlay со справедливой (layout + прошлые createStudy),
 * чтобы не плодить дубли после load_last_chart / remount.
 */
function removeAllFairOverlays(
  chartApi: ReturnType<IChartingLibraryWidget['activeChart']>,
  keepId?: EntityId | null,
): void {
  let studies: Array<{ id: EntityId; name: string }> = []
  try {
    studies = chartApi.getAllStudies() as Array<{ id: EntityId; name: string }>
  } catch {
    return
  }
  for (const study of studies) {
    if (keepId && study.id === keepId) {
      continue
    }
    if (!isOverlayStudyName(study.name)) {
      continue
    }
    const studySymbol = readOverlayStudySymbol(chartApi, study.id)
    if (!studySymbol || !parseChartFairSiUsdrubfAlias(studySymbol)) {
      continue
    }
    try {
      chartApi.removeEntity(study.id, { disableUndo: true })
    } catch {
      // ignore
    }
  }
}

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
    let cancelled = false

    const sync = async () => {
      try {
        const chartApi = widget.activeChart()
        if (!chartApi) {
          return
        }

        if (!overlay) {
          removeAllFairOverlays(chartApi)
          studyIdRef.current = null
          return
        }

        /** Уже есть нужный Overlay (из layout) — оставляем один, остальное чистим. */
        let existingMatch: EntityId | null = null
        try {
          for (const study of chartApi.getAllStudies() as Array<{ id: EntityId; name: string }>) {
            if (!isOverlayStudyName(study.name)) {
              continue
            }
            const studySymbol = readOverlayStudySymbol(chartApi, study.id)
            if (studySymbol?.toUpperCase() === overlay.compareTicker.toUpperCase()) {
              existingMatch = study.id
              break
            }
          }
        } catch {
          // ignore
        }

        removeAllFairOverlays(chartApi, existingMatch)
        if (cancelled || gen !== genRef.current) {
          return
        }

        if (existingMatch) {
          studyIdRef.current = existingMatch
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
              chartApi.removeEntity(id, { disableUndo: true })
            } catch {
              // ignore
            }
          }
          return
        }
        /** На всякий случай ещё раз снести дубли, если race createStudy. */
        removeAllFairOverlays(chartApi, id ?? null)
        studyIdRef.current = id ?? null
      } catch (err) {
        console.warn('Fair SI/USDRUBF Overlay:', err)
      }
    }

    void sync()

    return () => {
      cancelled = true
      const chartApi = widget.activeChart?.()
      if (chartApi) {
        removeAllFairOverlays(chartApi)
      }
      studyIdRef.current = null
    }
  }, [widgetRef, chartReadyVersion, symbol])
}
