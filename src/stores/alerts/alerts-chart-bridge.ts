import type { EntityId, IChartWidgetApi } from '@/assets/charting_library'

import type { Alert } from './alerts.types'
import { getAlertIdentity } from './alerts.utils'

/** Линия алерта на графике (createShape). */
interface AlertChartShape {
  /** EntityId drawing */
  id: EntityId
  /** Chart API для removeEntity */
  chart: IChartWidgetApi
  /** Цена для fallback-поиска */
  price: number
}

/** Слушатель изменений алертов для конкретного тикера графика. */
export type AlertChartListener = (alert: Alert, action: 'add' | 'delete') => void

const chartListeners = new Map<string, Set<AlertChartListener>>()
const chartShapes: AlertChartShape[] = []
const chartShapesByIdentity = new Map<string, AlertChartShape>()

function detachShape(shape: AlertChartShape): void {
  try {
    shape.chart.removeEntity(shape.id)
  } catch {
    // ignore
  }
  const index = chartShapes.indexOf(shape)
  if (index >= 0) {
    chartShapes.splice(index, 1)
  }
}

/** Регистрирует shape-линию алерта на графике. */
export function registerAlertChartLine(
  chart: IChartWidgetApi,
  entityId: EntityId,
  alert: Alert,
): void {
  const identity = getAlertIdentity(alert)
  const existing = chartShapesByIdentity.get(identity)
  if (existing) {
    detachShape(existing)
    chartShapesByIdentity.delete(identity)
  }
  const shape: AlertChartShape = { id: entityId, chart, price: alert.price }
  chartShapesByIdentity.set(identity, shape)
  chartShapes.push(shape)
}

/** Удаляет линию алерта с графика. */
export function removeAlertChartLine(alert: Alert): void {
  const identity = getAlertIdentity(alert)
  const shape = chartShapesByIdentity.get(identity)
  if (shape) {
    detachShape(shape)
    chartShapesByIdentity.delete(identity)
    return
  }

  const fallback = chartShapes.find((row) => Math.abs(row.price - alert.price) < 1e-9)
  if (!fallback) {
    return
  }
  detachShape(fallback)
  for (const [key, value] of chartShapesByIdentity) {
    if (value === fallback) {
      chartShapesByIdentity.delete(key)
      break
    }
  }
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
