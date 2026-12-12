import type { IPositionLineAdapter } from '@/assets/charting_library'

import type { Alert } from './alerts.types'
import { getAlertIdentity, getAlertPositionLineText } from './alerts.utils'

/** Слушатель изменений алертов для конкретного тикера графика. */
export type AlertChartListener = (alert: Alert, action: 'add' | 'delete') => void

const chartListeners = new Map<string, Set<AlertChartListener>>()
const chartLines: IPositionLineAdapter[] = []
const chartLinesByIdentity = new Map<string, IPositionLineAdapter>()

function detachLineAdapter(line: IPositionLineAdapter): void {
  try {
    line.remove()
  } catch {
    // ignore
  }
  const index = chartLines.indexOf(line)
  if (index >= 0) {
    chartLines.splice(index, 1)
  }
}

/** Регистрирует линию алерта на графике. */
export function registerAlertChartLine(line: IPositionLineAdapter, alert: Alert): void {
  const identity = getAlertIdentity(alert)
  const existing = chartLinesByIdentity.get(identity)
  if (existing) {
    detachLineAdapter(existing)
    chartLinesByIdentity.delete(identity)
  }
  chartLinesByIdentity.set(identity, line)
  chartLines.push(line)
}

/** Удаляет линию алерта с графика. */
export function removeAlertChartLine(alert: Alert): void {
  const identity = getAlertIdentity(alert)
  const line = chartLinesByIdentity.get(identity)
  if (line) {
    detachLineAdapter(line)
    chartLinesByIdentity.delete(identity)
    return
  }

  const expectedText = getAlertPositionLineText(alert)
  const fallbackLine = chartLines.find((adapter) => {
    try {
      return Math.abs(adapter.getPrice() - alert.price) < 1e-9 && adapter.getText() === expectedText
    } catch {
      return false
    }
  })
  if (!fallbackLine) {
    return
  }
  detachLineAdapter(fallbackLine)
}

/** Удаляет линии для списка алертов. */
export function removeAlertChartLines(alerts: readonly Alert[]): void {
  for (const alert of alerts) {
    removeAlertChartLine(alert)
  }
}

/** Подписывает график на add/delete алертов по тикеру. */
export function subscribeAlertChart(ticker: string, listener: AlertChartListener): () => void {
  const key = ticker.trim().toUpperCase()
  let bucket = chartListeners.get(key)
  if (!bucket) {
    bucket = new Set()
    chartListeners.set(key, bucket)
  }
  bucket.add(listener)
  return () => {
    bucket?.delete(listener)
    if (bucket && bucket.size === 0) {
      chartListeners.delete(key)
    }
  }
}

/** Уведомляет подписчиков графика об изменении алерта. */
export function notifyAlertChartSubscribers(alert: Alert, action: 'add' | 'delete'): void {
  const key = alert.ticker.trim().toUpperCase()
  chartListeners.get(key)?.forEach((listener) => listener(alert, action))
}
