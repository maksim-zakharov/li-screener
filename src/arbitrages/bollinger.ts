/** Параметры полос Боллинджера. */
export interface BollingerParams {
  /** Период SMA */
  period: number
  /** Множитель σ */
  stdDev: number
}

/** Значения BB на баре. */
export interface BollingerBand {
  /** Средняя (SMA) */
  middle: number
  /** Верхняя полоса */
  upper: number
  /** Нижняя полоса */
  lower: number
}

/** Дефолт: BB(200, 2) как в copy-trading bbspread. */
export const ARB_BB_PERIOD = 200
export const ARB_BB_STD_DEV = 2

/**
 * Population std (как TradingView / Go bollinger.ComputeBands).
 */
export function calcPopulationStdDev(values: readonly number[], mean: number): number {
  if (values.length === 0) {
    return 0
  }
  let sumSq = 0
  for (const value of values) {
    const delta = value - mean
    sumSq += delta * delta
  }
  return Math.sqrt(sumSq / values.length)
}

/**
 * Последняя валидная полоса BB по ряду closes.
 * Нужно ≥ period точек; иначе null.
 */
export function computeLatestBollingerBand(
  closes: readonly number[],
  params: BollingerParams = { period: ARB_BB_PERIOD, stdDev: ARB_BB_STD_DEV },
): BollingerBand | null {
  const period = Math.max(1, Math.floor(params.period))
  const stdMult = params.stdDev
  if (!(stdMult > 0) || closes.length < period) {
    return null
  }
  const window = closes.slice(closes.length - period)
  let sum = 0
  for (const value of window) {
    if (!Number.isFinite(value)) {
      return null
    }
    sum += value
  }
  const middle = sum / period
  const std = calcPopulationStdDev(window, middle)
  return {
    middle,
    upper: middle + stdMult * std,
    lower: middle - stdMult * std,
  }
}

/**
 * Дельта к полосе в % от middle:
 * выше upper → (last−upper)/middle·100;
 * ниже lower → (last−lower)/middle·100;
 * внутри → null.
 */
export function resolveBollingerDelta(
  last: number | null | undefined,
  band: BollingerBand | null | undefined,
): number | null {
  if (last == null || !Number.isFinite(last) || band == null) {
    return null
  }
  if (!(band.middle > 0) || !Number.isFinite(band.middle)) {
    return null
  }
  if (last > band.upper) {
    return ((last - band.upper) / band.middle) * 100
  }
  if (last < band.lower) {
    return ((last - band.lower) / band.middle) * 100
  }
  return null
}

/**
 * Потенциал: дельта цены к машке BB (middle) в %.
 * (last − middle) / middle · 100.
 */
export function resolveBollingerMaDelta(
  last: number | null | undefined,
  band: BollingerBand | null | undefined,
): number | null {
  if (last == null || !Number.isFinite(last) || band == null) {
    return null
  }
  if (!(band.middle > 0) || !Number.isFinite(band.middle)) {
    return null
  }
  return ((last - band.middle) / band.middle) * 100
}
