// @ts-nocheck
import dayjs from 'dayjs';

import {
  calcBacktestPositionPnlBreakdown,
  calcBacktestPositionTradePnl,
  calcBacktestPositionTradePnlForLegKey,
  calcBacktestTotalPnlWithPayout,
  normalizeBacktestingPnlLegKeys,
  type BacktestingPnlLegFilter,
} from './backtesting-payout';
import { isBacktestingUsdHedgeLeg } from './backtesting-config';
import type { BacktestPosition } from './backtesting-types';

/** Номер квартала фьючерса (1–4) */
export type BacktestFuturesQuarterIndex = 1 | 2 | 3 | 4;

/** Точка кривой доходности */
export interface BacktestEquityPoint {
  /** Время закрытия сделки (unix sec) */
  time: number;
  /** Подпись оси X */
  label: string;
  /** PnL сделки (итого) */
  tradePnl: number;
  /** Накопленный PnL (итого) */
  equity: number;
  /** PnL сделки по MOEX (после payout) */
  moexTradePnl: number;
  /** Накопленный PnL MOEX (после payout) */
  moexEquity: number;
  /** PnL сделки по Forex / HL */
  forexTradePnl: number;
  /** Накопленный PnL Forex / HL */
  forexEquity: number;
  /** Просадка от пика (по итоговому equity) */
  drawdown: number;
}

/** Ячейка сетки доходности по квартальным контрактам */
export interface BacktestQuarterlyReturnCell {
  /** Метка контракта (например 6.26) */
  quarterLabel: string;
  /** Календарный год */
  year: number;
  /** Квартал 1–4 (март / июнь / сентябрь / декабрь) */
  quarterIndex: BacktestFuturesQuarterIndex;
  /** PnL за квартал, ₽; null если контракта не было */
  pnl: number | null;
}

/** Сетка доходности: строки — годы, колонки — Q1–Q4 */
export interface BacktestQuarterlyReturnGrid {
  /** Годы (строки), по возрастанию */
  years: number[];
  /** Кварталы 1–4 (колонки, 4 ячейки в ряд) */
  quarterIndexes: readonly BacktestFuturesQuarterIndex[];
  /** Ячейки: ключ `${year}-${quarterIndex}` */
  cellsByKey: Record<string, BacktestQuarterlyReturnCell>;
}

/** Номер календарного месяца 1–12 */
export type BacktestCalendarMonthIndex = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/** Ячейка сетки доходности по календарному месяцу */
export interface BacktestMonthlyReturnCell {
  /** Календарный год */
  year: number;
  /** Месяц 1–12 */
  monthIndex: BacktestCalendarMonthIndex;
  /** Квартал 1–4, в который входит месяц */
  quarterIndex: BacktestFuturesQuarterIndex;
  /** Метка месяца (01.26) */
  monthLabel: string;
  /** PnL за месяц, ₽; null если сделок не было */
  pnl: number | null;
}

/** Сетка доходности: годы × 12 месяцев, месяцы сгруппированы в кварталы */
export interface BacktestMonthlyReturnGrid {
  /** Годы (строки), по возрастанию */
  years: number[];
  /** Месяцы 1–12 (колонки) */
  monthIndexes: readonly BacktestCalendarMonthIndex[];
  /** Кварталы 1–4 (группы колонок по 3 месяца) */
  quarterIndexes: readonly BacktestFuturesQuarterIndex[];
  /** Месяцы внутри квартала */
  monthsByQuarter: Record<BacktestFuturesQuarterIndex, readonly BacktestCalendarMonthIndex[]>;
  /** Ячейки: ключ `${year}-${monthIndex}` */
  cellsByKey: Record<string, BacktestMonthlyReturnCell>;
}
/** Метрики доходности бэктеста */
export interface BacktestPerformanceMetrics {
  /** Доля прибыльных сделок, % */
  winRatePercent: number | null;
  /** Доля сделок с прибылью по MOEX-ногам (сумма PnL всех MOEX-тикеров), % */
  moexWinRatePercent: number | null;
  /** Доля сделок с прибылью по Forex-ногам, % */
  forexWinRatePercent: number | null;
  /** Максимальная просадка от пика, ₽ */
  maxDrawdown: number;
  /** Максимальная просадка от пика кривой, % */
  maxDrawdownPercent: number;
  /** Худшая сделка */
  maxLoss: number | null;
  /** Лучшая сделка */
  maxProfit: number | null;
  /** Кривая накопленного PnL */
  equitySeries: BacktestEquityPoint[];
  /** Число закрытых сделок */
  closedCount: number;
  /** Число прибыльных сделок */
  winCount: number;
  /** Число сделок с прибылью по MOEX-ногам */
  moexWinCount: number;
  /** Число сделок с прибылью по Forex-ногам */
  forexWinCount: number;
}

/** Месяц экспирации → номер квартала */
const MONTH_TO_QUARTER_INDEX: Record<number, BacktestFuturesQuarterIndex> = {
  3: 1,
  6: 2,
  9: 3,
  12: 4,
};

/** Ключ ячейки сетки */
export function getBacktestingQuarterlyReturnCellKey(year: number, quarterIndex: number): string {
  return `${year}-${quarterIndex}`;
}

/** Ключ ячейки месячной сетки */
export function getBacktestingMonthlyReturnCellKey(year: number, monthIndex: number): string {
  return `${year}-${monthIndex}`;
}

/** Календарные месяцы 1–12 */
export const BACKTESTING_CALENDAR_MONTH_INDEXES: readonly BacktestCalendarMonthIndex[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
];

/** Месяцы внутри квартала (Q1 = янв–мар …) */
export const BACKTESTING_MONTHS_BY_QUARTER: Record<
  BacktestFuturesQuarterIndex,
  readonly BacktestCalendarMonthIndex[]
> = {
  1: [1, 2, 3],
  2: [4, 5, 6],
  3: [7, 8, 9],
  4: [10, 11, 12],
};

/** Квартал по номеру месяца (1–12) */
export function resolveBacktestingQuarterIndexFromMonth(
  monthIndex: number,
): BacktestFuturesQuarterIndex | null {
  if (!Number.isInteger(monthIndex) || monthIndex < 1 || monthIndex > 12) {
    return null;
  }
  return (Math.floor((monthIndex - 1) / 3) + 1) as BacktestFuturesQuarterIndex;
}

/** Метка месяца: 03.26 */
export function formatBacktestingCalendarMonthLabel(year: number, monthIndex: number): string {
  const month = String(monthIndex).padStart(2, '0');
  const yearSuffix = String(year % 100).padStart(2, '0');
  return `${month}.${yearSuffix}`;
}

/**
 * Календарный месяц по unix-времени закрытия.
 */
export function resolveBacktestingCalendarMonthFromUnixSec(
  unixSec: number,
): {
  year: number;
  monthIndex: BacktestCalendarMonthIndex;
  quarterIndex: BacktestFuturesQuarterIndex;
  monthLabel: string;
} | null {
  if (!Number.isFinite(unixSec)) {
    return null;
  }
  const date = dayjs.unix(unixSec);
  const monthIndex = (date.month() + 1) as BacktestCalendarMonthIndex;
  const quarterIndex = resolveBacktestingQuarterIndexFromMonth(monthIndex);
  if (quarterIndex == null) {
    return null;
  }
  const year = date.year();
  return {
    year,
    monthIndex,
    quarterIndex,
    monthLabel: formatBacktestingCalendarMonthLabel(year, monthIndex),
  };
}
/**
 * Разбирает метку квартального контракта (3.26 → год 2026, Q1).
 * Месяц экспирации: 3 / 6 / 9 / 12.
 */
export function parseBacktestingContractQuarterLabel(
  quarterLabel: string,
): { year: number; quarterIndex: BacktestFuturesQuarterIndex; quarterLabel: string } | null {
  const match = quarterLabel.trim().match(/^(\d{1,2})\.(\d{2})$/);
  if (!match) {
    return null;
  }

  const expiryMonth = Number(match[1]);
  const yearSuffix = Number(match[2]);
  const quarterIndex = MONTH_TO_QUARTER_INDEX[expiryMonth];
  if (quarterIndex == null || !Number.isFinite(yearSuffix)) {
    return null;
  }

  return {
    year: 2000 + yearSuffix,
    quarterIndex,
    quarterLabel: quarterLabel.trim(),
  };
}

/** Закрытые позиции с ненулевым exitTime, отсортированные по выходу */
function getClosedPositionsSorted(positions: BacktestPosition[]): BacktestPosition[] {
  return positions
    .filter((position) => !position.isOpen && position.exitTime != null)
    .slice()
    .sort((a, b) => (a.exitTime ?? 0) - (b.exitTime ?? 0));
}

/** Строит метрики и кривую доходности по закрытым позициям */
export function buildBacktestingPerformance(
  positions: BacktestPosition[],
  payoutPercent: number,
  legAmountKey?: BacktestingPnlLegFilter,
): BacktestPerformanceMetrics {
  const closed = getClosedPositionsSorted(positions);
  const selectedKeys = normalizeBacktestingPnlLegKeys(legAmountKey);
  const filteredLegs = selectedKeys != null;
  const tradePnls = closed.map((position) => calcBacktestPositionTradePnl(position, payoutPercent, selectedKeys));

  let equity = 0;
  let moexEquity = 0;
  let forexEquity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  let maxDrawdownPercent = 0;
  let maxLoss: number | null = null;
  let maxProfit: number | null = null;
  let winCount = 0;
  let moexWinCount = 0;
  let forexWinCount = 0;

  const equitySeries: BacktestEquityPoint[] = [];

  for (let index = 0; index < closed.length; index += 1) {
    const position = closed[index]!;
    const tradePnl = tradePnls[index] ?? 0;

    let moexTradePnl = 0;
    let forexTradePnl = 0;

    if (filteredLegs && selectedKeys != null) {
      for (const key of selectedKeys) {
        const keyPnl = calcBacktestPositionTradePnlForLegKey(position, payoutPercent, key);
        if (isBacktestingUsdHedgeLeg(key)) {
          forexTradePnl += keyPnl;
        } else {
          moexTradePnl += keyPnl;
        }
      }
    } else {
      const legPnl = calcBacktestPositionPnlBreakdown(position, payoutPercent);
      moexTradePnl = legPnl.moexPnlNet;
      forexTradePnl = legPnl.forexPnl;
    }

    if (tradePnl > 0) {
      winCount += 1;
    }
    if (moexTradePnl > 0) {
      moexWinCount += 1;
    }
    if (forexTradePnl > 0) {
      forexWinCount += 1;
    }
    if (maxLoss == null || tradePnl < maxLoss) {
      maxLoss = tradePnl;
    }
    if (maxProfit == null || tradePnl > maxProfit) {
      maxProfit = tradePnl;
    }

    equity += tradePnl;
    moexEquity += moexTradePnl;
    forexEquity += forexTradePnl;
    if (equity > peak) {
      peak = equity;
    }
    const drawdown = peak - equity;
    if (drawdown > maxDrawdown) {
      maxDrawdown = drawdown;
    }
    if (peak > 0) {
      const drawdownPercent = (drawdown / peak) * 100;
      if (drawdownPercent > maxDrawdownPercent) {
        maxDrawdownPercent = drawdownPercent;
      }
    }

    equitySeries.push({
      time: position.exitTime ?? position.entryTime,
      label: dayjs.unix(position.exitTime ?? position.entryTime).format('DD.MM.YY'),
      tradePnl,
      equity,
      moexTradePnl,
      moexEquity,
      forexTradePnl,
      forexEquity,
      drawdown,
    });
  }

  return {
    winRatePercent: closed.length > 0 ? (winCount / closed.length) * 100 : null,
    moexWinRatePercent: closed.length > 0 ? (moexWinCount / closed.length) * 100 : null,
    forexWinRatePercent: closed.length > 0 ? (forexWinCount / closed.length) * 100 : null,
    maxDrawdown,
    maxDrawdownPercent,
    maxLoss,
    maxProfit,
    equitySeries,
    closedCount: closed.length,
    winCount,
    moexWinCount,
    forexWinCount,
  };
}

const QUARTER_INDEXES: readonly BacktestFuturesQuarterIndex[] = [1, 2, 3, 4];

/** Метка календарного квартала: Q1'26 */
export function formatBacktestingCalendarQuarterLabel(year: number, quarterIndex: BacktestFuturesQuarterIndex): string {
  const yearSuffix = String(year % 100).padStart(2, '0');
  return `Q${quarterIndex}'${yearSuffix}`;
}

/**
 * Календарный квартал по unix-времени закрытия (для вечных пар без contractQuarter).
 * Q1 = янв–мар, Q2 = апр–июн, Q3 = июл–сен, Q4 = окт–дек.
 */
export function resolveBacktestingCalendarQuarterFromUnixSec(
  unixSec: number,
): { year: number; quarterIndex: BacktestFuturesQuarterIndex; quarterLabel: string } | null {
  if (!Number.isFinite(unixSec)) {
    return null;
  }

  const date = dayjs.unix(unixSec);
  const quarterIndex = (Math.floor(date.month() / 3) + 1) as BacktestFuturesQuarterIndex;
  const year = date.year();

  return {
    year,
    quarterIndex,
    quarterLabel: formatBacktestingCalendarQuarterLabel(year, quarterIndex),
  };
}

/** Метка пустой ячейки: контрактная (6.25) или календарная (Q2'25) */
function emptyQuarterCellLabel(year: number, quarterIndex: BacktestFuturesQuarterIndex, calendarMode: boolean): string {
  if (calendarMode) {
    return formatBacktestingCalendarQuarterLabel(year, quarterIndex);
  }
  const expiryMonth = quarterIndex * 3;
  const yearSuffix = String(year % 100).padStart(2, '0');
  return `${expiryMonth}.${yearSuffix}`;
}

/** Собирает годы и заполняет пустые ячейки сетки */
function finalizeQuarterlyReturnGrid(
  cellsByKey: Record<string, BacktestQuarterlyReturnCell>,
  yearsSet: Set<number>,
  calendarMode: boolean,
): BacktestQuarterlyReturnGrid {
  const yearsFromData = [...yearsSet].sort((a, b) => a - b);
  const years: number[] = [];
  if (yearsFromData.length > 0) {
    const minYear = yearsFromData[0]!;
    const maxYear = yearsFromData[yearsFromData.length - 1]!;
    for (let year = minYear; year <= maxYear; year += 1) {
      years.push(year);
    }
  }

  for (const year of years) {
    for (const quarterIndex of QUARTER_INDEXES) {
      const key = getBacktestingQuarterlyReturnCellKey(year, quarterIndex);
      if (cellsByKey[key] != null) {
        continue;
      }
      cellsByKey[key] = {
        quarterLabel: emptyQuarterCellLabel(year, quarterIndex, calendarMode),
        year,
        quarterIndex,
        pnl: null,
      };
    }
  }

  return {
    years,
    quarterIndexes: QUARTER_INDEXES,
    cellsByKey,
  };
}

/**
 * Строит сетку PnL по кварталам (годы × Q1–Q4).
 * Если у позиций есть `contractQuarter` — по контрактам; иначе (USDRUBF/CNYRUBF и др.) — по календарному кварталу выхода.
 */
export function buildBacktestingQuarterlyReturnGrid(
  positions: BacktestPosition[],
  payoutPercent: number,
  legAmountKey?: BacktestingPnlLegFilter,
): BacktestQuarterlyReturnGrid {
  const selectedKeys = normalizeBacktestingPnlLegKeys(legAmountKey);
  const hasContractQuarters = positions.some((position) => Boolean(position.contractQuarter?.trim()));

  if (hasContractQuarters) {
    const positionsByQuarter = new Map<string, BacktestPosition[]>();

    for (const position of positions) {
      const quarterLabel = position.contractQuarter?.trim();
      if (!quarterLabel) {
        continue;
      }
      const list = positionsByQuarter.get(quarterLabel) ?? [];
      list.push(position);
      positionsByQuarter.set(quarterLabel, list);
    }

    const yearsSet = new Set<number>();
    const cellsByKey: Record<string, BacktestQuarterlyReturnCell> = {};

    for (const [quarterLabel, quarterPositions] of positionsByQuarter) {
      const parsed = parseBacktestingContractQuarterLabel(quarterLabel);
      if (parsed == null) {
        continue;
      }

      yearsSet.add(parsed.year);
      const pnl =
        selectedKeys != null
          ? quarterPositions.reduce((sum, position) => sum + calcBacktestPositionTradePnl(position, payoutPercent, selectedKeys), 0)
          : calcBacktestTotalPnlWithPayout(quarterPositions, payoutPercent).totalPnl;
      const key = getBacktestingQuarterlyReturnCellKey(parsed.year, parsed.quarterIndex);
      cellsByKey[key] = {
        quarterLabel: parsed.quarterLabel,
        year: parsed.year,
        quarterIndex: parsed.quarterIndex,
        pnl,
      };
    }

    return finalizeQuarterlyReturnGrid(cellsByKey, yearsSet, false);
  }

  /** Вечные / спот-пары: агрегация по календарному кварталу закрытия */
  const closed = getClosedPositionsSorted(positions);
  const positionsByKey = new Map<string, BacktestPosition[]>();
  const yearsSet = new Set<number>();

  for (const position of closed) {
    const exitSec = position.exitTime;
    if (exitSec == null) {
      continue;
    }
    const parsed = resolveBacktestingCalendarQuarterFromUnixSec(exitSec);
    if (parsed == null) {
      continue;
    }
    yearsSet.add(parsed.year);
    const key = getBacktestingQuarterlyReturnCellKey(parsed.year, parsed.quarterIndex);
    const list = positionsByKey.get(key) ?? [];
    list.push(position);
    positionsByKey.set(key, list);
  }

  const cellsByKey: Record<string, BacktestQuarterlyReturnCell> = {};

  for (const [key, quarterPositions] of positionsByKey) {
    const firstExit = quarterPositions[0]?.exitTime;
    const parsed = firstExit != null ? resolveBacktestingCalendarQuarterFromUnixSec(firstExit) : null;
    if (parsed == null) {
      continue;
    }
    const pnl =
      selectedKeys != null
        ? quarterPositions.reduce((sum, position) => sum + calcBacktestPositionTradePnl(position, payoutPercent, selectedKeys), 0)
        : calcBacktestTotalPnlWithPayout(quarterPositions, payoutPercent).totalPnl;
    cellsByKey[key] = {
      quarterLabel: parsed.quarterLabel,
      year: parsed.year,
      quarterIndex: parsed.quarterIndex,
      pnl,
    };
  }

  return finalizeQuarterlyReturnGrid(cellsByKey, yearsSet, true);
}

/**
 * Строит сетку PnL по календарным месяцам закрытия (годы × 12 месяцев).
 * Месяцы группируются в Q1–Q4; контрактный `contractQuarter` не используется —
 * только дата выхода.
 */
export function buildBacktestingMonthlyReturnGrid(
  positions: BacktestPosition[],
  payoutPercent: number,
  legAmountKey?: BacktestingPnlLegFilter,
): BacktestMonthlyReturnGrid {
  const selectedKeys = normalizeBacktestingPnlLegKeys(legAmountKey);
  const closed = getClosedPositionsSorted(positions);
  const positionsByKey = new Map<string, BacktestPosition[]>();
  const yearsSet = new Set<number>();

  for (const position of closed) {
    const exitSec = position.exitTime;
    if (exitSec == null) {
      continue;
    }
    const parsed = resolveBacktestingCalendarMonthFromUnixSec(exitSec);
    if (parsed == null) {
      continue;
    }
    yearsSet.add(parsed.year);
    const key = getBacktestingMonthlyReturnCellKey(parsed.year, parsed.monthIndex);
    const list = positionsByKey.get(key) ?? [];
    list.push(position);
    positionsByKey.set(key, list);
  }

  const yearsFromData = [...yearsSet].sort((a, b) => a - b);
  const years: number[] = [];
  if (yearsFromData.length > 0) {
    const minYear = yearsFromData[0]!;
    const maxYear = yearsFromData[yearsFromData.length - 1]!;
    for (let year = minYear; year <= maxYear; year += 1) {
      years.push(year);
    }
  }

  const cellsByKey: Record<string, BacktestMonthlyReturnCell> = {};

  for (const year of years) {
    for (const monthIndex of BACKTESTING_CALENDAR_MONTH_INDEXES) {
      const key = getBacktestingMonthlyReturnCellKey(year, monthIndex);
      const quarterIndex = resolveBacktestingQuarterIndexFromMonth(monthIndex)!;
      const monthPositions = positionsByKey.get(key);
      const pnl =
        monthPositions == null
          ? null
          : selectedKeys != null
            ? monthPositions.reduce(
                (sum, position) => sum + calcBacktestPositionTradePnl(position, payoutPercent, selectedKeys),
                0,
              )
            : calcBacktestTotalPnlWithPayout(monthPositions, payoutPercent).totalPnl;
      cellsByKey[key] = {
        year,
        monthIndex,
        quarterIndex,
        monthLabel: formatBacktestingCalendarMonthLabel(year, monthIndex),
        pnl,
      };
    }
  }

  return {
    years,
    monthIndexes: BACKTESTING_CALENDAR_MONTH_INDEXES,
    quarterIndexes: QUARTER_INDEXES,
    monthsByQuarter: BACKTESTING_MONTHS_BY_QUARTER,
    cellsByKey,
  };
}

/** Уровень интенсивности ячейки тепловой карты (−4…0…+4) */
export type BacktestPnlHeatLevel = -4 | -3 | -2 | -1 | 0 | 1 | 2 | 3 | 4;

/** Индекс дня недели: 0 = пн … 6 = вс */
export type BacktestWeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Ячейка тепловой карты: день недели × час */
export interface BacktestHourlyPnlHeatCell {
  /** День недели (0 = пн) */
  weekday: BacktestWeekdayIndex;
  /** Час 0–23 */
  hour: number;
  /** Суммарный PnL закрытий в этот слот; null — нет сделок */
  pnl: number | null;
  /** Число закрытых сделок */
  tradeCount: number;
  /** Интенсивность для окраски */
  level: BacktestPnlHeatLevel;
}

/** Тепловая карта PnL по часу суток и дню недели */
export interface BacktestHourlyPnlHeatmap {
  /** Строки: пн→вс, в каждой 24 ячейки (часы 0–23) */
  rows: BacktestHourlyPnlHeatCell[][];
  /** Макс. |PnL| в слоте */
  maxAbsPnl: number;
  /** Число слотов со сделками */
  activeSlotCount: number;
}

/** Уровень −4…+4 по отношению к maxAbsPnl */
export function resolveBacktestingPnlHeatLevel(pnl: number | null, maxAbsPnl: number): BacktestPnlHeatLevel {
  if (pnl == null || pnl === 0 || maxAbsPnl <= 0) {
    return 0;
  }

  const ratio = Math.min(1, Math.abs(pnl) / maxAbsPnl);
  const magnitude = (ratio <= 0.25 ? 1 : ratio <= 0.5 ? 2 : ratio <= 0.75 ? 3 : 4) as 1 | 2 | 3 | 4;
  return (pnl > 0 ? magnitude : -magnitude) as BacktestPnlHeatLevel;
}

/** dayjs().day(): вс=0 → пн=0…вс=6 */
function toMondayBasedWeekday(jsDay: number): BacktestWeekdayIndex {
  return ((jsDay + 6) % 7) as BacktestWeekdayIndex;
}

function hourlySlotKey(weekday: BacktestWeekdayIndex, hour: number): string {
  return `${weekday}-${hour}`;
}

/**
 * Строит тепловую карту PnL по часу входа в сделку (строки — дни недели, колонки — часы 0–23).
 */
export function buildBacktestingHourlyPnlHeatmap(
  positions: BacktestPosition[],
  payoutPercent: number,
  legAmountKey?: BacktestingPnlLegFilter,
): BacktestHourlyPnlHeatmap | null {
  const closed = getClosedPositionsSorted(positions);
  if (closed.length === 0) {
    return null;
  }

  const pnlBySlot = new Map<string, { pnl: number; tradeCount: number }>();

  for (const position of closed) {
    const entryAt = dayjs.unix(position.entryTime);
    const weekday = toMondayBasedWeekday(entryAt.day());
    const hour = entryAt.hour();
    const key = hourlySlotKey(weekday, hour);
    const tradePnl = calcBacktestPositionTradePnl(position, payoutPercent, legAmountKey);
    const existing = pnlBySlot.get(key);
    if (existing == null) {
      pnlBySlot.set(key, { pnl: tradePnl, tradeCount: 1 });
    } else {
      existing.pnl += tradePnl;
      existing.tradeCount += 1;
    }
  }

  let maxAbsPnl = 0;
  for (const slot of pnlBySlot.values()) {
    maxAbsPnl = Math.max(maxAbsPnl, Math.abs(slot.pnl));
  }

  const rows: BacktestHourlyPnlHeatCell[][] = [];
  for (let weekday = 0; weekday < 7; weekday += 1) {
    const row: BacktestHourlyPnlHeatCell[] = [];
    for (let hour = 0; hour < 24; hour += 1) {
      const slot = pnlBySlot.get(hourlySlotKey(weekday as BacktestWeekdayIndex, hour));
      row.push({
        weekday: weekday as BacktestWeekdayIndex,
        hour,
        pnl: slot?.pnl ?? null,
        tradeCount: slot?.tradeCount ?? 0,
        level: slot != null ? resolveBacktestingPnlHeatLevel(slot.pnl, maxAbsPnl) : 0,
      });
    }
    rows.push(row);
  }

  return {
    rows,
    maxAbsPnl,
    activeSlotCount: pnlBySlot.size,
  };
}
