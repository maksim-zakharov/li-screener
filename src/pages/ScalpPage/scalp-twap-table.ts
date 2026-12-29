import type { ClusterTapeTwapTapeRow } from '@/ClusterChart/cluster-tape-twap-detect'
import type { ClusterChartTradeSide } from '@/ClusterChart/cluster-chart-types'

/** Строка таблицы TWAP на скальпе: один робот. */
export interface ScalpTwapTableRow {
  /** Время старта робота, мс */
  timeMs: number
  /** Время последнего удара, мс */
  lastTimeMs: number
  /** Лот робота */
  qty: number
  /** Сторона */
  side: ClusterChartTradeSide
  /** Шаг серии, сек */
  stepSec: number
  /** Число ударов робота */
  hits: number
  /** Сумма лотов серии: сколько робот уже отбил */
  volumeSum: number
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
    const tableRow = {
      timeMs: row.timeMs,
      lastTimeMs: row.lastTimeMs,
      qty: row.qty,
      side: row.side,
      stepSec: row.stepSec,
      hits: row.hits,
      volumeSum: row.volumeSum > 0 ? row.volumeSum : row.qty * row.hits,
      seriesId: row.seriesId,
    }
    if (last && last.stepSec === row.stepSec && last.side === row.side) {
      last.rows.push(tableRow)
      continue
    }
    groups.push({ seriesId: row.seriesId, stepSec: row.stepSec, side: row.side, rows: [tableRow] })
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
 * Разворачивает группы в строки canvas: у каждого робота свой шаг в секундах.
 */
export function flattenScalpTwapTableGroups(groups: readonly ScalpTwapTableGroup[]): ScalpTwapFlatRow[] {
  const out: ScalpTwapFlatRow[] = []
  for (const group of groups) {
    group.rows.forEach((row, index) => {
      out.push({
        row,
        stepSec: row.stepSec,
        groupSize: group.rows.length,
        groupOffset: index,
      })
    })
  }
  return out
}

/**
 * Время старта робота: ЧЧ:ММ:СС.ммм в локальной зоне.
 */
export function formatScalpTwapTime(timeMs: number): string {
  const date = new Date(timeMs)
  const pad = (value: number, width: number) => String(value).padStart(width, '0')
  return `${pad(date.getHours(), 2)}:${pad(date.getMinutes(), 2)}:${pad(date.getSeconds(), 2)}.${pad(date.getMilliseconds(), 3)}`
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

/**
 * Удары робота: ×N, как на кластерном графике.
 */
export function formatScalpTwapHits(hits: number): string {
  if (!Number.isFinite(hits) || hits <= 0) return ''
  return `×${Math.floor(hits)}`
}

/**
 * Сумма лотов серии без лишних нулей.
 */
export function formatScalpTwapSum(volumeSum: number): string {
  if (!Number.isFinite(volumeSum) || volumeSum <= 0) return '—'
  return Number.isInteger(volumeSum) ? String(volumeSum) : String(Math.round(volumeSum * 100) / 100)
}

/**
 * Время достижения цели: ЧЧ:ММ:СС.
 */
export function formatScalpTwapEta(etaMs: number | null): string {
  if (etaMs == null || !(etaMs > 0)) return '—'
  const date = new Date(etaMs)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
