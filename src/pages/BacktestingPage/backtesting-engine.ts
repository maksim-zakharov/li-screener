// @ts-nocheck
import type { FundingHistoryItem } from '@/api/pump-api';

import {
  getBacktestingLegPnlMultiplier,
  getBacktestingSpreadTargetRatio,
  isBacktestingRubQuotedForexLeg,
  type BacktestingLeg,
} from './backtesting-config';
import {
  calcBacktestingLegOrderNotional,
  calcBacktestingLegQuantityFromVolume,
  isBacktestingForexLeg,
  isBacktestingMoexEquityShareLeg,
  getBacktestingLegForexVolumeUsdPerLot,
  resolveBacktestingMoexMarginContracts,
} from './backtesting-leg-buying-power';
import { calcForexLegCarryPnl } from './backtesting-forex-carry';
import { calcMoexLegRepoPnl } from './backtesting-moex-repo';
import {
  calcCexLegFundingPnl,
  resolveBacktestingCexFundingLots,
} from './backtesting-cex-funding';
import { calcMoexLegFundingPnl, resolveBacktestingMoexRubfFundingQuantity } from './backtesting-moex-funding';
import { calcBacktestOrderMoexCommissionRub } from './backtesting-position-commission';
import { getBacktestingLegExecutionPrice } from './backtesting-leg-bid-ask';
import {
  getLongEntryRatioLevel,
  getLongEntryDisplayLevel,
  getShortEntryRatioLevel,
  getShortEntryDisplayLevel,
} from './backtesting-chart-levels';
import {
  computeBacktestBollingerBands,
  isBacktestBollingerWideEnough,
  type BacktestBollingerBandPoint,
  type BacktestBollingerParams,
} from './backtesting-bollinger';
import {
  buildBacktestSlopeLevelsConfig,
  getSlopeLongEntryRatio,
  getSlopeLongStepwiseExitRatio,
  getSlopeShortEntryRatio,
  getSlopeShortFairExitRatio,
  getSlopeShortStepwiseExitRatio,
  type BacktestSlopeLevelsConfig,
  type BacktestSlopeLevelsParams,
} from './backtesting-slope-levels';
import type {
  BacktestAlignedBar,
  BacktestLoadedData,
  BacktestOrder,
  BacktestOrderReason,
  BacktestOrderSide,
  BacktestPosition,
  BacktestResult,
  BacktestSpreadDirection,
  BacktestTradeDirectionMode,
} from './backtesting-types';
import { scaleBacktestingLegAmountsForBar, scaleBacktestingLegAmountsForMartingale } from './backtesting-volume-scaling';
import {
  isBacktestingAtOrAfterCloseBeforeCutoffMsk,
  isBacktestingAtOrAfterTradeStartCutoffMsk,
} from './backtesting-session';

export type { BacktestTradeDirectionMode } from './backtesting-types';
export type { BacktestSlopeLevelsParams, BacktestSlopeLevelsConfig } from './backtesting-slope-levels';
export type { BacktestBollingerParams } from './backtesting-bollinger';

/** Параметры запуска бектеста */
export interface BacktestRunParams {
  /** Ноги пары (первая — покупаем при покупке спреда) */
  legs: BacktestingLeg[];
  /** Объёмы позиции по ногам (поле «Объём», не ПС и не маржа) */
  legAmounts: Record<string, number>;
  /**
   * Контракты по ногам (поле ввода). Для фандинга *RUBF: rate × contracts.
   * Масштабируется вместе с `legAmounts` (месяц / мартингейл).
   */
  legContracts?: Record<string, number>;
  /** Шаг цены в раздвижке (единицы графика, с учётом parity) */
  priceStep: number;
  /** Цель закрытия в единицах раздвижки (100 = ratio 1 при базе 100) */
  spreadTarget: number;
  /** База пары для ratio (parity close) */
  ratioBaseline: number;
  /** Макс. количество усреднений */
  maxAveragingCount: number;
  /** Сеточный режим: выход на один шаг от уровня входа, а не к цели */
  stepwiseExit?: boolean;
  /** Рост объёма каждый месяц, % (0 — без наращивания) */
  monthlyVolumeIncreasePercent?: number;
  /** Мартингейл: объём по уровням шага (×1, ×2, ×4, ×8, …) */
  martingale?: boolean;
  /**
   * Реверс сторон ног: buy↔sell на каждой ноге
   * (покупка спреда = продажа первой ноги и наоборот).
   */
  reverse?: boolean;
  /** Разрешённые направления входа: оба, только лонг или только шорт */
  tradeDirection?: BacktestTradeDirectionMode;
  /** Начало периода для наращивания (unix sec); по умолчанию — первая свеча */
  periodStartUnixSec?: number;
  /** Принудительно закрывать позиции с 18:30 МСК и не открывать новые до следующего дня */
  closeBefore18Msk?: boolean;
  /** Не открывать новые входы / усреднения до 10:00 МСК (выходы разрешены) */
  startTradeAt10Msk?: boolean;
  /**
   * Наклонные уровни вместо горизонтальной цели.
   * Основная: startDisplay → endDisplay; шорт — над (+step), лонг — под (−step).
   */
  slopeLevels?: BacktestSlopeLevelsParams;
  /**
   * Якоря времени наклонки (начало/конец торгов контракта).
   * Если не заданы — первая и последняя свеча данных.
   */
  slopePeriodUnixSec?: { start: number; end: number };
  /**
   * Полосы Боллинджера вместо сетки/наклонки.
   * Close выше upper → шорт, ниже lower → лонг; выход при пересечении middle.
   */
  bollinger?: BacktestBollingerParams;
  /** Плечо пропа — для MTM-депозита в Worker */
  propLeverage?: number;
  /** Payout MOEX, % — для MTM-эквити в Worker */
  payoutPercent?: number;
}

/** Базис ноги открытой позиции (цена + объём входа для carry) */
interface OpenLegCostBasis {
  /** Количество (движок) */
  quantity: number;
  /** Сумма price × quantity */
  cost: number;
  /** Сторона позиции */
  side: 'long' | 'short';
  /** Сумма amount входных/усредняющих заявок (РЕПО/фандинг) */
  entryAmount: number;
  /** Сумма contracts входных/усредняющих заявок */
  entryContracts: number;
}

interface OpenPositionState {
  /** Id позиции */
  id: string;
  /** Направление */
  direction: BacktestSpreadDirection;
  /** Время входа */
  entryTime: number;
  /** Индекс уровня сетки (0 — первый вход, 1 — второй и т.д.) */
  entryLayerIndex: number;
  /** Сколько слоёв входа уже набрано (1 = только первый вход) */
  filledLayers: number;
  /** Количество усреднений */
  averageCount: number;
  /** Суммарный PnL по ногам (нереализованный) */
  legCostBasis: Record<string, OpenLegCostBasis>;
  /** Сумма ratio × notional для среднего ratio входа */
  weightedEntryRatio: number;
  /** Суммарный notional для среднего ratio */
  entryNotional: number;
  /** Накопленная комиссия MOEX по entry/average (exit добавляется при закрытии) */
  moexCommissionRub: number;
}

let orderSeq = 0;
let positionSeq = 0;

function nextOrderId(): string {
  orderSeq += 1;
  return `order-${orderSeq}`;
}

function nextPositionId(): string {
  positionSeq += 1;
  return `pos-${positionSeq}`;
}

/** Сброс счётчиков (для тестов) */
export function resetBacktestEngineSeq(): void {
  orderSeq = 0;
  positionSeq = 0;
}

/** Уровень покупки спреда в ratio */
export function getLongEntryLevel(layerIndex: number, priceStep: number, spreadTarget: number, ratioBaseline: number): number {
  return getLongEntryRatioLevel(layerIndex, priceStep, spreadTarget, ratioBaseline);
}

/** Уровень продажи спреда в ratio */
export function getShortEntryLevel(layerIndex: number, priceStep: number, spreadTarget: number, ratioBaseline: number): number {
  return getShortEntryRatioLevel(layerIndex, priceStep, spreadTarget, ratioBaseline);
}

/** Пересечение уровня сверху вниз */
export function crossedDown(prevRatio: number, ratio: number, level: number): boolean {
  return prevRatio > level && ratio <= level;
}

/** Пересечение уровня снизу вверх */
export function crossedUp(prevRatio: number, ratio: number, level: number): boolean {
  return prevRatio < level && ratio >= level;
}

function legSideForSpread(direction: BacktestSpreadDirection, legIndex: number, reverse = false): BacktestOrderSide {
  const isFirstLeg = legIndex === 0;
  let side: BacktestOrderSide;
  if (direction === 'long') {
    side = isFirstLeg ? 'buy' : 'sell';
  } else {
    side = isFirstLeg ? 'sell' : 'buy';
  }
  if (!reverse) {
    return side;
  }
  return side === 'buy' ? 'sell' : 'buy';
}

function createLegOrders(
  positionId: string,
  direction: BacktestSpreadDirection,
  legs: BacktestingLeg[],
  legAmounts: Record<string, number>,
  bar: BacktestAlignedBar,
  reason: BacktestOrderReason,
  reverse = false,
  legContracts?: Record<string, number>,
): BacktestOrder[] {
  const orders: BacktestOrder[] = [];

  for (let index = 0; index < legs.length; index++) {
    const leg = legs[index]!;
    const price = bar.legCloses[leg.symbol];
    if (price == null || price <= 0) {
      continue;
    }
    const amount = legAmounts[leg.symbol] ?? 0;
    const quantity = calcBacktestingLegQuantityFromVolume(leg.symbol, amount, price);
    if (quantity == null || quantity <= 0) {
      continue;
    }
    const side = legSideForSpread(direction, index, reverse);
    const executionPrice = getBacktestingLegExecutionPrice(leg.symbol, price, side);
    const contractsRaw = legContracts?.[leg.symbol];
    const contracts =
      contractsRaw != null && Number.isFinite(contractsRaw) && contractsRaw > 0 ? contractsRaw : undefined;

    orders.push({
      id: nextOrderId(),
      positionId,
      symbol: leg.symbol,
      side,
      price: executionPrice,
      quantity,
      ...(contracts != null ? { contracts } : {}),
      amount,
      time: bar.time,
      reason,
      spreadRatio: bar.ratio,
    });
  }

  return orders;
}

function applyOrdersToLegBasis(basis: OpenPositionState['legCostBasis'], orders: BacktestOrder[]): void {
  for (const order of orders) {
    const side: 'long' | 'short' = order.side === 'buy' ? 'long' : 'short';
    const orderContracts = order.contracts != null && order.contracts > 0 ? order.contracts : 0;
    const prev = basis[order.symbol];
    if (!prev) {
      basis[order.symbol] = {
        quantity: order.quantity,
        cost: order.price * order.quantity,
        side,
        entryAmount: order.amount,
        entryContracts: orderContracts,
      };
      continue;
    }

    if (prev.side === side) {
      prev.quantity += order.quantity;
      prev.cost += order.price * order.quantity;
      prev.entryAmount += order.amount;
      prev.entryContracts += orderContracts;
      continue;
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
}

function calcLegPnlBySymbol(
  basis: OpenPositionState['legCostBasis'],
  exitMids: Record<string, number>,
  resolveExitPrice: (symbol: string, midPrice: number, side: BacktestOrderSide) => number,
): Record<string, number> {
  const result: Record<string, number> = {};

  for (const [symbol, leg] of Object.entries(basis)) {
    const midPrice = exitMids[symbol];
    if (midPrice == null) {
      continue;
    }
    const exitSide: BacktestOrderSide = leg.side === 'long' ? 'sell' : 'buy';
    const exitPrice = resolveExitPrice(symbol, midPrice, exitSide);
    const avgPrice = leg.quantity > 0 ? leg.cost / leg.quantity : 0;
    let pnl = 0;

    if (isBacktestingForexLeg(symbol)) {
      const lotVolumeUsd = getBacktestingLegForexVolumeUsdPerLot(symbol);
      if (lotVolumeUsd != null && avgPrice > 0) {
        const notionalUsd = leg.quantity * lotVolumeUsd;
        if (isBacktestingRubQuotedForexLeg(symbol)) {
          /** USDRUB/EURRUB: цена уже в ₽/USD → PnL = ΔP × нотионал USD */
          pnl = leg.side === 'long' ? (exitPrice - avgPrice) * notionalUsd : (avgPrice - exitPrice) * notionalUsd;
        } else {
          const priceReturn = leg.side === 'long' ? (exitPrice - avgPrice) / avgPrice : (avgPrice - exitPrice) / avgPrice;
          pnl = priceReturn * notionalUsd;
        }
      }
    } else if (leg.side === 'long') {
      pnl = (exitPrice - avgPrice) * leg.quantity;
    } else {
      pnl = (avgPrice - exitPrice) * leg.quantity;
    }

    result[symbol] = pnl * getBacktestingLegPnlMultiplier(symbol);
  }

  return result;
}

/** Причина принудительного / целевого выхода */
type BacktestCloseKind = Extract<BacktestOrderReason, 'exit' | 'period_end' | 'day_end'>;

function closePosition(
  open: OpenPositionState,
  bar: BacktestAlignedBar,
  orders: BacktestOrder[],
  positions: BacktestPosition[],
  legFundingHistories: Record<string, FundingHistoryItem[]>,
  exitKind: BacktestCloseKind,
  legInitialMargins: Record<string, number> = {},
): void {
  const exitOrders: BacktestOrder[] = [];
  for (const [symbol, leg] of Object.entries(open.legCostBasis)) {
    const midPrice = bar.legCloses[symbol];
    if (midPrice == null) {
      continue;
    }
    const side: BacktestOrderSide = leg.side === 'long' ? 'sell' : 'buy';
    const executionPrice = getBacktestingLegExecutionPrice(symbol, midPrice, side);
    const amount = calcBacktestingLegOrderNotional(symbol, leg.quantity, executionPrice);
    const entryContracts = leg.entryContracts;
    exitOrders.push({
      id: nextOrderId(),
      positionId: open.id,
      symbol,
      side,
      price: executionPrice,
      quantity: leg.quantity,
      ...(entryContracts > 0 ? { contracts: entryContracts } : {}),
      amount: amount ?? executionPrice * leg.quantity,
      time: bar.time,
      reason: exitKind,
      spreadRatio: bar.ratio,
    });
  }

  orders.push(...exitOrders);

  let moexCommission = open.moexCommissionRub;
  for (const exitOrder of exitOrders) {
    moexCommission += calcBacktestOrderMoexCommissionRub(exitOrder, legInitialMargins);
  }

  const legPnl = calcLegPnlBySymbol(open.legCostBasis, bar.legCloses, (symbol, midPrice, side) =>
    getBacktestingLegExecutionPrice(symbol, midPrice, side),
  );

  for (const [symbol, leg] of Object.entries(open.legCostBasis)) {
    const exitPrice = bar.legCloses[symbol];
    const entryVolume = leg.entryAmount;
    const entryContracts = leg.entryContracts;
    const go =
      legInitialMargins[symbol] ??
      legInitialMargins[symbol.replace(/^MOEX:/i, '').trim()] ??
      null;
    /**
     * РЕПО: фьючи — по контрактам × ГО; акции TQBR — по акциям × цена (КЛ×КА×СА), без депозита.
     * Нельзя всегда брать quantity: у *RUBF это объём/цена.
     */
    const repoContracts =
      resolveBacktestingMoexMarginContracts({
        symbol,
        quantity: leg.quantity,
        amount: entryVolume,
        ...(entryContracts > 0 ? { contracts: entryContracts } : {}),
      }) ?? 0;
    const repoQuantity = isBacktestingMoexEquityShareLeg(symbol) ? leg.quantity : repoContracts;
    legPnl[symbol] =
      (legPnl[symbol] ?? 0) +
      calcForexLegCarryPnl(symbol, leg.side, leg.quantity, open.entryTime, bar.time) +
      calcMoexLegRepoPnl(symbol, repoQuantity, exitPrice ?? 0, open.entryTime, bar.time, {
        initialMarginPerContract:
          isBacktestingMoexEquityShareLeg(symbol) || go == null || !(go > 0) ? null : go,
      }) +
      calcMoexLegFundingPnl(
        symbol,
        leg.side,
        resolveBacktestingMoexRubfFundingQuantity(symbol, {
          quantity: leg.quantity,
          amount: entryVolume,
          ...(entryContracts > 0 ? { contracts: entryContracts } : {}),
        }),
        open.entryTime,
        bar.time,
        legFundingHistories[symbol] ?? [],
      ) +
      calcCexLegFundingPnl(
        symbol,
        leg.side,
        resolveBacktestingCexFundingLots({
          quantity: leg.quantity,
          ...(entryContracts > 0 ? { contracts: entryContracts } : {}),
        }),
        open.entryTime,
        bar.time,
        legFundingHistories[symbol] ?? [],
      );
  }

  const pnl = Object.values(legPnl).reduce((sum, value) => sum + value, 0) - moexCommission;
  positions.push({
    id: open.id,
    direction: open.direction,
    entryTime: open.entryTime,
    exitTime: bar.time,
    entryRatio: open.entryNotional > 0 ? open.weightedEntryRatio / open.entryNotional : 1,
    exitRatio: bar.ratio,
    averageCount: open.averageCount,
    pnl,
    legPnl,
    moexCommission,
    closedAtPeriodEnd: exitKind === 'period_end',
    closedAtDayEnd: exitKind === 'day_end',
    isOpen: false,
  });
}

/** Ratio цели выхода в сеточном режиме для текущего числа слоёв */
export function getStepwiseExitRatio(
  direction: BacktestSpreadDirection,
  filledLayers: number,
  priceStep: number,
  spreadTarget: number,
  ratioBaseline: number,
): number {
  const layerIndex = Math.max(0, filledLayers - 1);
  const displayLevel =
    direction === 'long'
      ? getLongEntryDisplayLevel(layerIndex, priceStep, spreadTarget) + priceStep
      : getShortEntryDisplayLevel(layerIndex, priceStep, spreadTarget) - priceStep;

  return getBacktestingSpreadTargetRatio(displayLevel, ratioBaseline);
}

function resolveSlopeConfig(params: BacktestRunParams, bars: BacktestAlignedBar[]): BacktestSlopeLevelsConfig | null {
  if (params.slopeLevels == null) {
    return null;
  }
  const startUnixSec = params.slopePeriodUnixSec?.start ?? bars[0]?.time ?? 0;
  const endUnixSec = params.slopePeriodUnixSec?.end ?? bars[bars.length - 1]?.time ?? startUnixSec;
  return buildBacktestSlopeLevelsConfig(params.slopeLevels, startUnixSec, endUnixSec);
}

function resolveEntryRatioLevel(
  direction: BacktestSpreadDirection,
  layerIndex: number,
  timeUnixSec: number,
  params: BacktestRunParams,
  maxLayers: number,
  slope: BacktestSlopeLevelsConfig | null,
): number {
  if (slope != null) {
    return direction === 'long'
      ? getSlopeLongEntryRatio(slope, timeUnixSec, layerIndex, params.priceStep, maxLayers, params.ratioBaseline)
      : getSlopeShortEntryRatio(slope, timeUnixSec, layerIndex, params.priceStep, maxLayers, params.ratioBaseline);
  }
  return direction === 'long'
    ? getLongEntryLevel(layerIndex, params.priceStep, params.spreadTarget, params.ratioBaseline)
    : getShortEntryLevel(layerIndex, params.priceStep, params.spreadTarget, params.ratioBaseline);
}

function resolveExitTargetRatio(
  open: OpenPositionState,
  params: BacktestRunParams,
  fairTargetRatio: number,
  timeUnixSec: number,
  maxLayers: number,
  slope: BacktestSlopeLevelsConfig | null,
): number {
  if (slope != null) {
    if (params.stepwiseExit) {
      return open.direction === 'long'
        ? getSlopeLongStepwiseExitRatio(slope, timeUnixSec, open.entryLayerIndex, params.priceStep, maxLayers, params.ratioBaseline)
        : getSlopeShortStepwiseExitRatio(slope, timeUnixSec, open.entryLayerIndex, params.priceStep, maxLayers, params.ratioBaseline);
    }
    /** И лонг, и шорт сходятся к основной наклонке */
    return getSlopeShortFairExitRatio(slope, timeUnixSec, params.priceStep, maxLayers, params.ratioBaseline);
  }

  if (!params.stepwiseExit) {
    return fairTargetRatio;
  }

  const filledLayersForExit = open.entryLayerIndex + 1;

  return getStepwiseExitRatio(open.direction, filledLayersForExit, params.priceStep, params.spreadTarget, params.ratioBaseline);
}

function createOpenPosition(direction: BacktestSpreadDirection, bar: BacktestAlignedBar, entryLayerIndex = 0): OpenPositionState {
  return {
    id: nextPositionId(),
    direction,
    entryTime: bar.time,
    entryLayerIndex,
    filledLayers: 0,
    averageCount: 0,
    legCostBasis: {},
    weightedEntryRatio: 0,
    entryNotional: 0,
    moexCommissionRub: 0,
  };
}

function applyEntryLayer(
  position: OpenPositionState,
  layer: number,
  ratio: number,
  bar: BacktestAlignedBar,
  direction: BacktestSpreadDirection,
  params: BacktestRunParams,
  orders: BacktestOrder[],
  legInitialMargins: Record<string, number> = {},
): OpenPositionState | null {
  const reason: BacktestOrderReason = layer === 0 ? 'entry' : 'average';
  const periodStartUnixSec = params.periodStartUnixSec ?? bar.time;
  let legAmounts = scaleBacktestingLegAmountsForBar(
    params.legAmounts,
    periodStartUnixSec,
    bar.time,
    params.monthlyVolumeIncreasePercent ?? 0,
  );
  let legContracts =
    params.legContracts != null
      ? scaleBacktestingLegAmountsForBar(
          params.legContracts,
          periodStartUnixSec,
          bar.time,
          params.monthlyVolumeIncreasePercent ?? 0,
        )
      : undefined;
  if (params.martingale) {
    const martingaleLayer = params.stepwiseExit ? position.entryLayerIndex : layer;
    legAmounts = scaleBacktestingLegAmountsForMartingale(legAmounts, martingaleLayer);
    if (legContracts != null) {
      legContracts = scaleBacktestingLegAmountsForMartingale(legContracts, martingaleLayer);
    }
  }
  const layerOrders = createLegOrders(
    position.id,
    direction,
    params.legs,
    legAmounts,
    bar,
    reason,
    params.reverse === true,
    legContracts,
  );

  if (layerOrders.length === 0) {
    if (position.filledLayers === 0 && Object.keys(position.legCostBasis).length === 0) {
      return null;
    }
    return position;
  }

  orders.push(...layerOrders);
  applyOrdersToLegBasis(position.legCostBasis, layerOrders);
  for (const order of layerOrders) {
    position.moexCommissionRub += calcBacktestOrderMoexCommissionRub(order, legInitialMargins);
  }
  position.filledLayers = layer + 1;
  if (layer > 0) {
    position.averageCount += 1;
  }
  position.weightedEntryRatio += ratio;
  position.entryNotional += 1;
  return position;
}

function hasOpenPositionAtLayer(openPositions: OpenPositionState[], direction: BacktestSpreadDirection, layer: number): boolean {
  return openPositions.some((position) => position.direction === direction && position.entryLayerIndex === layer);
}

/** Разрешён ли вход в указанном направлении спреда */
export function isBacktestTradeDirectionAllowed(
  tradeDirection: BacktestTradeDirectionMode | undefined,
  direction: BacktestSpreadDirection,
): boolean {
  const mode = tradeDirection ?? 'both';
  if (mode === 'both') {
    return true;
  }
  return mode === direction;
}

function openGridLongEntries(
  openPositions: OpenPositionState[],
  prevRatio: number,
  ratio: number,
  bar: BacktestAlignedBar,
  params: BacktestRunParams,
  maxLayers: number,
  orders: BacktestOrder[],
  slope: BacktestSlopeLevelsConfig | null,
  legInitialMargins: Record<string, number> = {},
): OpenPositionState[] {
  const newPositions: OpenPositionState[] = [];

  for (let layer = 0; layer < maxLayers; layer++) {
    if (hasOpenPositionAtLayer(openPositions, 'long', layer)) {
      continue;
    }

    const level = resolveEntryRatioLevel('long', layer, bar.time, params, maxLayers, slope);
    if (!crossedDown(prevRatio, ratio, level)) {
      continue;
    }

    const position = createOpenPosition('long', bar, layer);
    const opened = applyEntryLayer(position, 0, ratio, bar, 'long', params, orders, legInitialMargins);
    if (opened) {
      newPositions.push(opened);
    }
  }

  return newPositions;
}

function openGridShortEntries(
  openPositions: OpenPositionState[],
  prevRatio: number,
  ratio: number,
  bar: BacktestAlignedBar,
  params: BacktestRunParams,
  maxLayers: number,
  orders: BacktestOrder[],
  slope: BacktestSlopeLevelsConfig | null,
  legInitialMargins: Record<string, number> = {},
): OpenPositionState[] {
  const newPositions: OpenPositionState[] = [];

  for (let layer = 0; layer < maxLayers; layer++) {
    if (hasOpenPositionAtLayer(openPositions, 'short', layer)) {
      continue;
    }

    const level = resolveEntryRatioLevel('short', layer, bar.time, params, maxLayers, slope);
    if (!crossedUp(prevRatio, ratio, level)) {
      continue;
    }

    const position = createOpenPosition('short', bar, layer);
    const opened = applyEntryLayer(position, 0, ratio, bar, 'short', params, orders, legInitialMargins);
    if (opened) {
      newPositions.push(opened);
    }
  }

  return newPositions;
}

function closePositionsAtExitLevels(
  openPositions: OpenPositionState[],
  prevRatio: number,
  ratio: number,
  bar: BacktestAlignedBar,
  params: BacktestRunParams,
  targetRatio: number,
  orders: BacktestOrder[],
  positions: BacktestPosition[],
  legFundingHistories: Record<string, FundingHistoryItem[]>,
  maxLayers: number,
  slope: BacktestSlopeLevelsConfig | null,
  legInitialMargins: Record<string, number> = {},
): OpenPositionState[] {
  const stillOpen: OpenPositionState[] = [];

  for (const open of openPositions) {
    const exitTargetRatio = resolveExitTargetRatio(open, params, targetRatio, bar.time, maxLayers, slope);
    const shouldClose =
      (open.direction === 'long' && crossedUp(prevRatio, ratio, exitTargetRatio)) ||
      (open.direction === 'short' && crossedDown(prevRatio, ratio, exitTargetRatio));

    if (shouldClose) {
      closePosition(open, bar, orders, positions, legFundingHistories, 'exit', legInitialMargins);
      continue;
    }

    stillOpen.push(open);
  }

  return stillOpen;
}

function openGridEntriesForBar(
  openPositions: OpenPositionState[],
  prevRatio: number,
  ratio: number,
  bar: BacktestAlignedBar,
  params: BacktestRunParams,
  maxLayers: number,
  orders: BacktestOrder[],
  slope: BacktestSlopeLevelsConfig | null,
  legInitialMargins: Record<string, number> = {},
): OpenPositionState[] {
  const allowLong = isBacktestTradeDirectionAllowed(params.tradeDirection, 'long');
  const allowShort = isBacktestTradeDirectionAllowed(params.tradeDirection, 'short');
  const hasLong = openPositions.some((position) => position.direction === 'long');
  const hasShort = openPositions.some((position) => position.direction === 'short');

  if (hasShort) {
    return allowShort
      ? openGridShortEntries(openPositions, prevRatio, ratio, bar, params, maxLayers, orders, slope, legInitialMargins)
      : [];
  }

  if (hasLong) {
    return allowLong
      ? openGridLongEntries(openPositions, prevRatio, ratio, bar, params, maxLayers, orders, slope, legInitialMargins)
      : [];
  }

  if (allowLong) {
    const newLongPositions = openGridLongEntries(
      openPositions,
      prevRatio,
      ratio,
      bar,
      params,
      maxLayers,
      orders,
      slope,
      legInitialMargins,
    );
    if (newLongPositions.length > 0) {
      return newLongPositions;
    }
  }

  if (allowShort) {
    return openGridShortEntries(
      openPositions,
      prevRatio,
      ratio,
      bar,
      params,
      maxLayers,
      orders,
      slope,
      legInitialMargins,
    );
  }

  return [];
}

function fillLongLayers(
  open: OpenPositionState | null,
  prevRatio: number,
  ratio: number,
  bar: BacktestAlignedBar,
  params: BacktestRunParams,
  maxLayers: number,
  orders: BacktestOrder[],
  slope: BacktestSlopeLevelsConfig | null,
  legInitialMargins: Record<string, number> = {},
): OpenPositionState | null {
  let position = open;

  for (let layer = position?.filledLayers ?? 0; layer < maxLayers; layer++) {
    const level = resolveEntryRatioLevel('long', layer, bar.time, params, maxLayers, slope);
    if (!crossedDown(prevRatio, ratio, level)) {
      continue;
    }

    if (!position) {
      position = createOpenPosition('long', bar);
    }

    position = applyEntryLayer(position, layer, ratio, bar, 'long', params, orders, legInitialMargins);
    if (!position) {
      continue;
    }
  }

  return position;
}

function fillShortLayers(
  open: OpenPositionState | null,
  prevRatio: number,
  ratio: number,
  bar: BacktestAlignedBar,
  params: BacktestRunParams,
  maxLayers: number,
  orders: BacktestOrder[],
  slope: BacktestSlopeLevelsConfig | null,
  legInitialMargins: Record<string, number> = {},
): OpenPositionState | null {
  let position = open;

  for (let layer = position?.filledLayers ?? 0; layer < maxLayers; layer++) {
    const level = resolveEntryRatioLevel('short', layer, bar.time, params, maxLayers, slope);
    if (!crossedUp(prevRatio, ratio, level)) {
      continue;
    }

    if (!position) {
      position = createOpenPosition('short', bar);
    }

    position = applyEntryLayer(position, layer, ratio, bar, 'short', params, orders, legInitialMargins);
    if (!position) {
      continue;
    }
  }

  return position;
}

/** Колбэк прогресса движка (по свечам) */
export type BacktestEngineProgressCallback = (progress: {
  /** Обработано баров (0…total) */
  current: number;
  /** Всего баров */
  total: number;
}) => void;

/**
 * Бектест по полосам Боллинджера: close > upper → short, close < lower → long,
 * выход при пересечении middle.
 */
function runBollingerBacktest(
  data: BacktestLoadedData,
  params: BacktestRunParams,
  bollinger: BacktestBollingerParams,
  onProgress?: BacktestEngineProgressCallback,
): BacktestResult {
  const bars = data.alignedBars;
  const engineParams: BacktestRunParams = {
    ...params,
    periodStartUnixSec: params.periodStartUnixSec ?? bars[0]?.time,
    stepwiseExit: false,
    maxAveragingCount: 0,
  };
  const orders: BacktestOrder[] = [];
  const positions: BacktestPosition[] = [];
  let open: OpenPositionState | null = null;

  if (bars.length === 0) {
    onProgress?.({ current: 0, total: 0 });
    return { orders, positions, totalPnl: 0, data };
  }

  const bands = computeBacktestBollingerBands(
    bars.map((bar) => bar.ratio),
    bars.map((bar) => bar.time),
    bollinger,
  );

  const progressTotal = bars.length;
  const reportEvery = Math.max(1, Math.floor(progressTotal / 100));
  onProgress?.({ current: 0, total: progressTotal });

  let prevRatio = bars[0]!.ratio;
  let prevBand: BacktestBollingerBandPoint | null = bands[0] ?? null;

  for (let index = 1; index < bars.length; index++) {
    const bar = bars[index]!;
    const ratio = bar.ratio;
    const band = bands[index] ?? null;
    const forceFlatForDay =
      engineParams.closeBefore18Msk === true && isBacktestingAtOrAfterCloseBeforeCutoffMsk(bar.time);
    const blockNewEntries =
      engineParams.startTradeAt10Msk === true && !isBacktestingAtOrAfterTradeStartCutoffMsk(bar.time);

    if (forceFlatForDay) {
      if (open && Object.keys(open.legCostBasis).length > 0) {
        closePosition(open, bar, orders, positions, data.legFundingHistories, 'day_end', data.legInitialMargins);
        open = null;
      }
      prevRatio = ratio;
      prevBand = band;
      if (onProgress != null && (index % reportEvery === 0 || index === bars.length - 1)) {
        onProgress({ current: index + 1, total: progressTotal });
      }
      continue;
    }

    if (open && band != null && prevBand != null) {
      const middle = band.middle;
      const shouldClose =
        (open.direction === 'long' && crossedUp(prevRatio, ratio, middle)) ||
        (open.direction === 'short' && crossedDown(prevRatio, ratio, middle));
      if (shouldClose) {
        closePosition(open, bar, orders, positions, data.legFundingHistories, 'exit', data.legInitialMargins);
        open = null;
      }
    }

    if (!open && !blockNewEntries && band != null) {
      const bandWideEnough = isBacktestBollingerWideEnough(
        band,
        bollinger.minMiddleDistance,
        engineParams.ratioBaseline,
      );
      if (bandWideEnough) {
        const allowLong = isBacktestTradeDirectionAllowed(engineParams.tradeDirection, 'long');
        const allowShort = isBacktestTradeDirectionAllowed(engineParams.tradeDirection, 'short');
        if (allowShort && ratio > band.upper) {
          const position = createOpenPosition('short', bar, 0);
          open = applyEntryLayer(position, 0, ratio, bar, 'short', engineParams, orders, data.legInitialMargins);
        } else if (allowLong && ratio < band.lower) {
          const position = createOpenPosition('long', bar, 0);
          open = applyEntryLayer(position, 0, ratio, bar, 'long', engineParams, orders, data.legInitialMargins);
        }
      }
    }

    prevRatio = ratio;
    prevBand = band;
    if (onProgress != null && (index % reportEvery === 0 || index === bars.length - 1)) {
      onProgress({ current: index + 1, total: progressTotal });
    }
  }

  onProgress?.({ current: progressTotal, total: progressTotal });

  if (open && Object.keys(open.legCostBasis).length > 0) {
    closePosition(
      open,
      bars[bars.length - 1]!,
      orders,
      positions,
      data.legFundingHistories,
      'period_end',
      data.legInitialMargins,
    );
  }

  const totalPnl = positions.reduce((sum, pos) => sum + (pos.pnl ?? 0), 0);
  return { orders, positions, totalPnl, data };
}

/**
 * Запускает бектест mean-reversion к цели.
 * Вход: цель ± step, …; выход при пересечении цели.
 * Режим Bollinger — отдельная ветка (close вне полос → вход, пересечение middle → выход).
 */
export function runBacktest(
  data: BacktestLoadedData,
  params: BacktestRunParams,
  onProgress?: BacktestEngineProgressCallback,
): BacktestResult {
  resetBacktestEngineSeq();

  if (params.bollinger != null) {
    return runBollingerBacktest(data, params, params.bollinger, onProgress);
  }

  const bars = data.alignedBars;
  const maxLayers = 1 + params.maxAveragingCount;
  const targetRatio = getBacktestingSpreadTargetRatio(params.spreadTarget, params.ratioBaseline);
  const engineParams: BacktestRunParams = {
    ...params,
    periodStartUnixSec: params.periodStartUnixSec ?? bars[0]?.time,
  };
  const slope = resolveSlopeConfig(engineParams, bars);
  const orders: BacktestOrder[] = [];
  const positions: BacktestPosition[] = [];
  let open: OpenPositionState | null = null;
  let openGridPositions: OpenPositionState[] = [];

  if (bars.length === 0) {
    onProgress?.({ current: 0, total: 0 });
    return { orders, positions, totalPnl: 0, data };
  }

  const progressTotal = bars.length;
  const reportEvery = Math.max(1, Math.floor(progressTotal / 100));
  onProgress?.({ current: 0, total: progressTotal });

  let prevRatio = bars[0]!.ratio;

  for (let index = 1; index < bars.length; index++) {
    const bar = bars[index]!;
    const ratio = bar.ratio;
    const forceFlatForDay =
      engineParams.closeBefore18Msk === true && isBacktestingAtOrAfterCloseBeforeCutoffMsk(bar.time);
    const blockNewEntries =
      engineParams.startTradeAt10Msk === true && !isBacktestingAtOrAfterTradeStartCutoffMsk(bar.time);

    if (forceFlatForDay) {
      if (engineParams.stepwiseExit) {
        for (const openPosition of openGridPositions) {
          if (Object.keys(openPosition.legCostBasis).length > 0) {
            closePosition(
              openPosition,
              bar,
              orders,
              positions,
              data.legFundingHistories,
              'day_end',
              data.legInitialMargins,
            );
          }
        }
        openGridPositions = [];
      } else if (open && Object.keys(open.legCostBasis).length > 0) {
        closePosition(open, bar, orders, positions, data.legFundingHistories, 'day_end', data.legInitialMargins);
        open = null;
      }
      prevRatio = ratio;
      if (onProgress != null && (index % reportEvery === 0 || index === bars.length - 1)) {
        onProgress({ current: index + 1, total: progressTotal });
      }
      continue;
    }

    if (engineParams.stepwiseExit) {
      openGridPositions = closePositionsAtExitLevels(
        openGridPositions,
        prevRatio,
        ratio,
        bar,
        engineParams,
        targetRatio,
        orders,
        positions,
        data.legFundingHistories,
        maxLayers,
        slope,
        data.legInitialMargins,
      );

      if (!blockNewEntries) {
        openGridPositions.push(
          ...openGridEntriesForBar(
            openGridPositions,
            prevRatio,
            ratio,
            bar,
            engineParams,
            maxLayers,
            orders,
            slope,
            data.legInitialMargins,
          ),
        );
      }
    } else {
      if (open) {
        const exitTargetRatio = resolveExitTargetRatio(open, engineParams, targetRatio, bar.time, maxLayers, slope);
        if (open.direction === 'long' && crossedUp(prevRatio, ratio, exitTargetRatio)) {
          closePosition(open, bar, orders, positions, data.legFundingHistories, 'exit', data.legInitialMargins);
          open = null;
        } else if (open.direction === 'short' && crossedDown(prevRatio, ratio, exitTargetRatio)) {
          closePosition(open, bar, orders, positions, data.legFundingHistories, 'exit', data.legInitialMargins);
          open = null;
        }
      }

      if (!blockNewEntries) {
        if (!open) {
          if (isBacktestTradeDirectionAllowed(engineParams.tradeDirection, 'long')) {
            open = fillLongLayers(
              null,
              prevRatio,
              ratio,
              bar,
              engineParams,
              maxLayers,
              orders,
              slope,
              data.legInitialMargins,
            );
          }
          if (!open && isBacktestTradeDirectionAllowed(engineParams.tradeDirection, 'short')) {
            open = fillShortLayers(
              null,
              prevRatio,
              ratio,
              bar,
              engineParams,
              maxLayers,
              orders,
              slope,
              data.legInitialMargins,
            );
          }
        } else if (open.direction === 'long') {
          open = fillLongLayers(
            open,
            prevRatio,
            ratio,
            bar,
            engineParams,
            maxLayers,
            orders,
            slope,
            data.legInitialMargins,
          );
        } else {
          open = fillShortLayers(
            open,
            prevRatio,
            ratio,
            bar,
            engineParams,
            maxLayers,
            orders,
            slope,
            data.legInitialMargins,
          );
        }
      }
    }

    prevRatio = ratio;
    if (onProgress != null && (index % reportEvery === 0 || index === bars.length - 1)) {
      onProgress({ current: index + 1, total: progressTotal });
    }
  }

  onProgress?.({ current: progressTotal, total: progressTotal });

  if (engineParams.stepwiseExit) {
    for (const openPosition of openGridPositions) {
      if (Object.keys(openPosition.legCostBasis).length > 0) {
        closePosition(
          openPosition,
          bars[bars.length - 1]!,
          orders,
          positions,
          data.legFundingHistories,
          'period_end',
          data.legInitialMargins,
        );
      }
    }
  } else if (open && Object.keys(open.legCostBasis).length > 0) {
    closePosition(
      open,
      bars[bars.length - 1]!,
      orders,
      positions,
      data.legFundingHistories,
      'period_end',
      data.legInitialMargins,
    );
  }

  const totalPnl = positions.reduce((sum, pos) => sum + (pos.pnl ?? 0), 0);

  return {
    orders,
    positions,
    totalPnl,
    data,
  };
}
