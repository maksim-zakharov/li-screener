import type { EntityId, IChartWidgetApi } from '@/assets/charting_library'

import type { Alert } from './alerts.types'
import { getAlertIdentity, getAlertPositionLineText } from './alerts.utils'

/** Линия алерта на графике (createShape). */
export interface AlertChartShape {
  /** EntityId drawing */
  id: EntityId
  /** Chart API для removeEntity / setProperties */
  chart: IChartWidgetApi
  /** Текущий снимок алерта (цена обновляется при drag) */
  alert: Alert
}

/** Слушатель изменений алертов для конкретного тикера графика. */
export type AlertChartListener = (alert: Alert, action: 'add' | 'delete') => void

const chartListeners = new Map<string, Set<AlertChartListener>>()
const chartShapes: AlertChartShape[] = []
const chartShapesByIdentity = new Map<string, AlertChartShape>()
const chartShapesByEntityId = new Map<string, AlertChartShape>()

/** Пока true — drawing_event remove от нашего removeEntity игнорируем. */
let suppressDrawingRemove = false

function detachShape(shape: AlertChartShape): void {
  suppressDrawingRemove = true
  try {
    shape.chart.removeEntity(shape.id)
  } catch {
    // ignore
  } finally {
    window.setTimeout(() => {
      suppressDrawingRemove = false
    }, 0)
  }
  const index = chartShapes.indexOf(shape)
  if (index >= 0) {
    chartShapes.splice(index, 1)
  }
  chartShapesByEntityId.delete(String(shape.id))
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
    chartShapesByIdentity.delete(identity)
    chartShapesByEntityId.delete(String(existing.id))
    detachShape(existing)
  }
  const shape: AlertChartShape = { id: entityId, chart, alert: { ...alert } }
  chartShapesByIdentity.set(identity, shape)
  chartShapesByEntityId.set(String(entityId), shape)
  chartShapes.push(shape)
}

/** Удаляет линию алерта с графика. */
export function removeAlertChartLine(alert: Alert): void {
  const identity = getAlertIdentity(alert)
  const shape = chartShapesByIdentity.get(identity)
  if (shape) {
    chartShapesByIdentity.delete(identity)
    detachShape(shape)
    return
  }

  const fallback = chartShapes.find((row) => Math.abs(row.alert.price - alert.price) < 1e-9)
  if (!fallback) {
    return
  }
  for (const [key, value] of chartShapesByIdentity) {
    if (value === fallback) {
      chartShapesByIdentity.delete(key)
      break
    }
  }
  detachShape(fallback)
}

/** Удаляет линии для списка алертов. */
export function removeAlertChartLines(alerts: readonly Alert[]): void {
  for (const alert of alerts) {
    removeAlertChartLine(alert)
  }
}

/** Shape по EntityId (для drawing_event). */
export function findAlertChartShapeByEntityId(entityId: EntityId): AlertChartShape | null {
  return chartShapesByEntityId.get(String(entityId)) ?? null
}

/** true, если remove пришёл от нашего detach. */
export function isAlertChartRemoveSuppressed(): boolean {
  return suppressDrawingRemove
}

/**
 * После drag: обновляет снимок в bridge, текст линии и ключ identity.
 */
export function rebindAlertChartShapePrice(entityId: EntityId, nextAlert: Alert): void {
  const shape = chartShapesByEntityId.get(String(entityId))
  if (!shape) {
    return
  }
  for (const [key, value] of chartShapesByIdentity) {
    if (value === shape) {
      chartShapesByIdentity.delete(key)
      break
    }
  }
  shape.alert = { ...nextAlert }
  chartShapesByIdentity.set(getAlertIdentity(nextAlert), shape)
  try {
    shape.chart.getShapeById(entityId).setProperties({
      text: getAlertPositionLineText(nextAlert),
    })
  } catch {
    // ignore
  }
}

/**
 * Снимает shape из реестра без removeEntity (пользователь уже удалил руками).
 */
export function unregisterAlertChartShapeByEntityId(entityId: EntityId): Alert | null {
  const shape = chartShapesByEntityId.get(String(entityId))
  if (!shape) {
    return null
  }
  chartShapesByEntityId.delete(String(entityId))
  for (const [key, value] of chartShapesByIdentity) {
    if (value === shape) {
      chartShapesByIdentity.delete(key)
      break
    }
  }
  const index = chartShapes.indexOf(shape)
  if (index >= 0) {
    chartShapes.splice(index, 1)
  }
  return shape.alert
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
