// @ts-nocheck
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import type { HistoryObject } from 'alor-api';

import {
  isChartForexSessionPart,
  isChartMoexSessionPart,
  isTradingViewMoexHyperliquidSessionBarTime,
  isTradingViewMoexSessionBarTime,
} from '@/api/common/chart-session';

dayjs.extend(utc);
dayjs.extend(timezone);

const BACKTESTING_MSK_TIMEZONE = 'Europe/Moscow';

/** Час начала торгов MOEX в бэктесте (с 9:00 МСК) — для пар без Hyperliquid */
export const BACKTESTING_TRADEABLE_HOUR_MSK = 9;

/** Час принудительного flat при опции «закрываться до 18:30» (МСК) */
export const BACKTESTING_CLOSE_BEFORE_HOUR_MSK = 18;

/** Минута принудительного flat при опции «закрываться до 18:30» (МСК) */
export const BACKTESTING_CLOSE_BEFORE_MINUTE_MSK = 30;

/** Час старта торгов при опции «старт в 10:00» (МСК) */
export const BACKTESTING_TRADE_START_HOUR_MSK = 10;

/** Минута старта торгов при опции «старт в 10:00» (МСК) */
export const BACKTESTING_TRADE_START_MINUTE_MSK = 0;

/**
 * Время бара ≥ HH:MM по Москве.
 */
export function isBacktestingAtOrAfterMskTime(timeSec: number, hourMsk: number, minuteMsk = 0): boolean {
  if (!Number.isFinite(timeSec) || !Number.isFinite(hourMsk) || !Number.isFinite(minuteMsk)) {
    return false;
  }
  const msk = dayjs.unix(timeSec).tz(BACKTESTING_MSK_TIMEZONE);
  const hour = msk.hour();
  if (hour > hourMsk) {
    return true;
  }
  if (hour < hourMsk) {
    return false;
  }
  return msk.minute() >= minuteMsk;
}

/** Бар на/после cutoff «закрываться до 18:30» МСК */
export function isBacktestingAtOrAfterCloseBeforeCutoffMsk(timeSec: number): boolean {
  return isBacktestingAtOrAfterMskTime(
    timeSec,
    BACKTESTING_CLOSE_BEFORE_HOUR_MSK,
    BACKTESTING_CLOSE_BEFORE_MINUTE_MSK,
  );
}

/** Бар на/после cutoff «старт торгов в 10:00» МСК */
export function isBacktestingAtOrAfterTradeStartCutoffMsk(timeSec: number): boolean {
  return isBacktestingAtOrAfterMskTime(
    timeSec,
    BACKTESTING_TRADE_START_HOUR_MSK,
    BACKTESTING_TRADE_START_MINUTE_MSK,
  );
}

/** Пара бэктеста с ногой Hyperliquid (выходная сессия 09:30–19:00) */
export function isBacktestingHyperliquidPairLegs(legs: readonly string[] | undefined): boolean {
  return legs != null && legs.some((leg) => /^HYPERLIQUID:/i.test(leg.trim()));
}

/** Свеча попадает в торговое окно бэктеста (не раньше 9:00 МСК) */
export function isBacktestingTradeableCandleTime(timeSec: number): boolean {
  if (!Number.isFinite(timeSec)) {
    return false;
  }

  return dayjs.unix(timeSec).tz(BACKTESTING_MSK_TIMEZONE).hour() >= BACKTESTING_TRADEABLE_HOUR_MSK;
}

/** Суббота или воскресенье по Москве */
export function isBacktestingWeekendMsk(timeSec: number): boolean {
  if (!Number.isFinite(timeSec)) {
    return false;
  }

  const day = dayjs.unix(timeSec).tz(BACKTESTING_MSK_TIMEZONE).day();
  return day === 0 || day === 6;
}

/** Полоса выходных на оси времени (времена — из серии баров, чтобы timeToCoordinate работал) */
export interface BacktestingWeekendBand {
  /** Левая граница полосы (unix sec точки серии) */
  startSec: number;
  /** Правая граница полосы (unix sec точки серии) */
  endSec: number;
}

/** Между t0 и t1 по календарю МСК есть суббота или воскресенье (не считая день t0) */
function hasWeekendDayStrictlyBetweenMsk(t0: number, t1: number): boolean {
  let day = dayjs.unix(t0).tz(BACKTESTING_MSK_TIMEZONE).startOf('day').add(1, 'day');
  const end = dayjs.unix(t1).tz(BACKTESTING_MSK_TIMEZONE).startOf('day');
  while (day.isBefore(end)) {
    const weekDay = day.day();
    if (weekDay === 0 || weekDay === 6) {
      return true;
    }
    day = day.add(1, 'day');
  }
  return false;
}

/**
 * Полосы выходных по временам баров серии.
 * Берём соседние точки: либо обе на сб/вс, либо между ними есть выходной день (пт→пн).
 * Границы — реальные time баров, иначе lightweight-charts.timeToCoordinate вернёт null.
 */
export function collectBacktestingWeekendBandsFromBarTimes(barTimes: readonly number[]): BacktestingWeekendBand[] {
  const sorted = [...new Set(barTimes.filter((t) => Number.isFinite(t)))].sort((a, b) => a - b);
  if (sorted.length < 2) {
    return [];
  }

  const raw: BacktestingWeekendBand[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const startSec = sorted[i]!;
    const endSec = sorted[i + 1]!;
    // сб/вс бары, вход в выходные (пт→сб), выход (вс→пн) или дыра пт→пн без баров
    const touchesWeekend =
      isBacktestingWeekendMsk(startSec) ||
      isBacktestingWeekendMsk(endSec) ||
      hasWeekendDayStrictlyBetweenMsk(startSec, endSec);
    if (touchesWeekend) {
      raw.push({ startSec, endSec });
    }
  }

  if (raw.length === 0) {
    return [];
  }

  // Склеиваем смежные сегменты в одну полосу
  const merged: BacktestingWeekendBand[] = [{ ...raw[0]! }];
  for (let i = 1; i < raw.length; i++) {
    const prev = merged[merged.length - 1]!;
    const cur = raw[i]!;
    if (cur.startSec <= prev.endSec) {
      prev.endSec = Math.max(prev.endSec, cur.endSec);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

/**
 * Собирает интервалы сб 00:00 → пн 00:00 МСК, пересекающие [fromSec, toSec].
 * @deprecated Для графика LWC используйте {@link collectBacktestingWeekendBandsFromBarTimes}
 */
export function collectBacktestingWeekendBandsMsk(fromSec: number, toSec: number): BacktestingWeekendBand[] {
  if (!Number.isFinite(fromSec) || !Number.isFinite(toSec) || toSec < fromSec) {
    return [];
  }

  const bands: BacktestingWeekendBand[] = [];
  let cursor = dayjs.unix(fromSec).tz(BACKTESTING_MSK_TIMEZONE).startOf('day');
  const day = cursor.day();
  if (day === 0) {
    cursor = cursor.subtract(1, 'day');
  } else if (day !== 6) {
    cursor = cursor.day(6);
    if (cursor.unix() > toSec) {
      return [];
    }
  }

  while (cursor.unix() <= toSec) {
    const startSec = cursor.unix();
    const endSec = cursor.add(2, 'day').unix();
    if (endSec > fromSec && startSec <= toSec) {
      bands.push({ startSec, endSec });
    }
    cursor = cursor.add(7, 'day');
  }

  return bands;
}

/**
 * Торговое окно бэктеста с учётом ног пары — как сессия TWChart/DataFeed.
 * MOEX + Hyperliquid: пн–пт 07:00–23:50, сб–вс 09:30–19:00 МСК.
 * MOEX + Forex: `0700-2350|1000-1900:17` МСК.
 * Остальные: с 9:00 МСК.
 */
export function isBacktestingTradeableCandleTimeForLegs(
  timeSec: number,
  legs?: readonly string[],
): boolean {
  if (isBacktestingHyperliquidPairLegs(legs)) {
    return isTradingViewMoexHyperliquidSessionBarTime(timeSec);
  }
  if (
    legs != null &&
    legs.some((leg) => isChartMoexSessionPart(leg)) &&
    legs.some((leg) => isChartForexSessionPart(leg))
  ) {
    return isTradingViewMoexSessionBarTime(timeSec);
  }
  return isBacktestingTradeableCandleTime(timeSec);
}

/** Убирает свечи вне торгового окна бэктеста */
export function filterBacktestingTradeableCandles(
  history: HistoryObject[],
  legs?: readonly string[],
): HistoryObject[] {
  return history.filter((candle) => isBacktestingTradeableCandleTimeForLegs(candle.time, legs));
}
