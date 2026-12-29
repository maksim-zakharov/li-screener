import type { ClusterTapeTwapTapeRow } from '@/ClusterChart/cluster-tape-twap-detect'
import {
  clusterChartTwapPassesMaxIntervalFilter,
  clusterChartTwapPassesMinIntervalFilter,
  clusterChartTwapPassesVolumePerMinFilter,
  normalizeClusterChartTwapMaxIntervalSecInput,
  normalizeClusterChartTwapMinIntervalSecInput,
  normalizeClusterChartTwapMinVolumePerMinInput,
  normalizeClusterChartTwapTargetVolumeInput,
  parseClusterChartTwapMaxIntervalSec,
  parseClusterChartTwapMinIntervalSec,
  parseClusterChartTwapMinVolumePerMin,
  parseClusterChartTwapTargetVolume,
  readClusterChartTwapMaxIntervalSecForSymbol,
  readClusterChartTwapMinIntervalSecForSymbol,
  readClusterChartTwapMinVolumePerMinForSymbol,
  readClusterChartTwapTargetVolumeForSymbol,
  writeClusterChartTwapMaxIntervalSecForSymbol,
  writeClusterChartTwapMinIntervalSecForSymbol,
  writeClusterChartTwapMinVolumePerMinForSymbol,
  writeClusterChartTwapTargetVolumeForSymbol,
} from '@/ClusterChart/cluster-chart-twap-filter'

/** Событие в том же окне после сохранения фильтров TWAP. */
export const SCALP_TWAP_CHART_FILTERS_CHANGE_EVENT = 'li-screener-scalp-twap-filters-change'

/** Строки фильтров TWAP тикера — те же ключи, что на кластерном графике. */
export interface ScalpTwapChartFilterInputs {
  /** Мин. интервал, с */
  minIntervalSecInput: string
  /** Макс. интервал, с */
  maxIntervalSecInput: string
  /** Мин. объём в минуту; пусто — без фильтра */
  minVolumePerMinInput: string
  /** Целевая сумма; 0 — не считать */
  targetVolumeInput: string
}

/** Разобранные фильтры TWAP для списка роботов. */
export interface ScalpTwapChartFilters {
  /** Мин. интервал, с; 0 — без фильтра */
  minIntervalSec: number
  /** Макс. интервал, с; 0 — без фильтра */
  maxIntervalSec: number
  /** Мин. объём в минуту; 0 — без фильтра */
  minVolumePerMin: number
  /** Целевая сумма тикера; 0 — не считать */
  targetSum: number
}

/**
 * Читает фильтры TWAP тикера из тех же localStorage, что кластерный график.
 */
export function readScalpTwapChartFilterInputs(symbol: string): ScalpTwapChartFilterInputs {
  return {
    minIntervalSecInput: readClusterChartTwapMinIntervalSecForSymbol(symbol),
    maxIntervalSecInput: readClusterChartTwapMaxIntervalSecForSymbol(symbol),
    minVolumePerMinInput: readClusterChartTwapMinVolumePerMinForSymbol(symbol),
    targetVolumeInput: readClusterChartTwapTargetVolumeForSymbol(symbol),
  }
}

/**
 * Нормализует ввод фильтров перед сохранением.
 */
export function normalizeScalpTwapChartFilterInputs(
  inputs: ScalpTwapChartFilterInputs,
): ScalpTwapChartFilterInputs {
  return {
    minIntervalSecInput: normalizeClusterChartTwapMinIntervalSecInput(inputs.minIntervalSecInput),
    maxIntervalSecInput: normalizeClusterChartTwapMaxIntervalSecInput(inputs.maxIntervalSecInput),
    minVolumePerMinInput: normalizeClusterChartTwapMinVolumePerMinInput(inputs.minVolumePerMinInput),
    targetVolumeInput: normalizeClusterChartTwapTargetVolumeInput(inputs.targetVolumeInput),
  }
}

/**
 * Парсит строки фильтров в числа для списка роботов.
 */
export function parseScalpTwapChartFilters(inputs: ScalpTwapChartFilterInputs): ScalpTwapChartFilters {
  const normalized = normalizeScalpTwapChartFilterInputs(inputs)
  return {
    minIntervalSec: parseClusterChartTwapMinIntervalSec(normalized.minIntervalSecInput),
    maxIntervalSec: parseClusterChartTwapMaxIntervalSec(normalized.maxIntervalSecInput),
    minVolumePerMin: parseClusterChartTwapMinVolumePerMin(normalized.minVolumePerMinInput),
    targetSum: parseClusterChartTwapTargetVolume(normalized.targetVolumeInput),
  }
}

/**
 * Пишет фильтры TWAP тикера в те же localStorage, что кластерный график.
 */
export function writeScalpTwapChartFilterInputs(
  symbol: string,
  inputs: ScalpTwapChartFilterInputs,
): ScalpTwapChartFilterInputs {
  const next = normalizeScalpTwapChartFilterInputs(inputs)
  writeClusterChartTwapMinIntervalSecForSymbol(symbol, next.minIntervalSecInput)
  writeClusterChartTwapMaxIntervalSecForSymbol(symbol, next.maxIntervalSecInput)
  writeClusterChartTwapMinVolumePerMinForSymbol(symbol, next.minVolumePerMinInput)
  writeClusterChartTwapTargetVolumeForSymbol(symbol, next.targetVolumeInput)
  try {
    window.dispatchEvent(new Event(SCALP_TWAP_CHART_FILTERS_CHANGE_EVENT))
  } catch {
    // ignore
  }
  return next
}

/**
 * Проходит ли робот фильтры интервала и объёма в минуту кластерного графика.
 * Роботов ниже порога объёма в минуту оверлей скрывает: в списке нет серой подсветки.
 */
export function scalpTwapTapeRowPassesChartFilters(
  row: Pick<ClusterTapeTwapTapeRow, 'qty' | 'hits' | 'volumeSum' | 'stepSec'>,
  filters: Pick<ScalpTwapChartFilters, 'minIntervalSec' | 'maxIntervalSec' | 'minVolumePerMin'>,
): boolean {
  const intervalMs = row.stepSec * 1000
  if (!clusterChartTwapPassesMinIntervalFilter({ intervalMs }, filters.minIntervalSec)) return false
  if (!clusterChartTwapPassesMaxIntervalFilter({ intervalMs }, filters.maxIntervalSec)) return false
  return clusterChartTwapPassesVolumePerMinFilter(
    {
      volume: row.qty,
      intervalMs,
      count: row.hits,
      volumeSum: row.volumeSum,
    },
    filters.minVolumePerMin,
  )
}

/**
 * Оставляет роботов, которые проходят фильтры кластерного графика.
 */
export function filterScalpTwapTapeRows(
  rows: readonly ClusterTapeTwapTapeRow[],
  filters: Pick<ScalpTwapChartFilters, 'minIntervalSec' | 'maxIntervalSec' | 'minVolumePerMin'>,
): ClusterTapeTwapTapeRow[] {
  return rows.filter((row) => scalpTwapTapeRowPassesChartFilters(row, filters))
}
