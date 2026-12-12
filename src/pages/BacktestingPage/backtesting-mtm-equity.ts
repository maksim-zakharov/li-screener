// @ts-nocheck
import dayjs from 'dayjs';

import type { FundingHistoryItem } from '@/api/pump-api';

import {
  getBacktestingLegPnlMultiplier,
  isBacktestingRubQuotedForexLeg,
  isBacktestingUsdHedgeLeg,
} from './backtesting-config';
import { calcForexLegCarryPnl } from './backtesting-forex-carry';
import {
  getBacktestingLegForexVolumeUsdPerLot,
  isBacktestingForexLeg,
  isBacktestingMoexEquityShareLeg,
  resolveBacktestingMoexMarginContracts,
} from './backtesting-leg-buying-power';
import { calcMoexLegFundingPnl, resolveBacktestingMoexRubfFundingQuantity } from './backtesting-moex-funding';
import { calcMoexLegRepoPnl } from './backtesting-moex-repo';
import { calcBacktestOrderMoexCommissionRub } from './backtesting-position-commission';
import type { BacktestAlignedBar, BacktestOrder } from './backtesting-types';

/** Базис открытой ноги */
interface LegCostBasis {
  /** Количество (движок) */
  quantity: number;
  /** Сумма price × quantity */
  cost: number;
  /** Сторона позиции */
  side: 'long' | 'short';
  /** Сумма amount входных заявок (для РЕПО/фандинга) */
  entryAmount: number;
  /** Сумма contracts входных заявок */
  entryContracts: number;
}

/** Открытая позиция для MTM */
interface OpenMtmPosition {
  /** Время первого входа */
  entryTime: number;
  /** Базис по символам */
  basis: Record<string, LegCostBasis>;
}

/** Точка кривой MTM-эквити */
export interface BacktestMtmEquityPoint {
  /** Время свечи (unix sec) */
  time: number;
  /** Подпись оси X */
  label: string;
  /** Эквити MOEX = депозит + цена + carry − комиссия */
  moexEquity: number;
  /** Эквити Forex (null если площадка выключена) */
  forexEquity: number | null;
  /** Суммарная эквити видимых площадок */
  totalEquity: number;
  /** Нереализованный ценовой PnL MOEX на баре */
  moexUnrealizedPnl: number;
  /** Нереализованный ценовой PnL Forex на баре */
  forexUnrealizedPnl: number;
}

/** Результат построения MTM-эквити */
export interface BacktestMtmEquitySeries {
  /** Точки по свечам */
  points: BacktestMtmEquityPoint[];
  /** Стартовый депозит MOEX, ₽ */
  moexDepositRub: number;
  /** Стартовый депозит Forex, ₽ */
  forexDepositRub: number;
  /** Показывать серию Forex */
  includeForex: boolean;
}

/** Параметры построения MTM-эквити */
export interface BuildBacktestMtmEquityParams {
  /** Выровненные свечи */
  alignedBars: BacktestAlignedBar[];
  /** Заявки бэктеста */
  orders: BacktestOrder[];
  /** Стартовый депозит MOEX, ₽ */
  moexDepositRub: number;
  /** Стартовый депозит Forex, ₽ */
  forexDepositRub: number;
  /** История фандинга *RUBF */
  legFundingHistories?: Record<string, FundingHistoryItem[]>;
  /** ГО ISS по ногам */
  legInitialMargins?: Record<string, number>;
  /**
   * Принудительно включить/выключить Forex.
   * По умолчанию: forexDepositRub > 0 или есть forex-заявки.
   */
  includeForex?: boolean;
  /** Макс. точек на графике; 0 = без лимита */
  maxPoints?: number;
}

function isExitReason(reason: BacktestOrder['reason']): boolean {
  return reason === 'exit' || reason === 'period_end' || reason === 'day_end';
}

function isEntryReason(reason: BacktestOrder['reason']): boolean {
  return reason === 'entry' || reason === 'average';
}

function lookupInitialMargin(
  symbol: string,
  legInitialMargins: Record<string, number> | undefined,
): number | null {
  if (legInitialMargins == null) {
    return null;
  }
  const bare = symbol.replace(/^MOEX:/i, '').trim();
  for (const key of [symbol, bare]) {
    const value = legInitialMargins[key];
    if (value != null && Number.isFinite(value) && value > 0) {
      return value;
    }
  }
  return null;
}

/** PnL ноги только по цене (без РЕПО / фандинга / комиссии) */
export function calcBacktestingLegPricePnl(
  symbol: string,
  leg: Pick<LegCostBasis, 'quantity' | 'cost' | 'side'>,
  markPrice: number,
): number {
  if (!(markPrice > 0) || !(leg.quantity > 0)) {
    return 0;
  }

  const avgPrice = leg.cost / leg.quantity;
  if (!(avgPrice > 0)) {
    return 0;
  }

  let pnl = 0;
  if (isBacktestingForexLeg(symbol)) {
    const lotVolumeUsd = getBacktestingLegForexVolumeUsdPerLot(symbol);
    if (lotVolumeUsd != null) {
      const notionalUsd = leg.quantity * lotVolumeUsd;
      if (isBacktestingRubQuotedForexLeg(symbol)) {
        pnl =
          leg.side === 'long'
            ? (markPrice - avgPrice) * notionalUsd
            : (avgPrice - markPrice) * notionalUsd;
      } else {
        const priceReturn =
          leg.side === 'long' ? (markPrice - avgPrice) / avgPrice : (avgPrice - markPrice) / avgPrice;
        pnl = priceReturn * notionalUsd;
      }
    }
  } else if (leg.side === 'long') {
    pnl = (markPrice - avgPrice) * leg.quantity;
  } else {
    pnl = (avgPrice - markPrice) * leg.quantity;
  }

  return pnl * getBacktestingLegPnlMultiplier(symbol);
}

/** Carry ноги: своп / РЕПО / фандинг за [entryTime, asOfTime] */
function calcLegCarryPnl(
  symbol: string,
  leg: LegCostBasis,
  entryTime: number,
  asOfTime: number,
  markPrice: number,
  legFundingHistories: Record<string, FundingHistoryItem[]>,
  legInitialMargins: Record<string, number>,
): { moex: number; forex: number } {
  if (asOfTime <= entryTime) {
    return { moex: 0, forex: 0 };
  }

  if (isBacktestingUsdHedgeLeg(symbol)) {
    return {
      moex: 0,
      forex: calcForexLegCarryPnl(symbol, leg.side, leg.quantity, entryTime, asOfTime),
    };
  }

  const repoContracts =
    resolveBacktestingMoexMarginContracts({
      symbol,
      quantity: leg.quantity,
      amount: leg.entryAmount > 0 ? leg.entryAmount : markPrice * leg.quantity,
      ...(leg.entryContracts > 0 ? { contracts: leg.entryContracts } : {}),
    }) ?? 0;
  const isEquity = isBacktestingMoexEquityShareLeg(symbol);
  const repoQuantity = isEquity ? leg.quantity : repoContracts;

  const repo = calcMoexLegRepoPnl(symbol, repoQuantity, markPrice, entryTime, asOfTime, {
    initialMarginPerContract: isEquity ? null : lookupInitialMargin(symbol, legInitialMargins),
  });

  const fundingQty = resolveBacktestingMoexRubfFundingQuantity(symbol, {
    quantity: leg.quantity,
    amount: leg.entryAmount > 0 ? leg.entryAmount : markPrice * leg.quantity,
    ...(leg.entryContracts > 0 ? { contracts: leg.entryContracts } : {}),
  });

  const funding = calcMoexLegFundingPnl(
    symbol,
    leg.side,
    fundingQty,
    entryTime,
    asOfTime,
    legFundingHistories[symbol] ?? [],
  );

  return { moex: repo + funding, forex: 0 };
}

function applyOrderToBasis(basis: Record<string, LegCostBasis>, order: BacktestOrder): void {
  const side: 'long' | 'short' = order.side === 'buy' ? 'long' : 'short';
  const prev = basis[order.symbol];
  const orderContracts = order.contracts != null && order.contracts > 0 ? order.contracts : 0;

  if (!prev) {
    basis[order.symbol] = {
      quantity: order.quantity,
      cost: order.price * order.quantity,
      side,
      entryAmount: order.amount,
      entryContracts: orderContracts,
    };
    return;
  }

  if (prev.side === side) {
    prev.quantity += order.quantity;
    prev.cost += order.price * order.quantity;
    prev.entryAmount += order.amount;
    prev.entryContracts += orderContracts;
    return;
  }

  const closedQty = Math.min(prev.quantity, order.quantity);
  const netQty = prev.quantity - order.quantity;
  if (netQty > 0) {
    const remainFraction = netQty / (netQty + closedQty);
    prev.cost = (prev.cost / (prev.quantity)) * netQty;
    prev.quantity = netQty;
    prev.entryAmount *= remainFraction;
    prev.entryContracts *= remainFraction;
  } else if (netQty < 0) {
    prev.side = side;
    prev.quantity = -netQty;
    prev.cost = order.price * prev.quantity;
    prev.entryAmount = order.amount;
    prev.entryContracts = orderContracts;
  } else {
    delete basis[order.symbol];
  }
}

function sumOpenPnl(
  openByPosition: Map<string, OpenMtmPosition>,
  legCloses: Record<string, number>,
  asOfTime: number,
  legFundingHistories: Record<string, FundingHistoryItem[]>,
  legInitialMargins: Record<string, number>,
): { moex: number; forex: number; moexPrice: number; forexPrice: number } {
  let moex = 0;
  let forex = 0;
  let moexPrice = 0;
  let forexPrice = 0;

  for (const open of openByPosition.values()) {
    for (const [symbol, leg] of Object.entries(open.basis)) {
      const mark = legCloses[symbol];
      if (mark == null) {
        continue;
      }
      const pricePnl = calcBacktestingLegPricePnl(symbol, leg, mark);
      const carry = calcLegCarryPnl(
        symbol,
        leg,
        open.entryTime,
        asOfTime,
        mark,
        legFundingHistories,
        legInitialMargins,
      );

      if (isBacktestingUsdHedgeLeg(symbol)) {
        forex += pricePnl + carry.forex;
        forexPrice += pricePnl;
      } else {
        moex += pricePnl + carry.moex;
        moexPrice += pricePnl;
      }
    }
  }

  return { moex, forex, moexPrice, forexPrice };
}

function realizePosition(
  openByPosition: Map<string, OpenMtmPosition>,
  positionId: string,
  legCloses: Record<string, number>,
  asOfTime: number,
  realized: { moex: number; forex: number },
  legFundingHistories: Record<string, FundingHistoryItem[]>,
  legInitialMargins: Record<string, number>,
): void {
  const open = openByPosition.get(positionId);
  if (open == null) {
    return;
  }

  for (const [symbol, leg] of Object.entries(open.basis)) {
    const mark = legCloses[symbol];
    if (mark == null) {
      continue;
    }
    const pricePnl = calcBacktestingLegPricePnl(symbol, leg, mark);
    const carry = calcLegCarryPnl(
      symbol,
      leg,
      open.entryTime,
      asOfTime,
      mark,
      legFundingHistories,
      legInitialMargins,
    );
    if (isBacktestingUsdHedgeLeg(symbol)) {
      realized.forex += pricePnl + carry.forex;
    } else {
      realized.moex += pricePnl + carry.moex;
    }
  }

  openByPosition.delete(positionId);
}

function downsamplePoints<T>(points: T[], maxPoints: number): T[] {
  if (maxPoints <= 0 || points.length <= maxPoints) {
    return points;
  }
  if (maxPoints === 1) {
    return points.slice(-1);
  }

  const result: T[] = [];
  const lastIndex = points.length - 1;
  for (let i = 0; i < maxPoints; i++) {
    const index = Math.round((i * lastIndex) / (maxPoints - 1));
    const point = points[index]!;
    if (result.length === 0 || result[result.length - 1] !== point) {
      result.push(point);
    }
  }
  return result;
}

/** Метрики просадки по кривой эквити */
export interface BacktestingEquityDrawdownMetrics {
  /** Макс. просадка, ₽ (пик − последующий минимум) */
  maxDrawdownRub: number;
  /** Макс. просадка, % от пика (не от стартового депозита) */
  maxDrawdownPercent: number;
  /**
   * Макс. время восстановления, sec:
   * от локального лоя в просадке до возврата к предыдущему хаю.
   */
  maxRecoverySec: number;
}

/** Точка эквити с временем для метрик просадки */
export interface BacktestingEquityTimePoint {
  /** Unix sec */
  time: number;
  /** Эквити, ₽ */
  equity: number;
}

/**
 * Максимальная просадка: max(локальный хай − последующий лой) по ряду эквити.
 * Пример: пик 2_000_000 → лой 1_500_000 → просадка 500_000.
 */
export function calcBacktestingEquityMaxDrawdown(equitySeries: readonly number[]): number {
  return calcBacktestingEquityDrawdownMetrics(
    equitySeries.map((equity, index) => ({ time: index, equity })),
    0,
  ).maxDrawdownRub;
}

/**
 * Просадка в ₽ / % от пика и макс. время от лоя до возврата к хаю.
 * `depositRub` оставлен для совместимости вызовов, на % не влияет.
 */
export function calcBacktestingEquityDrawdownMetrics(
  points: readonly BacktestingEquityTimePoint[],
  _depositRub: number = 0,
): BacktestingEquityDrawdownMetrics {
  if (points.length === 0) {
    return { maxDrawdownRub: 0, maxDrawdownPercent: 0, maxRecoverySec: 0 };
  }

  let peak = points[0]!.equity;
  let maxDrawdownRub = 0;
  let maxDrawdownPercent = 0;

  /** Идёт просадка относительно текущего peak */
  let inDrawdown = false;
  /** Время/значение локального лоя текущей просадки */
  let troughEquity = peak;
  let troughTime = points[0]!.time;
  let maxRecoverySec = 0;

  for (const point of points) {
    if (point.equity < peak) {
      if (!inDrawdown) {
        inDrawdown = true;
        troughEquity = point.equity;
        troughTime = point.time;
      } else if (point.equity < troughEquity) {
        troughEquity = point.equity;
        troughTime = point.time;
      }

      const drawdown = peak - point.equity;
      if (drawdown > maxDrawdownRub) {
        maxDrawdownRub = drawdown;
      }
      if (peak > 0) {
        const drawdownPercent = (drawdown / peak) * 100;
        if (drawdownPercent > maxDrawdownPercent) {
          maxDrawdownPercent = drawdownPercent;
        }
      }
      continue;
    }

    if (inDrawdown) {
      /** Вернулись к хаю (или выше) — время от локального лоя */
      const recoverySec = Math.max(0, point.time - troughTime);
      if (recoverySec > maxRecoverySec) {
        maxRecoverySec = recoverySec;
      }
      inDrawdown = false;
    }

    if (point.equity > peak) {
      peak = point.equity;
    }
    troughEquity = peak;
    troughTime = point.time;
  }

  if (inDrawdown) {
    const last = points[points.length - 1]!;
    const recoverySec = Math.max(0, last.time - troughTime);
    if (recoverySec > maxRecoverySec) {
      maxRecoverySec = recoverySec;
    }
  }

  return { maxDrawdownRub, maxDrawdownPercent, maxRecoverySec };
}

/** Формат длительности просадки (дни / часы / минуты) */
export function formatBacktestingDrawdownDuration(sec: number, locale: string): string {
  if (!(sec > 0) || !Number.isFinite(sec)) {
    return locale.startsWith('en') ? '0m' : '0 мин';
  }

  const totalMinutes = Math.round(sec / 60);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  const isEn = locale.startsWith('en');

  const parts: string[] = [];
  if (days > 0) {
    parts.push(isEn ? `${days}d` : `${days} д`);
  }
  if (hours > 0) {
    parts.push(isEn ? `${hours}h` : `${hours} ч`);
  }
  if (minutes > 0 || parts.length === 0) {
    parts.push(isEn ? `${minutes}m` : `${minutes} мин`);
  }
  return parts.join(' ');
}

/**
 * Кривая эквити по свечам: цена (MTM) + РЕПО + фандинг + forex-своп − комиссия MOEX.
 */
export function buildBacktestMtmEquitySeries(params: BuildBacktestMtmEquityParams): BacktestMtmEquitySeries {
  const {
    alignedBars,
    orders,
    moexDepositRub,
    forexDepositRub,
    legFundingHistories = {},
    legInitialMargins = {},
    maxPoints = 2_500,
  } = params;

  const hasForexOrders = orders.some((order) => isBacktestingUsdHedgeLeg(order.symbol));
  const includeForex = params.includeForex ?? (forexDepositRub > 0 || hasForexOrders);

  const ordersByTime = new Map<number, BacktestOrder[]>();
  for (const order of orders) {
    const bucket = ordersByTime.get(order.time);
    if (bucket != null) {
      bucket.push(order);
    } else {
      ordersByTime.set(order.time, [order]);
    }
  }

  const openByPosition = new Map<string, OpenMtmPosition>();
  const realized = { moex: 0, forex: 0 };
  const points: BacktestMtmEquityPoint[] = [];

  for (const bar of alignedBars) {
    const atBar = ordersByTime.get(bar.time) ?? [];
    const exits = atBar.filter((order) => isExitReason(order.reason));
    const entries = atBar.filter((order) => isEntryReason(order.reason));

    for (const order of exits) {
      realized.moex -= calcBacktestOrderMoexCommissionRub(order, legInitialMargins);
    }

    const exitPositionIds = new Set(exits.map((order) => order.positionId));
    for (const positionId of exitPositionIds) {
      realizePosition(
        openByPosition,
        positionId,
        bar.legCloses,
        bar.time,
        realized,
        legFundingHistories,
        legInitialMargins,
      );
    }

    for (const order of entries) {
      realized.moex -= calcBacktestOrderMoexCommissionRub(order, legInitialMargins);

      let open = openByPosition.get(order.positionId);
      if (open == null) {
        open = { entryTime: bar.time, basis: {} };
        openByPosition.set(order.positionId, open);
      }
      applyOrderToBasis(open.basis, order);
    }

    const openPnl = sumOpenPnl(
      openByPosition,
      bar.legCloses,
      bar.time,
      legFundingHistories,
      legInitialMargins,
    );
    const moexEquity = moexDepositRub + realized.moex + openPnl.moex;
    const forexEquity = includeForex ? forexDepositRub + realized.forex + openPnl.forex : null;
    const totalEquity = includeForex && forexEquity != null ? moexEquity + forexEquity : moexEquity;

    points.push({
      time: bar.time,
      label: dayjs.unix(bar.time).format('DD.MM HH:mm'),
      moexEquity,
      forexEquity,
      totalEquity,
      moexUnrealizedPnl: openPnl.moexPrice,
      forexUnrealizedPnl: openPnl.forexPrice,
    });
  }

  return {
    points: downsamplePoints(points, maxPoints),
    moexDepositRub,
    forexDepositRub,
    includeForex,
  };
}
