import { useEffect, type MutableRefObject } from 'react'
import type { IChartingLibraryWidget } from '@/assets/charting_library'
import { createAlertPositionLine } from '@/chart/create-alert-position-line'
import {
  alertsStoreApi,
  registerAlertChartLine,
  removeAlertChartLine,
  removeAlertChartLines,
  subscribeAlertChart,
  type Alert,
} from '@/stores/alerts'

/**
 * Рисует locked horizontal_line алертов на activeChart и подписан на store.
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

    unsubscribe = subscribeAlertChart(ticker, onAlertChange)
    void paintAlerts()

    return () => {
      cancelled = true
      unsubscribe?.()
      removeAlertChartLines(alertsStoreApi.getAlertsByTicker(ticker, false))
    }
  }, [widgetRef, symbol, chartReadyVersion])
}
