// @ts-nocheck
import type { BacktestingChartPositionMarker } from './backtesting-chart-positions';

/** Сколько баров грузим сразу (хвост ряда) */
export const BACKTESTING_SPREAD_CHART_INITIAL_BARS = 400;

/** Запас слева/справа от видимой области до догрузки */
export const BACKTESTING_SPREAD_CHART_EXPAND_THRESHOLD = 40;

/** Сколько баров догружаем за один скролл к краю */
export const BACKTESTING_SPREAD_CHART_CHUNK_BARS = 400;

/** Загруженное окно индексов в полном ряду `[from, toExclusive)` */
export interface SpreadChartLoadedWindow {
  /** Индекс первой загруженной точки */
  fromIndex: number;
  /** Индекс после последней загруженной точки */
  toIndexExclusive: number;
}

/** Видимый logical range lightweight-charts */
export interface SpreadChartVisibleLogicalRange {
  /** Левый край */
  from: number;
  /** Правый край */
  to: number;
}

/** Стартовое окно: хвост ряда */
export function createInitialSpreadChartWindow(
  barCount: number,
  initialBars: number = BACKTESTING_SPREAD_CHART_INITIAL_BARS,
): SpreadChartLoadedWindow {
  if (barCount <= 0) {
    return { fromIndex: 0, toIndexExclusive: 0 };
  }
  const fromIndex = Math.max(0, barCount - Math.max(1, initialBars));
  return { fromIndex, toIndexExclusive: barCount };
}

/** Срез точек по окну */
export function sliceSpreadChartByWindow<T>(points: readonly T[], window: SpreadChartLoadedWindow): T[] {
  if (points.length === 0 || window.toIndexExclusive <= window.fromIndex) {
    return [];
  }
  const from = Math.max(0, Math.min(window.fromIndex, points.length));
  const to = Math.max(from, Math.min(window.toIndexExclusive, points.length));
  return points.slice(from, to);
}

/** Нужно ли догрузить бары слева */
export function shouldExpandSpreadChartWindowLeft(
  visible: SpreadChartVisibleLogicalRange | null,
  threshold: number = BACKTESTING_SPREAD_CHART_EXPAND_THRESHOLD,
): boolean {
  if (visible == null || !Number.isFinite(visible.from)) {
    return false;
  }
  return visible.from < threshold;
}

/** Нужно ли догрузить бары справа */
export function shouldExpandSpreadChartWindowRight(
  visible: SpreadChartVisibleLogicalRange | null,
  loadedBarCount: number,
  threshold: number = BACKTESTING_SPREAD_CHART_EXPAND_THRESHOLD,
): boolean {
  if (visible == null || !Number.isFinite(visible.to) || loadedBarCount <= 0) {
    return false;
  }
  return visible.to > loadedBarCount - threshold;
}

/**
 * Расширяет окно влево. `shift` — на сколько выросли индексы слева
 * (нужно сдвинуть visibleLogicalRange после setData).
 */
export function expandSpreadChartWindowLeft(
  window: SpreadChartLoadedWindow,
  barCount: number,
  chunkBars: number = BACKTESTING_SPREAD_CHART_CHUNK_BARS,
): { window: SpreadChartLoadedWindow; shift: number } {
  if (window.fromIndex <= 0 || barCount <= 0) {
    return { window, shift: 0 };
  }
  const nextFrom = Math.max(0, window.fromIndex - Math.max(1, chunkBars));
  return {
    window: { fromIndex: nextFrom, toIndexExclusive: Math.min(window.toIndexExclusive, barCount) },
    shift: window.fromIndex - nextFrom,
  };
}

/** Расширяет окно вправо */
export function expandSpreadChartWindowRight(
  window: SpreadChartLoadedWindow,
  barCount: number,
  chunkBars: number = BACKTESTING_SPREAD_CHART_CHUNK_BARS,
): SpreadChartLoadedWindow {
  if (window.toIndexExclusive >= barCount || barCount <= 0) {
    return window;
  }
  const nextTo = Math.min(barCount, window.toIndexExclusive + Math.max(1, chunkBars));
  return {
    fromIndex: Math.max(0, Math.min(window.fromIndex, barCount)),
    toIndexExclusive: nextTo,
  };
}

/** Временной диапазон загруженного среза */
export function resolveSpreadChartLoadedTimeRange(
  points: readonly { time: number }[],
): { fromTime: number; toTime: number } | null {
  if (points.length === 0) {
    return null;
  }
  return {
    fromTime: points[0]!.time,
    toTime: points[points.length - 1]!.time,
  };
}

/** Маркер пересекается с загруженным временем */
export function isBacktestingChartMarkerInTimeRange(
  marker: BacktestingChartPositionMarker,
  fromTime: number,
  toTime: number,
): boolean {
  if (marker.exitTime >= fromTime && marker.exitTime <= toTime) {
    return true;
  }
  return marker.entries.some((entry) => entry.time >= fromTime && entry.time <= toTime);
}

/** Фильтр маркеров / меток по загруженному времени */
export function filterBacktestingItemsByLoadedTimeRange<T extends { time?: number } | BacktestingChartPositionMarker>(
  items: readonly T[],
  fromTime: number,
  toTime: number,
): T[] {
  return items.filter((item) => {
    if ('exitTime' in item && typeof (item as BacktestingChartPositionMarker).exitTime === 'number') {
      return isBacktestingChartMarkerInTimeRange(item as BacktestingChartPositionMarker, fromTime, toTime);
    }
    const time = (item as { time?: number }).time;
    return time != null && time >= fromTime && time <= toTime;
  });
}

/** Клип точек наклонки/сегментов по времени загруженного окна */
export function filterPointsByLoadedTimeRange<T extends { time: number }>(
  points: readonly T[],
  fromTime: number,
  toTime: number,
): T[] {
  return points.filter((point) => point.time >= fromTime && point.time <= toTime);
}
