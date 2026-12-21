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
/** Один алерт может быть на нескольких графиках сетки. */
const chartShapesByIdentity = new Map<string, AlertChartShape[]>()
const chartShapesByEntityId = new Map<string, AlertChartShape[]>()

/** Пока > 0 — drawing_event remove от нашего removeEntity игнорируем. */
let suppressDrawingRemoveCount = 0

function entityKey(entityId: EntityId): string {
  return String(entityId)
}

function pushIndexed(map: Map<string, AlertChartShape[]>, key: string, shape: AlertChartShape): void {
  const bucket = map.get(key)
  if (bucket) {
    bucket.push(shape)
    return
  }
  map.set(key, [shape])
}

function dropIndexed(map: Map<string, AlertChartShape[]>, key: string, shape: AlertChartShape): void {
  const bucket = map.get(key)
  if (!bucket) {
    return
  }
  const next = bucket.filter((row) => row !== shape)
  if (next.length === 0) {
    map.delete(key)
    return
  }
  map.set(key, next)
}

function forgetShape(shape: AlertChartShape): void {
  const index = chartShapes.indexOf(shape)
  if (index >= 0) {
    chartShapes.splice(index, 1)
  }
  dropIndexed(chartShapesByIdentity, getAlertIdentity(shape.alert), shape)
  dropIndexed(chartShapesByEntityId, entityKey(shape.id), shape)
}

function detachShape(shape: AlertChartShape): void {
  suppressDrawingRemoveCount += 1
  try {
    shape.chart.removeEntity(shape.id)
  } catch {
    // ignore
  } finally {
    globalThis.setTimeout(() => {
      suppressDrawingRemoveCount = Math.max(0, suppressDrawingRemoveCount - 1)
    }, 0)
  }
  forgetShape(shape)
}

function shapesForIdentity(identity: string): AlertChartShape[] {
  return [...(chartShapesByIdentity.get(identity) ?? [])]
}

function applyShapePrice(shape: AlertChartShape, nextAlert: Alert, moveLine: boolean): void {
  shape.alert = { ...nextAlert }
  try {
    const api = shape.chart.getShapeById(shape.id)
    api.setProperties({
      text: getAlertPositionLineText(nextAlert),
    })
    if (moveLine) {
      const points = api.getPoints()
      const time = points?.[0]?.time
      if (time != null) {
        api.setPoints([{ time, price: nextAlert.price }])
      }
    }
  } catch {
    // ignore
  }
}

/** Регистрирует shape-линию алерта на графике. На одном chart старая линия того же алерта снимается. */
export function registerAlertChartLine(
  chart: IChartWidgetApi,
  entityId: EntityId,
  alert: Alert,
): void {
  const identity = getAlertIdentity(alert)
  const existingOnChart = (chartShapesByIdentity.get(identity) ?? []).filter((row) => row.chart === chart)
  for (const existing of existingOnChart) {
    detachShape(existing)
  }
  const shape: AlertChartShape = { id: entityId, chart, alert: { ...alert } }
  pushIndexed(chartShapesByIdentity, identity, shape)
  pushIndexed(chartShapesByEntityId, entityKey(entityId), shape)
  chartShapes.push(shape)
}

/** Удаляет линии алерта со всех графиков. */
export function removeAlertChartLine(alert: Alert): void {
  const identity = getAlertIdentity(alert)
  const shapes = shapesForIdentity(identity)
  if (shapes.length > 0) {
    for (const shape of shapes) {
      detachShape(shape)
    }
    return
  }

  const fallback = chartShapes.filter((row) => Math.abs(row.alert.price - alert.price) < 1e-9)
  for (const shape of fallback) {
    detachShape(shape)
  }
}

/** Удаляет линии для списка алертов со всех графиков. */
export function removeAlertChartLines(alerts: readonly Alert[]): void {
  for (const alert of alerts) {
    removeAlertChartLine(alert)
  }
}

/** Снимает линии указанных алертов только с одного chart. */
export function removeAlertChartLinesOnChart(chart: IChartWidgetApi, alerts: readonly Alert[]): void {
  for (const alert of alerts) {
    const identity = getAlertIdentity(alert)
    const shapes = (chartShapesByIdentity.get(identity) ?? []).filter((row) => row.chart === chart)
    for (const shape of shapes) {
      detachShape(shape)
    }
  }
}

/** Снимает все зарегистрированные линии с переданных chart (unmount виджета). */
export function removeAlertChartShapesOnCharts(charts: readonly IChartWidgetApi[]): void {
  const chartSet = new Set(charts)
  const shapes = chartShapes.filter((row) => chartSet.has(row.chart))
  for (const shape of shapes) {
    detachShape(shape)
  }
}

/** Shape по EntityId (для drawing_event). */
export function findAlertChartShapeByEntityId(
  entityId: EntityId,
  charts?: readonly IChartWidgetApi[],
): AlertChartShape | null {
  const bucket = chartShapesByEntityId.get(entityKey(entityId)) ?? []
  if (!charts || charts.length === 0) {
    return bucket[0] ?? null
  }
  const chartSet = new Set(charts)
  return bucket.find((row) => chartSet.has(row.chart)) ?? null
}

/** true, если remove пришёл от нашего detach. */
export function isAlertChartRemoveSuppressed(): boolean {
  return suppressDrawingRemoveCount > 0
}

/**
 * После drag: обновляет снимок в bridge, текст/цену линии на всех графиках алерта.
 */
export function rebindAlertChartShapePrice(
  entityId: EntityId,
  nextAlert: Alert,
  charts?: readonly IChartWidgetApi[],
): void {
  const dragged = findAlertChartShapeByEntityId(entityId, charts)
  if (!dragged) {
    return
  }
  const previousIdentity = getAlertIdentity(dragged.alert)
  const siblings = shapesForIdentity(previousIdentity)
  for (const shape of siblings) {
    dropIndexed(chartShapesByIdentity, previousIdentity, shape)
  }
  const nextIdentity = getAlertIdentity(nextAlert)
  for (const shape of siblings) {
    applyShapePrice(shape, nextAlert, shape.id !== entityId)
    pushIndexed(chartShapesByIdentity, nextIdentity, shape)
  }
}

/**
 * Снимает shape из реестра без removeEntity (пользователь уже удалил руками).
 */
export function unregisterAlertChartShapeByEntityId(
  entityId: EntityId,
  charts?: readonly IChartWidgetApi[],
): Alert | null {
  const shape = findAlertChartShapeByEntityId(entityId, charts)
  if (!shape) {
    return null
  }
  forgetShape(shape)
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
