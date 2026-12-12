// @ts-nocheck
import dayjs from 'dayjs';

/** Минимальный рост объёма (0 = выключено) */
export const BACKTESTING_MONTHLY_VOLUME_INCREASE_MIN_PERCENT = 0;

/** Максимальный рост объёма в месяц, % */
export const BACKTESTING_MONTHLY_VOLUME_INCREASE_MAX_PERCENT = 40;

/** Шаг шкалы роста объёма, % */
export const BACKTESTING_MONTHLY_VOLUME_INCREASE_STEP_PERCENT = 5;

/** Рост объёма по умолчанию (без наращивания) */
export const BACKTESTING_MONTHLY_VOLUME_INCREASE_DEFAULT_PERCENT = 0;

/** Нормализует рост объёма: 0 или 5–40 % с шагом 5 */
export function normalizeBacktestingMonthlyVolumeIncreasePercent(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return BACKTESTING_MONTHLY_VOLUME_INCREASE_DEFAULT_PERCENT;
  }

  if (value < BACKTESTING_MONTHLY_VOLUME_INCREASE_STEP_PERCENT) {
    return BACKTESTING_MONTHLY_VOLUME_INCREASE_DEFAULT_PERCENT;
  }

  const stepped =
    Math.round(value / BACKTESTING_MONTHLY_VOLUME_INCREASE_STEP_PERCENT) *
    BACKTESTING_MONTHLY_VOLUME_INCREASE_STEP_PERCENT;

  return Math.min(
    BACKTESTING_MONTHLY_VOLUME_INCREASE_MAX_PERCENT,
    Math.max(BACKTESTING_MONTHLY_VOLUME_INCREASE_STEP_PERCENT, stepped),
  );
}

/**
 * Множитель объёма на момент свечи: каждый полный месяц от начала периода × (1 + rate/100).
 * Первый месяц — базовый объём (множитель 1).
 */
export function calcBacktestingMonthlyVolumeMultiplier(
  periodStartUnixSec: number,
  barUnixSec: number,
  monthlyIncreasePercent: number,
): number {
  if (monthlyIncreasePercent <= 0) {
    return 1;
  }

  const start = dayjs.unix(periodStartUnixSec).startOf('day');
  const current = dayjs.unix(barUnixSec).startOf('day');
  const months = Math.max(0, current.diff(start, 'month'));
  const rate = monthlyIncreasePercent / 100;

  return Math.pow(1 + rate, months);
}

/** Масштабирует объёмы ног на дату свечи */
export function scaleBacktestingLegAmountsForBar(
  baseLegAmounts: Record<string, number>,
  periodStartUnixSec: number,
  barUnixSec: number,
  monthlyIncreasePercent: number,
): Record<string, number> {
  const multiplier = calcBacktestingMonthlyVolumeMultiplier(
    periodStartUnixSec,
    barUnixSec,
    monthlyIncreasePercent,
  );

  if (multiplier === 1) {
    return baseLegAmounts;
  }

  const scaled: Record<string, number> = {};
  for (const [symbol, amount] of Object.entries(baseLegAmounts)) {
    scaled[symbol] = amount * multiplier;
  }
  return scaled;
}

/**
 * Множитель объёма по индексу уровня шага: уровень 0 → ×1, 1 → ×2, 2 → ×4, 3 → ×8…
 * (те же уровни, что сетка / усреднения: цель − step, цель − 2×step, …).
 */
export function calcBacktestingMartingaleVolumeMultiplier(layerIndex: number): number {
  if (!Number.isFinite(layerIndex) || layerIndex < 0) {
    return 1;
  }

  return Math.pow(2, layerIndex);
}

/** Масштабирует объёмы ног по индексу уровня мартингейла */
export function scaleBacktestingLegAmountsForMartingale(
  baseLegAmounts: Record<string, number>,
  layerIndex: number,
): Record<string, number> {
  const multiplier = calcBacktestingMartingaleVolumeMultiplier(layerIndex);

  if (multiplier === 1) {
    return baseLegAmounts;
  }

  const scaled: Record<string, number> = {};
  for (const [symbol, amount] of Object.entries(baseLegAmounts)) {
    scaled[symbol] = amount * multiplier;
  }
  return scaled;
}
