import type { ClusterTapeTwapTapeRow } from '@/ClusterChart/cluster-tape-twap-detect'
import type { ClusterChartTradeSide } from '@/ClusterChart/cluster-chart-types'

/** Строка таблицы TWAP на скальпе: один робот. */
export interface ScalpTwapTableRow {
  /** Время последнего удара, мс */
  timeMs: number
  /** Лот робота */
  qty: number
  /** Сторона */
  side: ClusterChartTradeSide
  /** Шаг серии, сек */
  stepSec: number
  /** Id серии */
  seriesId: string
}

/** Блок соседних роботов с одним шагом: шаг рисуется rowspan. */
export interface ScalpTwapTableGroup {
  /** Id первой серии блока */
  seriesId: string
  /** Шаг, сек */
  stepSec: number
  /** Сторона блока */
  side: ClusterChartTradeSide
  /** Строки блока */
  rows: ScalpTwapTableRow[]
}

/** Плоская строка canvas-таблицы с данными rowspan шага. */
export interface ScalpTwapFlatRow {
  /** Робот */
  row: ScalpTwapTableRow
  /** Шаг серии; только у первой строки группы */
  stepSec: number | null
  /** Число строк в группе */
  groupSize: number
  /** Смещение строки внутри группы */
  groupOffset: number
}

/**
 * Склеивает соседних роботов с одним шагом и стороной, как колонка «Шаг, с» на скрине.
 */
export function groupScalpTwapTableRows(rows: readonly ClusterTapeTwapTapeRow[]): ScalpTwapTableGroup[] {
  const groups: ScalpTwapTableGroup[] = []
  for (const row of rows) {
    const last = groups[groups.length - 1]
    if (last && last.stepSec === row.stepSec && last.side === row.side) {
      last.rows.push(row)
      continue
    }
    groups.push({ seriesId: row.seriesId, stepSec: row.stepSec, side: row.side, rows: [row] })
  }
  return groups
}

/**
 * Новые сверху, старые снизу: группы и роботы внутри группы.
 */
export function reverseScalpTwapTableGroupsNewestFirst(
  groups: readonly ScalpTwapTableGroup[],
): ScalpTwapTableGroup[] {
  return groups
    .slice()
    .reverse()
    .map((group) => ({
      seriesId: group.seriesId,
      stepSec: group.stepSec,
      side: group.side,
      rows: group.rows.slice().reverse(),
    }))
}

/**
 * Разворачивает группы в строки canvas: шаг только у первой строки блока.
 */
export function flattenScalpTwapTableGroups(groups: readonly ScalpTwapTableGroup[]): ScalpTwapFlatRow[] {
  const out: ScalpTwapFlatRow[] = []
  for (const group of groups) {
    group.rows.forEach((row, index) => {
      out.push({
        row,
        stepSec: index === 0 ? group.stepSec : null,
        groupSize: group.rows.length,
        groupOffset: index,
      })
    })
  }
  return out
}

/**
 * Время последнего удара робота: ЧЧ:ММ:СС.ммм по Москве.
 */
export function formatScalpTwapTime(timeMs: number): string {
  const date = new Date(timeMs)
  const parts = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00'
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'
  const second = parts.find((part) => part.type === 'second')?.value ?? '00'
  const ms = String(date.getMilliseconds()).padStart(3, '0')
  return `${hour}:${minute}:${second}.${ms}`
}

/**
 * Шаг серии с тремя знаками, как на скрине.
 */
export function formatScalpTwapStep(stepSec: number): string {
  if (!Number.isFinite(stepSec)) return ''
  return stepSec.toFixed(3)
}

/**
 * Лот робота без лишних нулей.
 */
export function formatScalpTwapQty(qty: number): string {
  if (!Number.isFinite(qty)) return ''
  return Number.isInteger(qty) ? String(qty) : String(qty)
}
