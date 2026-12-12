// @ts-nocheck
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { TickMarkType, type Time } from 'lightweight-charts';

import type { FundingHistoryItem } from '@/api/pump-api';

import i18n from '../../i18n/i18n';
import type { ChartInstrumentTrade } from '../../components/TWChart/modules/chart-instrument-trades/chart-instrument-trades';
import { resolveTwChartThemeColors } from '../../components/tw-chart-theme';
import { formatSpreadChartValue, spreadToChartAxisValue } from './backtesting-chart-levels';
import { getBacktestingLegAmountKey } from './backtesting-config';
import { calcBacktestingLegLotsFromOrder, formatBacktestingLegLots } from './backtesting-leg-buying-power';
import {
  BACKTESTING_MOEX_PAYOUT_DEFAULT_PERCENT,
  calcBacktestPositionGrossNetPnl,
  calcBacktestPositionPnlBreakdown,
} from './backtesting-payout';
import { calcBacktestPositionCarryPnl } from './backtesting-position-carry';
import type { BacktestAlignedBar, BacktestOrder, BacktestPosition } from './backtesting-types';

dayjs.extend(utc);
dayjs.extend(timezone);

/** Точка кривой / свечи спреда на графике */
export interface BacktestingSpreadChartPoint {
  /** Время свечи (unix sec) — ось X */
  time: number;
  /** Подпись оси X */
  label: string;
  /** Close на оси Y (кривая и свеча) */
  value: number;
  /** Open на оси Y (свечи); если нет — = value */
  open?: number;
  /** High на оси Y (свечи); если нет — = value */
  high?: number;
  /** Low на оси Y (свечи); если нет — = value */
  low?: number;
}

/** Строит точку графика спреда из aligned-бара (close + OHLC) */
export function toBacktestingSpreadChartPoint(
  bar: BacktestAlignedBar,
  ratioBaseline: number,
  chartDisplayDivisor: number,
  label: string,
): BacktestingSpreadChartPoint {
  const close = spreadToChartAxisValue(bar.ratio, ratioBaseline, chartDisplayDivisor);
  const open = spreadToChartAxisValue(bar.openRatio ?? bar.ratio, ratioBaseline, chartDisplayDivisor);
  const highRaw = spreadToChartAxisValue(bar.highRatio ?? bar.ratio, ratioBaseline, chartDisplayDivisor);
  const lowRaw = spreadToChartAxisValue(bar.lowRatio ?? bar.ratio, ratioBaseline, chartDisplayDivisor);
  return {
    time: bar.time,
    label,
    value: close,
    open,
    high: Math.max(open, close, highRaw),
    low: Math.min(open, close, lowRaw),
  };
}

/** Точка входа или усреднения на графике */
export interface BacktestingChartEntryPoint {
  /** Время свечи (unix sec) */
  time: number;
  /** Y на графике */
  y: number;
  /** Строки тултипа */
  tooltipLines: string[];
}

/** Маркер позиции на графике спреда */
export interface BacktestingChartPositionMarker {
  /** Id позиции */
  id: string;
  /** Направление спред-позиции */
  direction: BacktestPosition['direction'];
  /** Точки входа и усреднения */
  entries: BacktestingChartEntryPoint[];
  /** Время выхода (unix sec) */
  exitTime: number;
  /** Y на выходе */
  exitY: number;
  /** Строки тултипа точки выхода */
  exitTooltipLines: string[];
}

function getNumberLocale(): string {
  return i18n.language.startsWith('en') ? 'en-US' : 'ru-RU';
}

function spreadDirectionLabel(direction: BacktestPosition['direction']): string {
  return i18n.t(`backtesting.chart.spreadDirection.${direction}`);
}

function orderReasonLabel(reason: BacktestOrder['reason']): string {
  return i18n.t(`backtesting.orderReason.${reason}`);
}

function orderSideLabel(side: BacktestOrder['side']): string {
  return i18n.t(`backtesting.orderSide.${side}`);
}

function formatBacktestingChartPnl(value: number): string {
  const formatted = value.toLocaleString(getNumberLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value > 0 ? `+${formatted}` : formatted;
}

function formatBacktestingChartNumber(value: number, digits = 4): string {
  return value.toLocaleString(getNumberLocale(), {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

function formatBacktestingChartOrderLine(order: BacktestOrder): string {
  const lots = formatBacktestingLegLots(calcBacktestingLegLotsFromOrder(order));
  return i18n.t('backtesting.chart.tooltip.orderLine', {
    symbol: order.symbol,
    side: orderSideLabel(order.side),
    reason: orderReasonLabel(order.reason),
    price: formatBacktestingChartNumber(order.price, 6),
    lots,
  });
}

/**
 * Один проход по orders → entry/average по positionId.
 * Дальше маркеры не делают O(positions × orders) filter.
 */
function indexEntryOrdersByPosition(orders: BacktestOrder[]): Map<string, BacktestOrder[]> {
  const byPosition = new Map<string, BacktestOrder[]>();

  for (const order of orders) {
    if (order.reason !== 'entry' && order.reason !== 'average') {
      continue;
    }
    const list = byPosition.get(order.positionId);
    if (list != null) {
      list.push(order);
    } else {
      byPosition.set(order.positionId, [order]);
    }
  }

  for (const list of byPosition.values()) {
    list.sort((left, right) => left.time - right.time || left.symbol.localeCompare(right.symbol));
  }

  return byPosition;
}

function getPositionEntryLayers(entryOrders: BacktestOrder[]): BacktestOrder[][] {
  const layers = new Map<string, BacktestOrder[]>();

  for (const order of entryOrders) {
    const key = `${order.time}:${order.reason}`;
    const layerOrders = layers.get(key) ?? [];
    layerOrders.push(order);
    layers.set(key, layerOrders);
  }

  return [...layers.entries()]
    .sort(([leftKey], [rightKey]) => {
      const [leftTime, leftReason] = leftKey.split(':');
      const [rightTime, rightReason] = rightKey.split(':');
      const timeDiff = Number(leftTime) - Number(rightTime);
      if (timeDiff !== 0) {
        return timeDiff;
      }
      if (leftReason === 'entry' && rightReason === 'average') {
        return -1;
      }
      if (leftReason === 'average' && rightReason === 'entry') {
        return 1;
      }
      return 0;
    })
    .map(([, layerOrders]) =>
      layerOrders.sort((left, right) => left.symbol.localeCompare(right.symbol)),
    );
}

/** Строки тултипа для одного слоя входа или усреднения */
export function buildBacktestingChartEntryLayerTooltipLines(
  position: BacktestPosition,
  layerOrders: BacktestOrder[],
  chartY: number,
): string[] {
  const layerKind =
    layerOrders[0]?.reason === 'average'
      ? orderReasonLabel('average')
      : orderReasonLabel('entry');
  const layerTime = layerOrders[0]?.time ?? position.entryTime;
  const lines = [
    i18n.t('backtesting.chart.tooltip.layerTitle', {
      kind: layerKind,
      direction: spreadDirectionLabel(position.direction),
    }),
    formatBacktestingChartTimeLabel(layerTime),
    i18n.t('backtesting.chart.tooltip.spreadValue', {
      value: formatSpreadChartValue(chartY),
    }),
  ];

  if (layerOrders.length > 0) {
    lines.push(i18n.t('backtesting.chart.tooltip.orders'));
    for (const order of layerOrders) {
      lines.push(formatBacktestingChartOrderLine(order));
    }
  }

  return lines;
}

/** Строки тултипа точки выхода — сводка по закрытию позиции */
export function buildBacktestingChartExitTooltipLines(
  position: BacktestPosition,
  chartY: number,
  orders: BacktestOrder[] = [],
  legFundingHistories: Record<string, FundingHistoryItem[]> = {},
  payoutPercent: number = BACKTESTING_MOEX_PAYOUT_DEFAULT_PERCENT,
  legInitialMargins: Record<string, number> = {},
): string[] {
  const exitKind = position.closedAtPeriodEnd
    ? orderReasonLabel('period_end')
    : position.closedAtDayEnd
      ? orderReasonLabel('day_end')
      : i18n.t('backtesting.chart.tooltip.exitPosition');
  const lines = [
    i18n.t('backtesting.chart.tooltip.exitTitle', {
      kind: exitKind,
      direction: spreadDirectionLabel(position.direction),
    }),
    formatBacktestingChartTimeLabel(position.exitTime ?? position.entryTime),
    i18n.t('backtesting.chart.tooltip.spreadValue', {
      value: formatSpreadChartValue(chartY),
    }),
  ];

  /** Разбивка как в таблице: payout от MOEX Gross, Net = MOEX + Forex */
  const positionPnl = calcBacktestPositionPnlBreakdown(position, payoutPercent);
  const carryPnl = calcBacktestPositionCarryPnl(
    position,
    orders,
    legFundingHistories,
    undefined,
    legInitialMargins,
  );
  const { netPnl, grossPayoutDeduction, payoutPercent: normalizedPayoutPercent } =
    calcBacktestPositionGrossNetPnl(positionPnl, carryPnl.repoPnl, payoutPercent);

  const moexRawWithRepo = positionPnl.moexPnlGross + positionPnl.moexCommission;
  const moexGrossPnl = moexRawWithRepo - carryPnl.repoPnl;
  const moexTotal =
    moexGrossPnl - grossPayoutDeduction + carryPnl.repoPnl - positionPnl.moexCommission;
  const forexGrossPnl = positionPnl.forexPnl - carryPnl.swapPnl;
  const forexTotal = positionPnl.forexPnl;

  const hasMoex =
    Math.abs(moexGrossPnl) > 0.005 ||
    Math.abs(grossPayoutDeduction) > 0.005 ||
    positionPnl.moexCommission > 0 ||
    Math.abs(carryPnl.repoPnl) > 0.005;
  const hasForex = Math.abs(forexGrossPnl) > 0.005 || Math.abs(carryPnl.swapPnl) > 0.005;

  if (hasMoex) {
    lines.push(
      i18n.t('backtesting.chart.tooltip.moexTotal', {
        value: formatBacktestingChartPnl(moexTotal),
      }),
    );
    lines.push(
      `  ${i18n.t('backtesting.chart.tooltip.pnlGross', {
        value: formatBacktestingChartPnl(moexGrossPnl),
      })}`,
    );
    if (Math.abs(grossPayoutDeduction) > 0.005) {
      lines.push(
        `  ${i18n.t('backtesting.chart.tooltip.payout', {
          percent: normalizedPayoutPercent,
          value: formatBacktestingChartPnl(-Math.abs(grossPayoutDeduction)),
        })}`,
      );
    }
    if (positionPnl.moexCommission > 0) {
      lines.push(
        `  ${i18n.t('backtesting.chart.tooltip.moexCommission', {
          value: formatBacktestingChartPnl(-positionPnl.moexCommission),
        })}`,
      );
    }
    if (Math.abs(carryPnl.repoPnl) > 0.005) {
      lines.push(
        `  ${i18n.t('backtesting.chart.tooltip.repo', {
          value: formatBacktestingChartPnl(carryPnl.repoPnl),
        })}`,
      );
    }
  }

  if (hasForex) {
    lines.push(
      i18n.t('backtesting.chart.tooltip.forexTotal', {
        value: formatBacktestingChartPnl(forexTotal),
      }),
    );
    lines.push(
      `  ${i18n.t('backtesting.chart.tooltip.pnlGross', {
        value: formatBacktestingChartPnl(forexGrossPnl),
      })}`,
    );
    if (Math.abs(carryPnl.swapPnl) > 0.005) {
      lines.push(
        `  ${i18n.t('backtesting.chart.tooltip.swaps', {
          value: formatBacktestingChartPnl(carryPnl.swapPnl),
        })}`,
      );
    }
  }

  lines.push(
    i18n.t('backtesting.chart.tooltip.netTotal', {
      value: formatBacktestingChartPnl(netPnl),
    }),
  );

  return lines;
}

function buildPositionEntryPoints(
  position: BacktestPosition,
  entryOrders: BacktestOrder[],
  ratioByTime: Map<number, number>,
  ratioBaseline: number,
  chartDisplayDivisor: number,
): BacktestingChartEntryPoint[] {
  const layers = getPositionEntryLayers(entryOrders);

  if (layers.length > 0) {
    return layers.map((layerOrders) => {
      const time = layerOrders[0]!.time;
      const barRatio = ratioByTime.get(time) ?? layerOrders[0]!.spreadRatio;
      const y = spreadToChartAxisValue(barRatio, ratioBaseline, chartDisplayDivisor);

      return {
        time,
        y,
        tooltipLines: buildBacktestingChartEntryLayerTooltipLines(position, layerOrders, y),
      };
    });
  }

  const entryBarRatio = ratioByTime.get(position.entryTime) ?? position.entryRatio;
  const entryY = spreadToChartAxisValue(entryBarRatio, ratioBaseline, chartDisplayDivisor);

  return [
    {
      time: position.entryTime,
      y: entryY,
      tooltipLines: buildBacktestingChartEntryLayerTooltipLines(position, [], entryY),
    },
  ];
}

/** Строит маркеры закрытых позиций — координата X = timestamp сделки */
export function buildBacktestingChartPositionMarkers(
  positions: BacktestPosition[],
  orders: BacktestOrder[],
  alignedBars: BacktestAlignedBar[],
  ratioBaseline: number,
  chartDisplayDivisor: number,
  legFundingHistories: Record<string, FundingHistoryItem[]> = {},
  payoutPercent: number = BACKTESTING_MOEX_PAYOUT_DEFAULT_PERCENT,
  legInitialMargins: Record<string, number> = {},
): BacktestingChartPositionMarker[] {
  const ratioByTime = new Map(alignedBars.map((bar) => [bar.time, bar.ratio]));
  const entryOrdersByPosition = indexEntryOrdersByPosition(orders);
  const markers: BacktestingChartPositionMarker[] = [];

  for (const position of positions) {
    if (position.isOpen || position.exitTime == null || position.exitRatio == null) {
      continue;
    }

    const exitY = spreadToChartAxisValue(position.exitRatio, ratioBaseline, chartDisplayDivisor);

    markers.push({
      id: position.id,
      direction: position.direction,
      entries: buildPositionEntryPoints(
        position,
        entryOrdersByPosition.get(position.id) ?? [],
        ratioByTime,
        ratioBaseline,
        chartDisplayDivisor,
      ),
      exitTime: Math.max(position.entryTime, position.exitTime),
      exitY,
      exitTooltipLines: buildBacktestingChartExitTooltipLines(
        position,
        exitY,
        orders,
        legFundingHistories,
        payoutPercent,
        legInitialMargins,
      ),
    });
  }

  return markers;
}

/** Цвет маркера позиции по направлению (палитра TradingView-графика) */
export function getBacktestingChartPositionColor(direction: BacktestPosition['direction']): string {
  const colors = resolveTwChartThemeColors();
  return direction === 'long' ? colors.success : colors.destructive;
}

/** Форматирует unix sec для подписи оси X */
export function formatBacktestingChartTimeLabel(timeSec: number): string {
  return dayjs.unix(timeSec).format('DD.MM HH:mm');
}

function toLocalChartDayjs(time: Time): dayjs.Dayjs | null {
  if (typeof time !== 'number') {
    return null;
  }

  return dayjs.unix(time);
}

/** Подпись времени на перекрёстии графика бэктеста в локальной таймзоне */
export function formatBacktestingChartCrosshairTime(time: Time): string {
  const date = toLocalChartDayjs(time);
  if (!date) {
    return '';
  }

  return date.format('DD.MM HH:mm');
}

/** Подпись деления оси времени графика бэктеста в локальной таймзоне */
export function formatBacktestingChartTickMark(
  time: Time,
  tickMarkType: TickMarkType,
  _locale: string,
): string | null {
  const date = toLocalChartDayjs(time);
  if (!date) {
    return null;
  }

  switch (tickMarkType) {
    case TickMarkType.Year:
      return date.format('YYYY');
    case TickMarkType.Month:
      return date.format('MMM');
    case TickMarkType.DayOfMonth:
      return date.format('D');
    case TickMarkType.Time:
      return date.format('HH:mm');
    case TickMarkType.TimeWithSeconds:
      return date.format('HH:mm:ss');
    default:
      return date.format('DD.MM HH:mm');
  }
}

/**
 * PnL ноги при закрытии позиции (по символу заявки или amountKey).
 * Fallback — суммарный PnL позиции.
 */
function resolveBacktestingCloseTradePnl(
  position: BacktestPosition | undefined,
  orderSymbol: string,
  legAmountKey: string,
): number | undefined {
  if (!position) {
    return undefined;
  }
  const direct = position.legPnl[orderSymbol];
  if (direct != null && Number.isFinite(direct)) {
    return direct;
  }
  let sum = 0;
  let found = false;
  for (const [symbol, value] of Object.entries(position.legPnl)) {
    if (getBacktestingLegAmountKey(symbol) !== legAmountKey) {
      continue;
    }
    if (!Number.isFinite(value)) {
      continue;
    }
    sum += value;
    found = true;
  }
  if (found) {
    return sum;
  }
  if (position.pnl != null && Number.isFinite(position.pnl)) {
    return position.pnl;
  }
  return undefined;
}

/**
 * Заявки бэктеста одной ноги → маркеры TradingView (стрелки B/S на свечах).
 * `symbol` не задаём: TWChart рисует их на primary-тикере вкладки.
 * На exit / period_end прокидываем PnL ноги в тултип.
 */
export function toBacktestingLegInstrumentTrades(
  orders: BacktestOrder[],
  legAmountKey: string,
  positions: readonly BacktestPosition[] = [],
): ChartInstrumentTrade[] {
  const positionById = new Map(positions.map((position) => [position.id, position]));
  const trades: ChartInstrumentTrade[] = [];
  for (const order of orders) {
    if (getBacktestingLegAmountKey(order.symbol) !== legAmountKey) {
      continue;
    }
    if (!(order.time > 0) || !(order.price > 0) || !(order.quantity > 0)) {
      continue;
    }
    const isClose = order.reason === 'exit' || order.reason === 'period_end' || order.reason === 'day_end';
    const pnl = isClose
      ? resolveBacktestingCloseTradePnl(positionById.get(order.positionId), order.symbol, legAmountKey)
      : undefined;
    trades.push({
      time: order.time,
      price: order.price,
      qty: order.quantity,
      side: order.side,
      positionKey: order.positionId,
      ...(pnl != null ? { pnl } : {}),
    });
  }
  return trades.sort((left, right) => left.time - right.time || left.price - right.price);
}

