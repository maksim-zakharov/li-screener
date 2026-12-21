import { useEffect, type MutableRefObject } from 'react'
import type { EntityId, IChartingLibraryWidget, IChartWidgetApi } from '@/assets/charting_library'
import { createAlertPositionLine } from '@/chart/create-alert-position-line'
import {
  listStableWidgetCharts,
  resetStableWidgetCharts,
} from '@/chart/stable-widget-charts'
import {
  alertsStoreApi,
  canonicalizeAlertChartTicker,
  findAlertChartShapeByEntityId,
  isAlertChartRemoveSuppressed,
  rebindAlertChartShapePrice,
  registerAlertChartLine,
  removeAlertChartLine,
  removeAlertChartLinesOnChart,
  removeAlertChartShapesOnCharts,
  subscribeAlertChart,
  unregisterAlertChartShapeByEntityId,
  type Alert,
} from '@/stores/alerts'

/** Тикер ячейки: symbol() графика, иначе fallback виджета. */
function resolveChartTicker(chart: IChartWidgetApi, fallback: string): string {
  let raw = ''
  try {
    raw = String(chart.symbol?.() ?? '').trim()
  } catch {
    raw = ''
  }
  return canonicalizeAlertChartTicker(raw, fallback ? [fallback] : undefined, fallback)
}

/**
 * Рисует horizontal_line алертов на всех графиках сетки, drag → store, remove → восстановить.
 */
export function useChartAlertLines(
  widgetRef: MutableRefObject<IChartingLibraryWidget | null>,
  symbol: string,
  chartReadyVersion: number,
): void {
  useEffect(() => {
    const chartWidget = widgetRef.current
    const fallbackTicker = symbol.trim()
    if (!fallbackTicker || !chartWidget || chartReadyVersion <= 0) {
      return
    }

    let cancelled = false
    let unsubscribe: (() => void) | null = null
    const symbolUnsubs: Array<() => void> = []
    const layoutTimers: number[] = []

    const widgetCharts = () => listStableWidgetCharts(chartWidget)

    const paintChart = async (chartApi: IChartWidgetApi) => {
      const ticker = resolveChartTicker(chartApi, fallbackTicker)
      if (!ticker) {
        return
      }
      const alerts = alertsStoreApi.getAlertsByTicker(ticker, true)
      removeAlertChartLinesOnChart(chartApi, alertsStoreApi.getAlertsByTicker(ticker, false))
      for (const alert of alerts) {
        if (cancelled) return
        const entityId = await createAlertPositionLine(chartApi, alert)
        if (entityId) {
          registerAlertChartLine(chartApi, entityId, alert)
        }
      }
    }

    const paintAlerts = async () => {
      try {
        const charts = widgetCharts()
        for (const chartApi of charts) {
          if (cancelled) return
          await paintChart(chartApi)
        }
      } catch (error) {
        console.warn('Не удалось обновить линии алертов', error)
      }
    }

    const chartsForAlert = (alert: Alert): IChartWidgetApi[] => {
      const charts = widgetCharts()
      return charts.filter((chartApi) => {
        const ticker = resolveChartTicker(chartApi, fallbackTicker)
        return canonicalizeAlertChartTicker(alert.ticker, [ticker], ticker).toUpperCase() === ticker.toUpperCase()
      })
    }

    const onAlertChange = (alert: Alert, action: 'add' | 'delete') => {
      if (cancelled) return
      if (action === 'delete') {
        removeAlertChartLine(alert)
        return
      }
      void (async () => {
        try {
          const targets = chartsForAlert(alert)
          for (const chartApi of targets) {
            if (cancelled) return
            const entityId = await createAlertPositionLine(chartApi, alert)
            if (entityId) {
              registerAlertChartLine(chartApi, entityId, alert)
            }
          }
        } catch (error) {
          console.warn('Не удалось добавить линию алерта', error)
        }
      })()
    }

    const resubscribe = () => {
      unsubscribe?.()
      const tickers = new Set<string>()
      tickers.add(fallbackTicker)
      for (const chartApi of widgetCharts()) {
        const ticker = resolveChartTicker(chartApi, fallbackTicker)
        if (ticker) {
          tickers.add(ticker)
        }
      }
      const unsubs = [...tickers].map((ticker) => subscribeAlertChart(ticker, onAlertChange))
      unsubscribe = () => {
        for (const unsub of unsubs) unsub()
      }
    }

    const bindSymbolListeners = () => {
      for (const unsub of symbolUnsubs) {
        unsub()
      }
      symbolUnsubs.length = 0
      for (const chartApi of widgetCharts()) {
        try {
          const subscription = chartApi.onSymbolChanged()
          const handler = () => {
            if (cancelled) return
            resubscribe()
            void paintAlerts()
          }
          subscription.subscribe(null, handler)
          symbolUnsubs.push(() => {
            try {
              subscription.unsubscribe(null, handler)
            } catch {
              // ignore
            }
          })
        } catch {
          // ignore
        }
      }
    }

    const refreshGrid = () => {
      if (cancelled) return
      bindSymbolListeners()
      resubscribe()
      void paintAlerts()
    }

    const handleDrawingEvent = (entityId: EntityId, eventType: string) => {
      if (cancelled) {
        return
      }

      const charts = widgetCharts()

      if (eventType === 'remove') {
        if (isAlertChartRemoveSuppressed()) {
          return
        }
        const removedShapeChart = findAlertChartShapeByEntityId(entityId, charts)?.chart ?? null
        const removedAlert = unregisterAlertChartShapeByEntityId(entityId, charts)
        if (!removedAlert || removedAlert.enabled === false) {
          return
        }
        // Пользователь снёс линию с графика — возвращаем из store.
        void (async () => {
          try {
            const chartApi = removedShapeChart ?? chartWidget.activeChart()
            if (!chartApi || cancelled) return
            const nextId = await createAlertPositionLine(chartApi, removedAlert)
            if (nextId) {
              registerAlertChartLine(chartApi, nextId, removedAlert)
            }
          } catch (error) {
            console.warn('Не удалось восстановить линию алерта', error)
          }
        })()
        return
      }

      if (eventType !== 'points_changed' && eventType !== 'move') {
        return
      }

      window.setTimeout(() => {
        if (cancelled) {
          return
        }
        const shape = findAlertChartShapeByEntityId(entityId, charts)
        if (!shape) {
          return
        }
        try {
          const points = shape.chart.getShapeById(entityId).getPoints()
          const newPrice = points?.[0]?.price
          if (newPrice === undefined || !Number.isFinite(newPrice)) {
            return
          }
          if (Math.abs(newPrice - shape.alert.price) < 1e-9) {
            return
          }
          const updated = alertsStoreApi.updateAlertPrice(shape.alert, newPrice)
          if (updated) {
            rebindAlertChartShapePrice(entityId, updated, charts)
          }
        } catch {
          // ignore
        }
      }, 50)
    }

    const refreshAfterLayout = () => {
      if (cancelled) return
      const previous = widgetCharts()
      removeAlertChartShapesOnCharts(previous)
      resetStableWidgetCharts(chartWidget)
      refreshGrid()
    }

    const handleLayoutChanged = () => {
      layoutTimers.push(window.setTimeout(refreshAfterLayout, 0))
      layoutTimers.push(window.setTimeout(refreshAfterLayout, 120))
      layoutTimers.push(window.setTimeout(refreshAfterLayout, 400))
    }

    refreshGrid()
    try {
      chartWidget.subscribe('drawing_event', handleDrawingEvent)
    } catch (error) {
      console.warn('drawing_event для алертов:', error)
    }
    try {
      chartWidget.subscribe('layout_changed', handleLayoutChanged)
    } catch (error) {
      console.warn('layout_changed для алертов:', error)
    }

    return () => {
      cancelled = true
      unsubscribe?.()
      for (const unsub of symbolUnsubs) {
        unsub()
      }
      for (const timer of layoutTimers) {
        window.clearTimeout(timer)
      }
      try {
        chartWidget.unsubscribe('drawing_event', handleDrawingEvent)
      } catch {
        // ignore
      }
      try {
        chartWidget.unsubscribe('layout_changed', handleLayoutChanged)
      } catch {
        // ignore
      }
      removeAlertChartShapesOnCharts(widgetCharts())
      resetStableWidgetCharts(chartWidget)
    }
  }, [widgetRef, symbol, chartReadyVersion])
}
