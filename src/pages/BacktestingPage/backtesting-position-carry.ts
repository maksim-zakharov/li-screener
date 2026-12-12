// @ts-nocheck
import { calcForexLegCarryPnl } from './backtesting-forex-carry';
import {
  calcCexLegFundingPnl,
  isBacktestingCexFundingLeg,
  listCexLegFundingEvents,
  resolveBacktestingCexFundingLots,
} from './backtesting-cex-funding';
import {
  calcMoexLegFundingPnl,
  listMoexLegFundingEvents,
  resolveBacktestingMoexRubfFundingQuantity,
  type BacktestingMoexFundingDayEvent,
} from './backtesting-moex-funding';
import { calcMoexLegRepoPnl } from './backtesting-moex-repo';
import { getBacktestingLegAmountKey } from './backtesting-config';
import {
  isBacktestingMoexEquityShareLeg,
  resolveBacktestingMoexMarginContracts,
} from './backtesting-leg-buying-power';
import {
  normalizeBacktestingPnlLegKeys,
  type BacktestingPnlLegFilter,
} from './backtesting-payout';
import type { FundingHistoryItem } from '@/api/pump-api';
import type { BacktestOrder, BacktestPosition } from './backtesting-types';

/** Lookup ГО по символу ноги (UI / fetch / base). */
function lookupLegInitialMarginRub(
  symbol: string,
  legInitialMargins: Record<string, number> | undefined,
): number | null {
  if (legInitialMargins == null) {
    return null;
  }
  const bare = symbol.replace(/^MOEX:/i, '').trim();
  const candidates = [symbol, bare, getBacktestingLegAmountKey(bare)];
  for (const key of candidates) {
    const value = legInitialMargins[key];
    if (value != null && Number.isFinite(value) && value > 0) {
      return value;
    }
  }
  return null;
}

/** Накопленный вход по ноге (amount / contracts) */
interface PositionLegEntryTotals {
  /** Сумма amount entry/average */
  amount: number;
  /** Сумма contracts entry/average */
  contracts: number;
}

/** Индекс заявок одной позиции: входы по символу + exits */
interface PositionOrdersBucket {
  /** Входы/усреднения по символу */
  entriesBySymbol: Map<string, PositionLegEntryTotals>;
  /** Заявки выхода */
  exits: BacktestOrder[];
}

/** Пустой carry */
const EMPTY_CARRY: BacktestPositionCarryPnl = { swapPnl: 0, repoPnl: 0, fundingPnl: 0 };

/** Фандинг ноги с посуточной разбивкой */
export interface BacktestPositionFundingLegDetails {
  /** Символ ноги */
  symbol: string;
  /** Сумма фандинга за удержание, ₽ */
  fundingPnl: number;
  /** Контракты, по которым считался фандинг */
  contracts: number;
  /** Дневные начисления */
  days: BacktestingMoexFundingDayEvent[];
}

/** Перенос Forex (своп), РЕПО и фандинг MOEX *RUBF по позиции */
export interface BacktestPositionCarryPnl {
  /** Свопы Forex, ₽ */
  swapPnl: number;
  /** РЕПО MOEX, ₽ */
  repoPnl: number;
  /** Фандинг MOEX *RUBF, ₽ */
  fundingPnl: number;
}

/** Сторона ноги при удержании по заявке выхода */
function getHeldLegSide(exitOrderSide: BacktestOrder['side']): 'long' | 'short' {
  return exitOrderSide === 'sell' ? 'long' : 'short';
}

/**
 * Один проход по orders → bucket на positionId.
 * Убирает O(positions × orders) filter в UI/сводке.
 */
export function indexBacktestOrdersByPosition(orders: BacktestOrder[]): Map<string, PositionOrdersBucket> {
  const byPosition = new Map<string, PositionOrdersBucket>();

  for (const order of orders) {
    let bucket = byPosition.get(order.positionId);
    if (bucket == null) {
      bucket = { entriesBySymbol: new Map(), exits: [] };
      byPosition.set(order.positionId, bucket);
    }

    if (order.reason === 'entry' || order.reason === 'average') {
      const prev = bucket.entriesBySymbol.get(order.symbol) ?? { amount: 0, contracts: 0 };
      prev.amount += order.amount;
      prev.contracts += order.contracts ?? 0;
      bucket.entriesBySymbol.set(order.symbol, prev);
      continue;
    }

    if (order.reason === 'exit' || order.reason === 'period_end' || order.reason === 'day_end') {
      bucket.exits.push(order);
    }
  }

  return byPosition;
}

function resolveEntryTotals(
  bucket: PositionOrdersBucket | undefined,
  exitOrder: BacktestOrder,
): PositionLegEntryTotals {
  const fromIndex = bucket?.entriesBySymbol.get(exitOrder.symbol);
  if (fromIndex != null) {
    return fromIndex;
  }
  return {
    amount: exitOrder.amount,
    contracts: exitOrder.contracts != null && exitOrder.contracts > 0 ? exitOrder.contracts : 0,
  };
}

/** Carry по уже проиндексированному bucket позиции */
function calcCarryFromBucket(
  position: BacktestPosition,
  bucket: PositionOrdersBucket | undefined,
  legFundingHistories: Record<string, FundingHistoryItem[]>,
  legAmountKey: BacktestingPnlLegFilter | undefined,
  legInitialMargins: Record<string, number>,
): BacktestPositionCarryPnl {
  if (position.exitTime == null || bucket == null || bucket.exits.length === 0) {
    return EMPTY_CARRY;
  }

  const keys = normalizeBacktestingPnlLegKeys(legAmountKey);
  let swapPnl = 0;
  let repoPnl = 0;
  let fundingPnl = 0;

  for (const order of bucket.exits) {
    if (keys != null && !keys.includes(getBacktestingLegAmountKey(order.symbol))) {
      continue;
    }

    const legSide = getHeldLegSide(order.side);
    swapPnl += calcForexLegCarryPnl(
      order.symbol,
      legSide,
      order.quantity,
      position.entryTime,
      position.exitTime,
    );

    const entry = resolveEntryTotals(bucket, order);
    const repoContracts =
      resolveBacktestingMoexMarginContracts({
        symbol: order.symbol,
        quantity: order.quantity,
        amount: entry.amount > 0 ? entry.amount : order.amount,
        ...(entry.contracts > 0
          ? { contracts: entry.contracts }
          : order.contracts != null
            ? { contracts: order.contracts }
            : {}),
      }) ?? 0;
    const isEquity = isBacktestingMoexEquityShareLeg(order.symbol);
    const repoQuantity = isEquity ? order.quantity : repoContracts;
    repoPnl += calcMoexLegRepoPnl(
      order.symbol,
      repoQuantity,
      order.price,
      position.entryTime,
      position.exitTime,
      {
        initialMarginPerContract: isEquity
          ? null
          : lookupLegInitialMarginRub(order.symbol, legInitialMargins),
      },
    );

    fundingPnl += calcMoexLegFundingPnl(
      order.symbol,
      legSide,
      resolveBacktestingMoexRubfFundingQuantity(order.symbol, {
        quantity: order.quantity,
        amount: entry.amount,
        ...(entry.contracts > 0 ? { contracts: entry.contracts } : {}),
      }),
      position.entryTime,
      position.exitTime,
      legFundingHistories[order.symbol] ?? [],
    );
    fundingPnl += calcCexLegFundingPnl(
      order.symbol,
      legSide,
      resolveBacktestingCexFundingLots({
        quantity: order.quantity,
        ...(entry.contracts > 0 ? { contracts: entry.contracts } : {}),
      }),
      position.entryTime,
      position.exitTime,
      legFundingHistories[order.symbol] ?? [],
    );
  }

  return { swapPnl, repoPnl, fundingPnl };
}

/** Считает свопы, РЕПО и фандинг по заявкам выхода позиции */
export function calcBacktestPositionCarryPnl(
  position: BacktestPosition,
  orders: BacktestOrder[],
  legFundingHistories: Record<string, FundingHistoryItem[]> = {},
  legAmountKey?: BacktestingPnlLegFilter,
  legInitialMargins: Record<string, number> = {},
): BacktestPositionCarryPnl {
  const bucket = indexBacktestOrdersByPosition(orders).get(position.id);
  return calcCarryFromBucket(position, bucket, legFundingHistories, legAmountKey, legInitialMargins);
}

/**
 * Carry по всем позициям за один индекс orders.
 * Для таблицы результатов / сводки — O(orders + positions), без filter на строку.
 */
export function buildBacktestCarryPnlByPositionId(
  positions: BacktestPosition[],
  orders: BacktestOrder[],
  legFundingHistories: Record<string, FundingHistoryItem[]> = {},
  legAmountKey?: BacktestingPnlLegFilter,
  legInitialMargins: Record<string, number> = {},
): Map<string, BacktestPositionCarryPnl> {
  const byPosition = indexBacktestOrdersByPosition(orders);
  const result = new Map<string, BacktestPositionCarryPnl>();

  for (const position of positions) {
    result.set(
      position.id,
      calcCarryFromBucket(
        position,
        byPosition.get(position.id),
        legFundingHistories,
        legAmountKey,
        legInitialMargins,
      ),
    );
  }

  return result;
}

/**
 * Фандинг по каждой *RUBF-ноге с дневными начислениями (только ноги с событиями).
 * Порядок — по символу.
 */
export function calcBacktestPositionFundingDetailsByLeg(
  position: BacktestPosition,
  orders: BacktestOrder[],
  legFundingHistories: Record<string, FundingHistoryItem[]> = {},
  legAmountKey?: BacktestingPnlLegFilter,
): BacktestPositionFundingLegDetails[] {
  if (position.exitTime == null) {
    return [];
  }

  const bucket = indexBacktestOrdersByPosition(orders).get(position.id);
  if (bucket == null || bucket.exits.length === 0) {
    return [];
  }

  const keys = normalizeBacktestingPnlLegKeys(legAmountKey);
  const bySymbol = new Map<string, BacktestPositionFundingLegDetails>();

  for (const order of bucket.exits) {
    if (keys != null && !keys.includes(getBacktestingLegAmountKey(order.symbol))) {
      continue;
    }

    const entry = resolveEntryTotals(bucket, order);
    const legSide = getHeldLegSide(order.side);
    const history = legFundingHistories[order.symbol] ?? [];
    const contracts = isBacktestingCexFundingLeg(order.symbol)
      ? resolveBacktestingCexFundingLots({
          quantity: order.quantity,
          ...(entry.contracts > 0 ? { contracts: entry.contracts } : {}),
        })
      : resolveBacktestingMoexRubfFundingQuantity(order.symbol, {
          quantity: order.quantity,
          amount: entry.amount,
          ...(entry.contracts > 0 ? { contracts: entry.contracts } : {}),
        });
    const days = isBacktestingCexFundingLeg(order.symbol)
      ? listCexLegFundingEvents(
          order.symbol,
          legSide,
          contracts,
          position.entryTime,
          position.exitTime,
          history,
        )
      : listMoexLegFundingEvents(
          order.symbol,
          legSide,
          contracts,
          position.entryTime,
          position.exitTime,
          history,
        );

    if (days.length === 0) {
      continue;
    }

    const fundingPnl = days.reduce((sum, day) => sum + day.paymentRub, 0);
    const prev = bySymbol.get(order.symbol);
    if (prev == null) {
      bySymbol.set(order.symbol, {
        symbol: order.symbol,
        fundingPnl,
        contracts,
        days: [...days],
      });
      continue;
    }

    bySymbol.set(order.symbol, {
      symbol: order.symbol,
      fundingPnl: prev.fundingPnl + fundingPnl,
      contracts: prev.contracts + contracts,
      days: [...prev.days, ...days].sort((left, right) => left.settlementMs - right.settlementMs),
    });
  }

  return [...bySymbol.values()].sort((left, right) => left.symbol.localeCompare(right.symbol));
}

/**
 * Фандинг по каждой *RUBF-ноге позиции (только ненулевые).
 * Порядок — по символу.
 */
export function calcBacktestPositionFundingByLeg(
  position: BacktestPosition,
  orders: BacktestOrder[],
  legFundingHistories: Record<string, FundingHistoryItem[]> = {},
  legAmountKey?: BacktestingPnlLegFilter,
): Array<{ symbol: string; fundingPnl: number }> {
  return calcBacktestPositionFundingDetailsByLeg(position, orders, legFundingHistories, legAmountKey)
    .filter((leg) => leg.fundingPnl !== 0)
    .map(({ symbol, fundingPnl }) => ({ symbol, fundingPnl }));
}

/** Суммирует свопы, РЕПО и фандинг по всем позициям */
export function calcBacktestTotalCarryPnl(
  positions: BacktestPosition[],
  orders: BacktestOrder[],
  legFundingHistories: Record<string, FundingHistoryItem[]> = {},
  legAmountKey?: BacktestingPnlLegFilter,
  legInitialMargins: Record<string, number> = {},
): BacktestPositionCarryPnl {
  const byPosition = buildBacktestCarryPnlByPositionId(
    positions,
    orders,
    legFundingHistories,
    legAmountKey,
    legInitialMargins,
  );

  let swapPnl = 0;
  let repoPnl = 0;
  let fundingPnl = 0;
  for (const carry of byPosition.values()) {
    swapPnl += carry.swapPnl;
    repoPnl += carry.repoPnl;
    fundingPnl += carry.fundingPnl;
  }

  return { swapPnl, repoPnl, fundingPnl };
}
