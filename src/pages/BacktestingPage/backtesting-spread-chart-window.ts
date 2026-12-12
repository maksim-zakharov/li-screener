// @ts-nocheck
import dayjs from 'dayjs';

/** Сколько месяцев спреда показывать на графике (больше не вмещается) */
export const BACKTESTING_SPREAD_CHART_WINDOW_MONTHS = 3;

/**
 * Нижняя граница окна графика спреда: от последней точки назад на N месяцев.
 * `null`, если ряда нет.
 */
export function resolveBacktestingSpreadChartMinTimeUnixSec(
  bars: readonly { time: number }[],
  windowMonths: number = BACKTESTING_SPREAD_CHART_WINDOW_MONTHS,
): number | null {
  if (bars.length === 0) {
    return null;
  }
  const lastTime = bars[bars.length - 1]!.time;
  if (!Number.isFinite(lastTime)) {
    return null;
  }
  return dayjs.unix(lastTime).subtract(windowMonths, 'month').unix();
}

/** Оставляет точки с `time >= minTimeUnixSec` (если min задан) */
export function filterBacktestingBySpreadChartWindow<T extends { time: number }>(
  items: readonly T[],
  minTimeUnixSec: number | null,
): T[] {
  if (minTimeUnixSec == null) {
    return [...items];
  }
  return items.filter((item) => item.time >= minTimeUnixSec);
}
