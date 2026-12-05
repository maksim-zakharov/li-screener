import type { ScalpingOrderbookQtyFormat } from '@/ClusterChart/deps/Scalping/scalping-orderbook-tape-utils'
import { SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS } from '@/ClusterChart/deps/Scalping/scalping-orderbook-tape-utils'

/** localStorage: агрегация тиков ленты, мс. */
const AGGREGATE_MS_KEY = 'cluster-chart-tape-aggregate-ms'

/** localStorage: формат объёма ленты. */
const QTY_FORMAT_KEY = 'cluster-chart-tape-qty-format'

/** localStorage: мин. объём шарика ленты (строка). */
const MIN_VOLUME_KEY = 'cluster-chart-tape-min-volume'

/** localStorage: скрывать тики ниже порога (иначе — кружок без цифр). */
const HIDE_FILTERED_KEY = 'cluster-chart-tape-hide-filtered'

/** Окно агрегации тиков по умолчанию, мс (как в скальперском стакане). */
export const CLUSTER_CHART_TAPE_DEFAULT_AGGREGATE_MS = SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS

/** Мин. окно агрегации, мс (0 — без склейки). */
export const CLUSTER_CHART_TAPE_MIN_AGGREGATE_MS = 0

/** Макс. окно агрегации, мс. */
export const CLUSTER_CHART_TAPE_MAX_AGGREGATE_MS = 300

/** Шаг слайдера агрегации, мс. */
export const CLUSTER_CHART_TAPE_AGGREGATE_STEP_MS = 50

/** Формат объёма ленты по умолчанию. */
export const CLUSTER_CHART_TAPE_DEFAULT_QTY_FORMAT: ScalpingOrderbookQtyFormat = 'exact'

/**
 * Нормализует окно агрегации тиков ленты: 0…300, шаг 50.
 */
export function normalizeClusterChartTapeAggregateMs(
  raw: unknown,
  fallback: number = CLUSTER_CHART_TAPE_DEFAULT_AGGREGATE_MS,
): number {
  const parsed = typeof raw === 'number' ? raw : Number(raw)
  const n = Number.isFinite(parsed)
    ? parsed
    : Number.isFinite(fallback)
      ? fallback
      : CLUSTER_CHART_TAPE_DEFAULT_AGGREGATE_MS
  const step = CLUSTER_CHART_TAPE_AGGREGATE_STEP_MS
  const stepped = Math.round(n / step) * step
  const clamped = Math.min(
    CLUSTER_CHART_TAPE_MAX_AGGREGATE_MS,
    Math.max(CLUSTER_CHART_TAPE_MIN_AGGREGATE_MS, stepped),
  )
  return clamped === 0 ? 0 : clamped
}

/**
 * Нормализует формат объёма ленты.
 */
export function normalizeClusterChartTapeQtyFormat(
  raw: unknown,
  fallback: ScalpingOrderbookQtyFormat = CLUSTER_CHART_TAPE_DEFAULT_QTY_FORMAT,
): ScalpingOrderbookQtyFormat {
  return raw === 'exact' || raw === 'compact' ? raw : fallback
}

/**
 * Нормализует строку фильтра мин. объёма ленты (> 0 или пусто).
 */
export function normalizeClusterChartTapeMinVolumeInput(raw: unknown): string {
  if (raw == null) return ''
  const trimmed = String(raw).trim()
  if (!trimmed) return ''
  const n = Number(trimmed.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? trimmed : ''
}

/**
 * Читает агрегацию тиков ленты из localStorage.
 */
export function readClusterChartTapeAggregateMs(): number {
  try {
    return normalizeClusterChartTapeAggregateMs(localStorage.getItem(AGGREGATE_MS_KEY))
  } catch {
    return CLUSTER_CHART_TAPE_DEFAULT_AGGREGATE_MS
  }
}

/**
 * Пишет агрегацию тиков ленты.
 */
export function writeClusterChartTapeAggregateMs(value: number): void {
  try {
    localStorage.setItem(
      AGGREGATE_MS_KEY,
      String(normalizeClusterChartTapeAggregateMs(value)),
    )
  } catch {
    // quota / private mode
  }
}

/**
 * Читает формат объёма ленты.
 */
export function readClusterChartTapeQtyFormat(): ScalpingOrderbookQtyFormat {
  try {
    return normalizeClusterChartTapeQtyFormat(localStorage.getItem(QTY_FORMAT_KEY))
  } catch {
    return CLUSTER_CHART_TAPE_DEFAULT_QTY_FORMAT
  }
}

/**
 * Пишет формат объёма ленты.
 */
export function writeClusterChartTapeQtyFormat(value: ScalpingOrderbookQtyFormat): void {
  try {
    localStorage.setItem(QTY_FORMAT_KEY, normalizeClusterChartTapeQtyFormat(value))
  } catch {
    // quota / private mode
  }
}

/**
 * Читает фильтр мин. объёма ленты.
 */
export function readClusterChartTapeMinVolumeInput(): string {
  try {
    return normalizeClusterChartTapeMinVolumeInput(localStorage.getItem(MIN_VOLUME_KEY))
  } catch {
    return ''
  }
}

/**
 * Пишет фильтр мин. объёма ленты.
 */
export function writeClusterChartTapeMinVolumeInput(value: string): void {
  try {
    const normalized = normalizeClusterChartTapeMinVolumeInput(value)
    if (!normalized) localStorage.removeItem(MIN_VOLUME_KEY)
    else localStorage.setItem(MIN_VOLUME_KEY, normalized)
  } catch {
    // quota / private mode
  }
}

/**
 * По умолчанию не скрывать: ниже порога — кружки/овалы без цифр.
 * Свитч «Скрывать отфильтрованные» полностью убирает их.
 */
export const CLUSTER_CHART_TAPE_DEFAULT_HIDE_FILTERED = false

/**
 * Нормализует флаг «скрывать отфильтрованные тики».
 */
export function normalizeClusterChartTapeHideFiltered(
  raw: unknown,
  fallback: boolean = CLUSTER_CHART_TAPE_DEFAULT_HIDE_FILTERED,
): boolean {
  if (raw === true || raw === '1' || raw === 'true') return true
  if (raw === false || raw === '0' || raw === 'false') return false
  return fallback
}

/**
 * Читает «скрывать отфильтрованные тики».
 */
export function readClusterChartTapeHideFiltered(): boolean {
  try {
    const raw = localStorage.getItem(HIDE_FILTERED_KEY)
    if (raw == null) return CLUSTER_CHART_TAPE_DEFAULT_HIDE_FILTERED
    return normalizeClusterChartTapeHideFiltered(raw)
  } catch {
    return CLUSTER_CHART_TAPE_DEFAULT_HIDE_FILTERED
  }
}

/**
 * Пишет «скрывать отфильтрованные тики».
 */
export function writeClusterChartTapeHideFiltered(value: boolean): void {
  try {
    localStorage.setItem(HIDE_FILTERED_KEY, value ? '1' : '0')
  } catch {
    // quota / private mode
  }
}
