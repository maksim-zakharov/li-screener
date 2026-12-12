// @ts-nocheck
import dayjs from 'dayjs';

import { FOREX_SPREAD_SWAP_MAP } from '@/api/utils/forex-spread-swap-map';

import { getBacktestingLegPnlMultiplier } from './backtesting-config';

/** Перенос USDCNH за 1 ночь на 1 лот (100k $), лонг — нам платят */
export const BACKTESTING_USDCNH_CARRY_LONG_USD_PER_LOT =
  FOREX_SPREAD_SWAP_MAP.USDCNH_xp!.pipValueUsdtPerLot *
  FOREX_SPREAD_SWAP_MAP.USDCNH_xp!.swapLongPipsPerDay;

/** Перенос USDCNH за 1 ночь на 1 лот, шорт — мы платим */
export const BACKTESTING_USDCNH_CARRY_SHORT_USD_PER_LOT =
  FOREX_SPREAD_SWAP_MAP.USDCNH_xp!.pipValueUsdtPerLot *
  FOREX_SPREAD_SWAP_MAP.USDCNH_xp!.swapShortPipsPerDay;

/** Перенос ALFAFX:CNYRUB за 1 ночь на 1 лот (₽): лонг платим, шорт 0 */
export const BACKTESTING_ALFAFX_CNYRUB_CARRY_LONG_RUB_PER_LOT = -110;

/** Перенос ALFAFX:CNYRUB шорт — без начисления */
export const BACKTESTING_ALFAFX_CNYRUB_CARRY_SHORT_RUB_PER_LOT = 0;

/** Суточный перенос Forex в USD (или ₽ для ALFAFX CNYRUB) на 1 лот */
/** Ключ swap-map: FXPRO USDCNH → ставки USDCNH_xp */
function resolveForexCarrySwapMapKey(symbol: string): string {
  const trimmed = symbol.trim();
  const bare = trimmed
    .toUpperCase()
    .replace(/^FXPRO:/, '')
    .replace(/^FOREX:/, '');
  if (bare === 'USDCNH') {
    return 'USDCNH_xp';
  }
  if (bare === 'EURCNH') {
    return 'EURCNH_xp';
  }
  return trimmed;
}

export function calcForexDailyCarryUsdPerLot(symbol: string, isLongLeg: boolean): number | null {
  if (symbol.trim().toUpperCase() === 'ALFAFX:CNYRUB') {
    return isLongLeg
      ? BACKTESTING_ALFAFX_CNYRUB_CARRY_LONG_RUB_PER_LOT
      : BACKTESTING_ALFAFX_CNYRUB_CARRY_SHORT_RUB_PER_LOT;
  }

  const spec = FOREX_SPREAD_SWAP_MAP[resolveForexCarrySwapMapKey(symbol)];
  if (spec == null) {
    return null;
  }

  const pips = isLongLeg ? spec.swapLongPipsPerDay : spec.swapShortPipsPerDay;
  return pips * spec.pipValueUsdtPerLot;
}

/**
 * Число начислений swap за период удержания.
 * Пятница → выходные: одно начисление ×3 (сб/вс включены).
 */
export function calcForexOvernightSwapUnits(entryTimeSec: number, exitTimeSec: number): number {
  if (!Number.isFinite(entryTimeSec) || !Number.isFinite(exitTimeSec) || exitTimeSec <= entryTimeSec) {
    return 0;
  }

  let total = 0;
  let nightDay = dayjs.unix(entryTimeSec).startOf('day');
  const exitDay = dayjs.unix(exitTimeSec).startOf('day');

  while (nightDay.isBefore(exitDay, 'day')) {
    if (nightDay.day() === 5) {
      total += 3;
      nightDay = nightDay.add(3, 'day');
      continue;
    }

    if (nightDay.day() === 6 || nightDay.day() === 0) {
      nightDay = nightDay.add(1, 'day');
      continue;
    }

    total += 1;
    nightDay = nightDay.add(1, 'day');
  }

  return total;
}

/** Перенос на покупку / продажу за 1 ночь (USD) по числу лотов */
export function calcForexDailyCarryUsd(symbol: string, lots: number): {
  /** Лонг по ноге */
  long: number | null;
  /** Шорт по ноге */
  short: number | null;
} {
  if (!Number.isFinite(lots) || lots <= 0) {
    return { long: null, short: null };
  }

  const longPerLot = calcForexDailyCarryUsdPerLot(symbol, true);
  const shortPerLot = calcForexDailyCarryUsdPerLot(symbol, false);

  if (longPerLot == null || shortPerLot == null) {
    return { long: null, short: null };
  }

  return {
    long: longPerLot * lots,
    short: shortPerLot * lots,
  };
}

/** PnL переноса Forex-ноги за период позиции (с множителем _xp) */
export function calcForexLegCarryPnl(
  symbol: string,
  legSide: 'long' | 'short',
  lots: number,
  entryTimeSec: number,
  exitTimeSec: number,
): number {
  const dailyUsd = calcForexDailyCarryUsdPerLot(symbol, legSide === 'long');
  if (dailyUsd == null || lots <= 0) {
    return 0;
  }

  const swapUnits = calcForexOvernightSwapUnits(entryTimeSec, exitTimeSec);
  if (swapUnits <= 0) {
    return 0;
  }

  const carryUsd = dailyUsd * lots * swapUnits;
  return carryUsd * getBacktestingLegPnlMultiplier(symbol);
}
