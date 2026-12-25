import { useEffect, useRef, type MutableRefObject } from 'react'
import type { EntityId, IChartingLibraryWidget } from '@/assets/charting_library'
import {
  isChartFairQuarterlyAlias,
  resolveChartFairQuarterlyChartOverlays,
  type ChartFairQuarterlyOverlay,
} from '@/chart/chart-fair-quarterly'

/** Цвет линии справедливой. */
const FAIR_OVERLAY_COLOR = 'rgba(255, 193, 7, 0.95)'
/** Цвета кастомных отклонений от fair. */
const FAIR_OFFSET_OVERLAY_COLORS = [
  'rgba(255, 152, 0, 0.9)',
  'rgba(3, 169, 244, 0.9)',
] as const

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
 * Сносит Overlay со справедливой, кроме `keepIds`.
 */
function removeAllFairOverlays(
  chartApi: ReturnType<IChartingLibraryWidget['activeChart']>,
  keepIds?: ReadonlySet<EntityId> | null,
): void {
  let studies: Array<{ id: EntityId; name: string }> = []
  try {
    studies = chartApi.getAllStudies() as Array<{ id: EntityId; name: string }>
  } catch {
    return
  }
  for (const study of studies) {
    if (keepIds?.has(study.id)) {
      continue
    }
    if (!isOverlayStudyName(study.name)) {
      continue
    }
    const studySymbol = readOverlayStudySymbol(chartApi, study.id)
    if (!studySymbol || !isChartFairQuarterlyAlias(studySymbol)) {
      continue
    }
    try {
      chartApi.removeEntity(study.id, { disableUndo: true })
    } catch {
      // ignore
    }
  }
}

/** Ищет уже созданный Overlay с тем же compareTicker. */
function findFairOverlayStudyId(
  chartApi: ReturnType<IChartingLibraryWidget['activeChart']>,
  compareTicker: string,
): EntityId | null {
  try {
    for (const study of chartApi.getAllStudies() as Array<{ id: EntityId; name: string }>) {
      if (!isOverlayStudyName(study.name)) {
        continue
      }
      const studySymbol = readOverlayStudySymbol(chartApi, study.id)
      if (studySymbol?.toUpperCase() === compareTicker.toUpperCase()) {
        return study.id
      }
    }
  } catch {
    // ignore
  }
  return null
}

/** Создаёт Overlay линии fair / отклонения. */
async function createFairOverlayStudy(
  chartApi: ReturnType<IChartingLibraryWidget['activeChart']>,
  overlay: ChartFairQuarterlyOverlay,
): Promise<EntityId | null> {
  const isOffset = overlay.offset !== 0
  const offsetColor =
    overlay.offset === -0.58
      ? FAIR_OFFSET_OVERLAY_COLORS[1]
      : FAIR_OFFSET_OVERLAY_COLORS[0]
  const id = await chartApi.createStudy(
    'Overlay',
    true,
    false,
    { symbol: overlay.compareTicker, source: 'close' },
    {
      style: 2,
      'lineStyle.color': isOffset ? offsetColor : FAIR_OVERLAY_COLOR,
      'lineStyle.linewidth': isOffset ? 1 : 2,
      showPriceLine: false,
      allowExtendTimeScale: true,
      showLabelsOnPriceScale: true,
      showLegendValues: true,
    },
    { priceScale: 'as-series', disableUndo: true, checkLimit: false },
  )
  return id ?? null
}

/**
 * Overlay справедливой: SI/USDRUBF…, GLDRUBF/GL-*, SLVRUBF/SL-*,
 * На CNY-3.27/CNYRUBF основная fair скрыта, остаются −0.74 и −0.58.
 * На GLDRUBF/GL-3.27 дополнительно линия fair +0.45.
 */
export function useChartFairSiOverlay(
  widgetRef: MutableRefObject<IChartingLibraryWidget | null>,
  chartReadyVersion: number,
  symbol: string,
): void {
  const studyIdsRef = useRef<EntityId[]>([])
  const genRef = useRef(0)

  useEffect(() => {
    const overlays = resolveChartFairQuarterlyChartOverlays(symbol)
    const widget = widgetRef.current
    if (!widget || chartReadyVersion <= 0) {
      return
    }

    const gen = ++genRef.current
    let cancelled = false

    const readActiveChart = (): ReturnType<IChartingLibraryWidget['activeChart']> | null => {
      // После chartWidget.remove() / смены маршрута _innerAPI уже null.
      if (widgetRef.current !== widget) {
        return null
      }
      try {
        return widget.activeChart()
      } catch {
        return null
      }
    }

    const sync = async () => {
      try {
        const chartApi = readActiveChart()
        if (!chartApi) {
          return
        }

        if (overlays.length === 0) {
          removeAllFairOverlays(chartApi)
          studyIdsRef.current = []
          return
        }

        const keepIds = new Set<EntityId>()
        for (const overlay of overlays) {
          const existingMatch = findFairOverlayStudyId(chartApi, overlay.compareTicker)
          if (existingMatch) {
            keepIds.add(existingMatch)
          }
        }

        removeAllFairOverlays(chartApi, keepIds)
        if (cancelled || gen !== genRef.current) {
          return
        }

        for (const overlay of overlays) {
          if (findFairOverlayStudyId(chartApi, overlay.compareTicker)) {
            continue
          }
          const id = await createFairOverlayStudy(chartApi, overlay)
          if (cancelled || gen !== genRef.current) {
            if (id) {
              try {
                const live = readActiveChart()
                live?.removeEntity(id, { disableUndo: true })
              } catch {
                // ignore
              }
            }
            return
          }
        }

        const live = readActiveChart()
        if (!live) {
          return
        }
        const liveKeep = new Set<EntityId>()
        for (const overlay of overlays) {
          const id = findFairOverlayStudyId(live, overlay.compareTicker)
          if (id) {
            liveKeep.add(id)
          }
        }
        removeAllFairOverlays(live, liveKeep)
        studyIdsRef.current = [...liveKeep]
      } catch (err) {
        if (!cancelled) {
          console.warn('Fair quarterly Overlay:', err)
        }
      }
    }

    void sync()

    return () => {
      cancelled = true
      try {
        const chartApi = readActiveChart()
        if (chartApi) {
          removeAllFairOverlays(chartApi)
        }
      } catch {
        // виджет уже снят при уходе с /arbs
      }
      studyIdsRef.current = []
    }
  }, [widgetRef, chartReadyVersion, symbol])
}
