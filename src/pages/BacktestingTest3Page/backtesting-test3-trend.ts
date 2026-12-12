// @ts-nocheck
import {
  BACKTESTING_TEST3_TREND_ATR_PERIOD,
  BACKTESTING_TEST3_TREND_LOOKBACK_DAYS,
  BACKTESTING_TEST3_TREND_STRONG_DEG,
  BACKTESTING_TEST3_TREND_WEAK_DEG,
} from './backtesting-test3-config';
import { computeAtr, type BacktestingTest3Candle } from './backtesting-test3-atrp';

/** Направление/сила тренда */
export type BacktestingTest3TrendLabel =
  | 'strong_up'
  | 'weak_up'
  | 'flat'
  | 'weak_down'
  | 'strong_down';

/** Результат анализа тренда */
export interface BacktestingTest3TrendResult {
  /** Метка тренда */
  label: BacktestingTest3TrendLabel;
  /** Подпись по-русски */
  labelRu: string;
  /** Угол в градусах (нормированный) */
  degrees: number;
  /** Slope mid-цены за бар */
  slope: number;
  /** ATR на 15m */
  atr: number;
  /** Число баров в регрессии */
  lookback: number;
  /** Точки линии регрессии (начало/конец) для оверлея */
  regressionLine: { time: number; price: number }[];
}

const LABEL_RU: Record<BacktestingTest3TrendLabel, string> = {
  strong_up: 'Сильный рост',
  weak_up: 'Слабый рост',
  flat: 'Флэт',
  weak_down: 'Слабое снижение',
  strong_down: 'Сильное снижение',
};

/**
 * Классифицирует тренд по углу (градусы).
 */
export function classifyTrendByDegrees(
  degrees: number,
  strongDeg: number = BACKTESTING_TEST3_TREND_STRONG_DEG,
  weakDeg: number = BACKTESTING_TEST3_TREND_WEAK_DEG,
): BacktestingTest3TrendLabel {
  const abs = Math.abs(degrees);
  if (abs < weakDeg) {
    return 'flat';
  }
  if (degrees > 0) {
    return abs >= strongDeg ? 'strong_up' : 'weak_up';
  }
  return abs >= strongDeg ? 'strong_down' : 'weak_down';
}

/**
 * Линейная регрессия y = a + b·x по индексам 0..n-1.
 * @returns slope b и intercept a
 */
export function linearRegression(values: number[]): { slope: number; intercept: number } | null {
  const n = values.length;
  if (n < 2) {
    return null;
  }
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i += 1) {
    const y = values[i];
    if (!Number.isFinite(y)) {
      return null;
    }
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-12) {
    return null;
  }
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

/**
 * Тренд по mid-ценам за последние `lookbackDays` дней: регрессия + угол atan(slope/ATR).
 */
export function analyzeTrend(
  candles: BacktestingTest3Candle[],
  lookbackDays: number = BACKTESTING_TEST3_TREND_LOOKBACK_DAYS,
  atrPeriod: number = BACKTESTING_TEST3_TREND_ATR_PERIOD,
  nowSec: number = Math.floor(Date.now() / 1000),
): BacktestingTest3TrendResult | null {
  if (lookbackDays < 1 || candles.length < atrPeriod + 1) {
    return null;
  }

  const cutoff = nowSec - lookbackDays * 86400;
  const window = [...candles]
    .filter((c) => c.time >= cutoff && c.time <= nowSec)
    .sort((a, b) => a.time - b.time);

  if (window.length < atrPeriod + 1) {
    return null;
  }

  const atr = computeAtr(window, atrPeriod);
  if (atr == null || !(atr > 0)) {
    return null;
  }

  const mids = window.map((c) => (c.high + c.low) / 2);
  const reg = linearRegression(mids);
  if (!reg) {
    return null;
  }

  const slopeNorm = reg.slope / atr;
  const degrees = (Math.atan(slopeNorm) * 180) / Math.PI;
  const label = classifyTrendByDegrees(degrees);

  const firstPrice = reg.intercept;
  const lastPrice = reg.intercept + reg.slope * (window.length - 1);

  return {
    label,
    labelRu: LABEL_RU[label],
    degrees,
    slope: reg.slope,
    atr,
    lookback: window.length,
    regressionLine: [
      { time: window[0].time, price: firstPrice },
      { time: window[window.length - 1].time, price: lastPrice },
    ],
  };
}
