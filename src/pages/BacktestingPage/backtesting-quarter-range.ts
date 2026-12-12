// @ts-nocheck
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { lookupMoexFortsSecurity } from '@/api/utils/moex-forts-securities-catalog';
import { isPerpetualCancellation } from '@/api/utils/moex-securities-cancellation';
import { isFuturesTicker } from '@/api/utils/tickers';

import type { BacktestingPairConfig } from './backtesting-config';
import {
  BACKTESTING_MOEX_MONTHLY_LEG_BASES,
  BACKTESTING_QUARTER_LABELS,
  getBacktestingLegAmountKey,
} from './backtesting-config';

dayjs.extend(utc);
dayjs.extend(timezone);

const MSK = 'Europe/Moscow';

/** Длина периода бэктеста для квартальных контрактов (месяцев до экспирации) */
export const BACKTESTING_QUARTER_RANGE_MONTHS = 3;

/** Длина периода бэктеста для месячных контрактов BR/NG/BTC/ETH */
export const BACKTESTING_MONTH_RANGE_MONTHS = 1;

const MONTHLY_MOEX_BASES = new Set<string>(BACKTESTING_MOEX_MONTHLY_LEG_BASES);

/** true, если в паре есть месячная MOEX-нога (BR/NG/BTC/ETH) */
export function isBacktestingMonthlyPair(pair: BacktestingPairConfig): boolean {
  return pair.legs.some((leg) => MONTHLY_MOEX_BASES.has(getBacktestingLegAmountKey(leg.symbol)));
}

/**
 * Возвращает символы квартальных фьючерсов из ног пары.
 */
export function getBacktestingPairFuturesSymbols(pair: BacktestingPairConfig): string[] {
  return pair.legs.map((leg) => leg.symbol).filter(isFuturesTicker);
}

/**
 * true, если в паре есть хотя бы одна квартальная MOEX-нога.
 */
export function isBacktestingQuarterlyPair(pair: BacktestingPairConfig): boolean {
  return getBacktestingPairFuturesSymbols(pair).length > 0;
}

/**
 * Парсит ISO cancellation из Alor в дату экспирации (начало дня).
 */
export function parseBacktestingMoexCancellationDate(cancellation: string): dayjs.Dayjs | null {
  const dateTime = parseBacktestingMoexCancellationDateTime(cancellation);
  return dateTime != null ? dateTime.startOf('day') : null;
}

/**
 * Парсит ISO cancellation из Alor в дату и время экспирации (MSK).
 * Пример: `2026-06-18T18:45:00.0000000` → 18.06.2026 18:45 MSK.
 */
export function parseBacktestingMoexCancellationDateTime(cancellation: string): dayjs.Dayjs | null {
  if (!cancellation || isPerpetualCancellation(cancellation)) {
    return null;
  }

  const match = cancellation.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (match == null) {
    return null;
  }

  const datePart = match[1]!;
  const hour = match[2] ?? '00';
  const minute = match[3] ?? '00';
  const second = match[4] ?? '00';
  const parsed = dayjs.tz(`${datePart} ${hour}:${minute}:${second}`, 'YYYY-MM-DD HH:mm:ss', MSK);
  return parsed.isValid() ? parsed : null;
}

/**
 * Период бэктеста: N месяцев до даты экспирации включительно.
 * @param rangeMonths — длина окна (квартальные 3, месячные BR/NG — 1)
 */
export function calcBacktestingQuarterDateRange(
  expiry: dayjs.Dayjs,
  rangeMonths: number = BACKTESTING_QUARTER_RANGE_MONTHS,
): { dateFrom: string; dateTo: string } {
  const dateTo = expiry.startOf('day');
  const dateFrom = dateTo.subtract(rangeMonths, 'month').startOf('day');
  return {
    dateFrom: dateFrom.format('YYYY-MM-DD'),
    dateTo: dateTo.format('YYYY-MM-DD'),
  };
}

/**
 * Запрашивает дату/время экспирации квартальных ног через Alor (lookupMoexFortsSecurity).
 * Берётся минимальная дата среди ног (самый ранний контракт).
 */
export async function fetchBacktestingQuarterExpiryDate(symbols: string[]): Promise<dayjs.Dayjs | null> {
  const dates: dayjs.Dayjs[] = [];

  for (const symbol of symbols) {
    const row = await lookupMoexFortsSecurity(symbol);
    const expiry = row?.cancellation ? parseBacktestingMoexCancellationDateTime(row.cancellation) : null;
    if (expiry) {
      dates.push(expiry);
    }
  }

  if (dates.length === 0) {
    return null;
  }

  return dates.reduce((min, date) => (date.isBefore(min) ? date : min), dates[0]!);
}

/** Загружает период бэктеста для квартальной пары */
export async function resolveBacktestingQuarterDateRange(
  pair: BacktestingPairConfig,
): Promise<{ dateFrom: string; dateTo: string; expiry: dayjs.Dayjs } | null> {
  const symbols = getBacktestingPairFuturesSymbols(pair);
  if (symbols.length === 0) {
    return null;
  }

  const expiry = await fetchBacktestingQuarterExpiryDate(symbols);
  if (!expiry) {
    return null;
  }

  const rangeMonths = isBacktestingMonthlyPair(pair)
    ? BACKTESTING_MONTH_RANGE_MONTHS
    : BACKTESTING_QUARTER_RANGE_MONTHS;
  const range = calcBacktestingQuarterDateRange(expiry, rangeMonths);
  const today = dayjs().startOf('day');
  let dateTo = dayjs(range.dateTo, 'YYYY-MM-DD', true).startOf('day');
  if (dateTo.isValid() && dateTo.isAfter(today)) {
    dateTo = today;
  }
  return {
    dateFrom: range.dateFrom,
    dateTo: dateTo.isValid() ? dateTo.format('YYYY-MM-DD') : range.dateTo,
    expiry,
  };
}

/**
 * Период «все контракты» для спот-пары: от начала окна раннего квартала до сегодня.
 * Квартал `M.YY` → 1-е число месяца 20YY, минус {@link BACKTESTING_QUARTER_RANGE_MONTHS}.
 */
export function resolveBacktestingSpotAllContractsDateRange(): { dateFrom: string; dateTo: string } {
  const oldest = BACKTESTING_QUARTER_LABELS[0] ?? '3.23';
  const [monthRaw, yearRaw] = oldest.split('.');
  const month = Number(monthRaw);
  const year = 2000 + Number(yearRaw);
  const quarterStart = dayjs(new Date(year, month - 1, 1)).startOf('day');
  const dateFrom = quarterStart.subtract(BACKTESTING_QUARTER_RANGE_MONTHS, 'month').startOf('day');
  const dateTo = dayjs().startOf('day');
  return {
    dateFrom: dateFrom.format('YYYY-MM-DD'),
    dateTo: dateTo.format('YYYY-MM-DD'),
  };
}

/**
 * Календарный сегмент спот / *RUBF для ярлыка `M.YY`:
 * синтетическая экспирация — 15-е число месяца контракта, окно
 * {@link BACKTESTING_QUARTER_RANGE_MONTHS} месяцев; `dateTo` не позже сегодня.
 */
export function resolveBacktestingSpotQuarterDateRange(
  quarterLabel: string,
  now: Date = new Date(),
): { dateFrom: string; dateTo: string } | null {
  const match = quarterLabel.trim().match(/^(\d{1,2})\.(\d{2})$/);
  if (match == null) {
    return null;
  }

  const month = Number(match[1]);
  const yearSuffix = Number(match[2]);
  if (!Number.isFinite(month) || month < 1 || month > 12 || !Number.isFinite(yearSuffix)) {
    return null;
  }

  const expiry = dayjs(new Date(2000 + yearSuffix, month - 1, 15)).startOf('day');
  if (!expiry.isValid()) {
    return null;
  }

  const range = calcBacktestingQuarterDateRange(expiry);
  const today = dayjs(now).startOf('day');
  const dateFrom = dayjs(range.dateFrom, 'YYYY-MM-DD', true).startOf('day');
  let dateTo = dayjs(range.dateTo, 'YYYY-MM-DD', true).startOf('day');

  if (!dateFrom.isValid() || !dateTo.isValid() || dateFrom.isAfter(today)) {
    return null;
  }

  if (dateTo.isAfter(today)) {
    dateTo = today;
  }

  if (dateFrom.isAfter(dateTo)) {
    return null;
  }

  return {
    dateFrom: dateFrom.format('YYYY-MM-DD'),
    dateTo: dateTo.format('YYYY-MM-DD'),
  };
}
