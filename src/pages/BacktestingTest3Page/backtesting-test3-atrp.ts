// @ts-nocheck
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

import { BACKTESTING_TEST3_ATRP_PERIOD } from './backtesting-test3-config';

dayjs.extend(utc);
dayjs.extend(timezone);

const MSK = 'Europe/Moscow';

/** Свеча для расчёта ATRP / ADR */
export interface BacktestingTest3Candle {
  /** Unix time (сек) */
  time: number;
  /** Open */
  open: number;
  /** High */
  high: number;
  /** Low */
  low: number;
  /** Close */
  close: number;
}

/** Результат ATRP / ADR */
export interface BacktestingTest3AtrpMetrics {
  /** ATRP % = ATR(period) / lastClose × 100 */
  atrpPercent: number;
  /** ADR % = среднее (H−L)/Close × 100 за period */
  adrPercent: number;
  /** Последний close */
  lastClose: number;
  /** ATR в цене */
  atr: number;
}

/** Ход за сегодня от открытия */
export interface BacktestingTest3TodayMove {
  /** Open сегодня */
  open: number;
  /** Текущая цена */
  price: number;
  /** Изменение % от open (со знаком) */
  movePercent: number;
  /** Доля от ATRP % (abs(move)/atrp), если atrp задан */
  ofAtrpPercent: number | null;
}

/**
 * Open дневной свечи за сегодня (МСК), иначе null.
 */
export function resolveTodayOpen(
  candles: BacktestingTest3Candle[],
  nowSec: number = Math.floor(Date.now() / 1000),
): number | null {
  if (!candles.length) {
    return null;
  }
  const todayStart = dayjs.unix(nowSec).tz(MSK).startOf('day').unix();
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const today = sorted.filter((c) => c.time >= todayStart);
  const candle = today.length ? today[0] : null;
  if (!candle || !(candle.open > 0)) {
    return null;
  }
  return candle.open;
}

/**
 * Ход от сегодняшнего open до текущей цены, %.
 */
export function computeTodayMove(
  todayOpen: number | null | undefined,
  currentPrice: number | null | undefined,
  atrpPercent?: number | null,
): BacktestingTest3TodayMove | null {
  if (todayOpen == null || currentPrice == null) {
    return null;
  }
  if (!(todayOpen > 0) || !(currentPrice > 0)) {
    return null;
  }
  const movePercent = ((currentPrice - todayOpen) / todayOpen) * 100;
  const ofAtrpPercent =
    atrpPercent != null && atrpPercent > 0 ? (Math.abs(movePercent) / atrpPercent) * 100 : null;
  return {
    open: todayOpen,
    price: currentPrice,
    movePercent,
    ofAtrpPercent,
  };
}

/**
 * True Range одной свечи относительно close предыдущей.
 */
export function computeTrueRange(high: number, low: number, prevClose: number): number {
  const hl = high - low;
  const hc = Math.abs(high - prevClose);
  const lc = Math.abs(low - prevClose);
  return Math.max(hl, hc, lc);
}

/**
 * ATRP и ADR за период по дневным свечам.
 * Нужно минимум period+1 свечей (для TR первой из окна — prev close).
 */
export function computeAtrpAndAdr(
  candles: BacktestingTest3Candle[],
  period: number = BACKTESTING_TEST3_ATRP_PERIOD,
): BacktestingTest3AtrpMetrics | null {
  if (period < 1 || candles.length < period + 1) {
    return null;
  }

  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const window = sorted.slice(-(period + 1));
  const trs: number[] = [];
  const dailyRanges: number[] = [];

  for (let i = 1; i < window.length; i += 1) {
    const candle = window[i];
    const prev = window[i - 1];
    if (!(candle.high > 0 && candle.low > 0 && candle.close > 0 && prev.close > 0)) {
      return null;
    }
    const tr = computeTrueRange(candle.high, candle.low, prev.close);
    if (!Number.isFinite(tr) || tr < 0) {
      return null;
    }
    trs.push(tr);
    dailyRanges.push(((candle.high - candle.low) / candle.close) * 100);
  }

  if (trs.length < period) {
    return null;
  }

  const lastClose = window[window.length - 1].close;
  if (!(lastClose > 0)) {
    return null;
  }

  const atr = trs.reduce((sum, value) => sum + value, 0) / trs.length;
  const adrPercent = dailyRanges.reduce((sum, value) => sum + value, 0) / dailyRanges.length;

  return {
    atrpPercent: (atr / lastClose) * 100,
    adrPercent,
    lastClose,
    atr,
  };
}

/**
 * ATR в цене за последние `period` баров (для нормировки тренда).
 */
export function computeAtr(
  candles: BacktestingTest3Candle[],
  period: number,
): number | null {
  if (period < 1 || candles.length < period + 1) {
    return null;
  }
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const window = sorted.slice(-(period + 1));
  const trs: number[] = [];
  for (let i = 1; i < window.length; i += 1) {
    const candle = window[i];
    const prev = window[i - 1];
    if (!(candle.high > 0 && candle.low > 0 && prev.close > 0)) {
      return null;
    }
    trs.push(computeTrueRange(candle.high, candle.low, prev.close));
  }
  if (trs.length < period) {
    return null;
  }
  return trs.reduce((sum, value) => sum + value, 0) / trs.length;
}
