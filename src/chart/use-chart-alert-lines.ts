import { useEffect, type MutableRefObject } from 'react'
import type { EntityId, IChartingLibraryWidget } from '@/assets/charting_library'
import { createAlertPositionLine } from '@/chart/create-alert-position-line'
import {
  alertsStoreApi,
  findAlertChartShapeByEntityId,
  isAlertChartRemoveSuppressed,
  rebindAlertChartShapePrice,
  registerAlertChartLine,
  removeAlertChartLine,
  removeAlertChartLines,
  subscribeAlertChart,
  unregisterAlertChartShapeByEntityId,
  type Alert,
} from '@/stores/alerts'

/**
 * Рисует horizontal_line алертов на activeChart, drag → store, remove → восстановить.
 */
export function useChartAlertLines(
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

    let cancelled = false
    let unsubscribe: (() => void) | null = null

    const paintAlerts = async () => {
      try {
        const chartApi = chartWidget.activeChart()
        if (!chartApi || cancelled) {
          return
        }
        const alerts = alertsStoreApi.getAlertsByTicker(ticker, true)
        removeAlertChartLines(alertsStoreApi.getAlertsByTicker(ticker, false))
        for (const alert of alerts) {
          if (cancelled) return
          const entityId = await createAlertPositionLine(chartApi, alert)
          if (entityId) {
            registerAlertChartLine(chartApi, entityId, alert)
          }
        }
      } catch (error) {
        console.warn('Не удалось обновить линии алертов', error)
      }
    }

    const onAlertChange = (alert: Alert, action: 'add' | 'delete') => {
      if (cancelled) return
      if (action === 'delete') {
        removeAlertChartLine(alert)
        return
      }
      void (async () => {
        try {
          const chartApi = chartWidget.activeChart()
          if (!chartApi || cancelled) return
          const entityId = await createAlertPositionLine(chartApi, alert)
          if (entityId) {
            registerAlertChartLine(chartApi, entityId, alert)
          }
        } catch (error) {
          console.warn('Не удалось добавить линию алерта', error)
        }
      })()
    }

    const handleDrawingEvent = (entityId: EntityId, eventType: string) => {
      if (cancelled) {
        return
      }

      if (eventType === 'remove') {
        if (isAlertChartRemoveSuppressed()) {
          return
        }
        const removedAlert = unregisterAlertChartShapeByEntityId(entityId)
        if (!removedAlert || removedAlert.enabled === false) {
          return
        }
        // Пользователь снёс линию с графика — возвращаем из store.
        void (async () => {
          try {
            const chartApi = chartWidget.activeChart()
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
        const shape = findAlertChartShapeByEntityId(entityId)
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
            rebindAlertChartShapePrice(entityId, updated)
          }
        } catch {
          // ignore
        }
      }, 50)
    }

    unsubscribe = subscribeAlertChart(ticker, onAlertChange)
    try {
      chartWidget.subscribe('drawing_event', handleDrawingEvent)
    } catch (error) {
      console.warn('drawing_event для алертов:', error)
    }
    void paintAlerts()

    return () => {
      cancelled = true
      unsubscribe?.()
      try {
        chartWidget.unsubscribe('drawing_event', handleDrawingEvent)
      } catch {
        // ignore
      }
      removeAlertChartLines(alertsStoreApi.getAlertsByTicker(ticker, false))
    }
  }, [widgetRef, symbol, chartReadyVersion])
}
