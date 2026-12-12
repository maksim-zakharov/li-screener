// @ts-nocheck
import {
  isBacktestingMoexEquityShareLeg,
  isBacktestingMoexFuturesLeg,
  isBacktestingMoexLeg,
  resolveBacktestingMoexMarginContracts,
} from './backtesting-leg-buying-power';
import { calcMoexCommissionRub, calcMoexEquityShareCommissionRub } from './backtesting-moex-commission';
import type { BacktestOrder } from './backtesting-types';

/** ГО ISS по символу заявки из карты ног */
function lookupOrderInitialMarginRub(
  symbol: string,
  legInitialMargins: Record<string, number> | undefined,
): number | null {
  if (legInitialMargins == null) {
    return null;
  }
  const bare = symbol.replace(/^MOEX:/i, '').trim();
  const candidates = [symbol, bare];
  for (const key of candidates) {
    const value = legInitialMargins[key];
    if (value != null && Number.isFinite(value) && value > 0) {
      return value;
    }
  }
  return null;
}

/** Нотионал акции TQBR для комиссии: amount или цена × акции */
function resolveEquityShareNotionalRub(order: BacktestOrder): number | null {
  if (order.amount != null && Number.isFinite(order.amount) && order.amount > 0) {
    return order.amount;
  }
  if (
    Number.isFinite(order.price) &&
    order.price > 0 &&
    Number.isFinite(order.quantity) &&
    order.quantity > 0
  ) {
    return order.price * order.quantity;
  }
  return null;
}

/**
 * Комиссия MOEX по одной заявке:
 * - фьючи: 0,01% × (контракты × ГО ISS);
 * - акции TQBR: 0,03% от нотионала на каждую ногу (обычка и преф).
 * Контракты фьючей — из `order.contracts` или оценки *RUBF по объёму; не `quantity` (объём/цена).
 */
export function calcBacktestOrderMoexCommissionRub(
  order: BacktestOrder,
  legInitialMargins: Record<string, number> = {},
): number {
  if (!isBacktestingMoexLeg(order.symbol)) {
    return 0;
  }

  if (isBacktestingMoexEquityShareLeg(order.symbol)) {
    const notional = resolveEquityShareNotionalRub(order);
    if (notional == null) {
      return 0;
    }
    return calcMoexEquityShareCommissionRub(notional);
  }

  if (!isBacktestingMoexFuturesLeg(order.symbol)) {
    return 0;
  }

  const contracts = resolveBacktestingMoexMarginContracts(order);
  if (contracts == null || !(contracts > 0)) {
    return 0;
  }

  const go = lookupOrderInitialMarginRub(order.symbol, legInitialMargins);
  if (go == null) {
    return 0;
  }

  return calcMoexCommissionRub(contracts * go);
}

/** Суммарная комиссия MOEX по позиции (все MOEX-заявки: вход, усреднение, выход) */
export function calcBacktestPositionMoexCommissionRub(
  orders: BacktestOrder[],
  positionId: string,
  legInitialMargins: Record<string, number> = {},
): number {
  return orders
    .filter((order) => order.positionId === positionId)
    .reduce((sum, order) => sum + calcBacktestOrderMoexCommissionRub(order, legInitialMargins), 0);
}
