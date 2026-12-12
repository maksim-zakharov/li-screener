// @ts-nocheck
/** Параметры полос Боллинджера для бектеста */
export interface BacktestBollingerParams {
  /** Период SMA (число свечей) */
  period: number;
  /** Множитель стандартного отклонения */
  stdDev: number;
  /**
   * Мин. расстояние middle→полоса в единицах раздвижки (как шаг цены).
   * 0 / undefined — без фильтра. Узкий BB не даёт отбить комиссию.
   */
  minMiddleDistance?: number;
}

/** Значения BB на одном баре (в единицах серии: ratio или display) */
export interface BacktestBollingerBandPoint {
  /** Unix sec */
  time: number;
  /** Средняя (SMA) */
  middle: number;
  /** Верхняя полоса */
  upper: number;
  /** Нижняя полоса */
  lower: number;
}

/** Точка линии BB на графике */
export interface BacktestBollingerChartPoint {
  /** Unix sec */
  time: number;
  /** Значение в единицах оси графика */
  value: number;
}

/** Серия одной линии BB для спредового графика */
export interface BacktestBollingerChartSeries {
  /** middle | upper | lower */
  kind: 'middle' | 'upper' | 'lower';
  /** Подпись */
  label: string;
  /** Точки */
  points: BacktestBollingerChartPoint[];
}

/** Дефолтный период BB */
export const DEFAULT_BACKTEST_BOLLINGER_PERIOD = 200;

/** Дефолтный множитель σ */
export const DEFAULT_BACKTEST_BOLLINGER_STD_DEV = 2;

/**
 * Достаточно ли широка полоса: |upper − middle| ≥ minMiddleDistance / ratioBaseline.
 * Пустой/нулевой minMiddleDistance — всегда true.
 */
export function isBacktestBollingerWideEnough(
  band: Pick<BacktestBollingerBandPoint, 'middle' | 'upper'>,
  minMiddleDistance: number | undefined,
  ratioBaseline: number,
): boolean {
  if (minMiddleDistance == null || !(minMiddleDistance > 0)) {
    return true;
  }
  if (!(ratioBaseline > 0)) {
    return true;
  }
  const halfWidth = band.upper - band.middle;
  const minRatio = minMiddleDistance / ratioBaseline;
  return halfWidth >= minRatio;
}

/**
 * Считает population std (как TradingView Bollinger Bands).
 */
export function calcPopulationStdDev(values: readonly number[], mean: number): number {
  if (values.length === 0) {
    return 0;
  }
  let sumSq = 0;
  for (const value of values) {
    const delta = value - mean;
    sumSq += delta * delta;
  }
  return Math.sqrt(sumSq / values.length);
}

/**
 * Строит BB по ряду closes: null, пока не набрался period.
 */
export function computeBacktestBollingerBands(
  closes: readonly number[],
  times: readonly number[],
  params: BacktestBollingerParams,
): Array<BacktestBollingerBandPoint | null> {
  const period = Math.max(1, Math.floor(params.period));
  const stdMult = params.stdDev;
  const out: Array<BacktestBollingerBandPoint | null> = new Array(closes.length).fill(null);

  if (closes.length !== times.length || period < 1 || !Number.isFinite(stdMult) || stdMult <= 0) {
    return out;
  }

  let windowSum = 0;
  for (let index = 0; index < closes.length; index++) {
    const close = closes[index]!;
    windowSum += close;
    if (index >= period) {
      windowSum -= closes[index - period]!;
    }
    if (index < period - 1) {
      continue;
    }

    const windowStart = index - period + 1;
    const window = closes.slice(windowStart, index + 1);
    const middle = windowSum / period;
    const std = calcPopulationStdDev(window, middle);
    out[index] = {
      time: times[index]!,
      middle,
      upper: middle + stdMult * std,
      lower: middle - stdMult * std,
    };
  }

  return out;
}

/**
 * Серии BB для спредового графика (ось уже в display / chart units).
 */
export function buildBacktestBollingerChartSeries(
  closes: readonly number[],
  times: readonly number[],
  params: BacktestBollingerParams,
): BacktestBollingerChartSeries[] {
  const bands = computeBacktestBollingerBands(closes, times, params);
  const middle: BacktestBollingerChartPoint[] = [];
  const upper: BacktestBollingerChartPoint[] = [];
  const lower: BacktestBollingerChartPoint[] = [];

  for (const point of bands) {
    if (point == null) {
      continue;
    }
    middle.push({ time: point.time, value: point.middle });
    upper.push({ time: point.time, value: point.upper });
    lower.push({ time: point.time, value: point.lower });
  }

  return [
    { kind: 'upper', label: 'BB Upper', points: upper },
    { kind: 'middle', label: 'BB Mid', points: middle },
    { kind: 'lower', label: 'BB Lower', points: lower },
  ];
}
