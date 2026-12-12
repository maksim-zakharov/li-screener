// @ts-nocheck
import { calcBacktestingLegLotsFromOrder, formatBacktestingLegLots } from './backtesting-leg-buying-power';
import type { BacktestOrder, BacktestOrderReason } from './backtesting-types';

/** Лоты/контракты по символу ноги */
export interface BacktestPositionLotsBySymbol {
  /** Символ инструмента */
  [symbol: string]: number;
}

/** Объём (нотионал заявки `amount`) по символу ноги */
export interface BacktestPositionVolumeBySymbol {
  /** Символ инструмента */
  [symbol: string]: number;
}

const BACKTESTING_POSITION_ENTRY_LOT_REASONS: BacktestOrderReason[] = ['entry', 'average'];
const BACKTESTING_POSITION_EXIT_LOT_REASONS: BacktestOrderReason[] = ['exit', 'period_end', 'day_end'];

/**
 * Суммирует лоты по символам для заявок позиции с указанными причинами.
 */
export function calcBacktestPositionLotsBySymbol(
  orders: BacktestOrder[],
  positionId: string,
  reasons: BacktestOrderReason[],
): BacktestPositionLotsBySymbol {
  const lotsBySymbol: BacktestPositionLotsBySymbol = {};

  for (const order of orders) {
    if (order.positionId !== positionId || !reasons.includes(order.reason)) {
      continue;
    }

    const lots = calcBacktestingLegLotsFromOrder(order);
    if (lots == null || !Number.isFinite(lots)) {
      continue;
    }

    lotsBySymbol[order.symbol] = (lotsBySymbol[order.symbol] ?? 0) + lots;
  }

  return lotsBySymbol;
}

/**
 * Суммирует объём (`amount`) по символам для заявок позиции с указанными причинами.
 */
export function calcBacktestPositionVolumeBySymbol(
  orders: BacktestOrder[],
  positionId: string,
  reasons: BacktestOrderReason[],
): BacktestPositionVolumeBySymbol {
  const volumeBySymbol: BacktestPositionVolumeBySymbol = {};

  for (const order of orders) {
    if (order.positionId !== positionId || !reasons.includes(order.reason)) {
      continue;
    }

    if (!Number.isFinite(order.amount) || !(order.amount > 0)) {
      continue;
    }

    volumeBySymbol[order.symbol] = (volumeBySymbol[order.symbol] ?? 0) + order.amount;
  }

  return volumeBySymbol;
}

/** Лоты входа (вход + усреднения) по каждой ноге */
export function calcBacktestPositionEntryLotsBySymbol(
  orders: BacktestOrder[],
  positionId: string,
): BacktestPositionLotsBySymbol {
  return calcBacktestPositionLotsBySymbol(orders, positionId, BACKTESTING_POSITION_ENTRY_LOT_REASONS);
}

/** Лоты выхода по каждой ноге */
export function calcBacktestPositionExitLotsBySymbol(
  orders: BacktestOrder[],
  positionId: string,
): BacktestPositionLotsBySymbol {
  return calcBacktestPositionLotsBySymbol(orders, positionId, BACKTESTING_POSITION_EXIT_LOT_REASONS);
}

/** Объём входа (вход + усреднения) по каждой ноге */
export function calcBacktestPositionEntryVolumeBySymbol(
  orders: BacktestOrder[],
  positionId: string,
): BacktestPositionVolumeBySymbol {
  return calcBacktestPositionVolumeBySymbol(orders, positionId, BACKTESTING_POSITION_ENTRY_LOT_REASONS);
}

/** Объём выхода по каждой ноге */
export function calcBacktestPositionExitVolumeBySymbol(
  orders: BacktestOrder[],
  positionId: string,
): BacktestPositionVolumeBySymbol {
  return calcBacktestPositionVolumeBySymbol(orders, positionId, BACKTESTING_POSITION_EXIT_LOT_REASONS);
}

/**
 * Форматирует лоты по ногам для ячейки таблицы позиций.
 * Порядок символов — как в legs; без legs — алфавитный.
 */
export function formatBacktestPositionLotsBySymbol(
  lotsBySymbol: BacktestPositionLotsBySymbol,
  legSymbols?: string[],
): string {
  const orderedFromLegs =
    legSymbols != null && legSymbols.length > 0
      ? legSymbols.filter((symbol) => lotsBySymbol[symbol] != null)
      : [];
  const symbols = orderedFromLegs.length > 0 ? orderedFromLegs : Object.keys(lotsBySymbol).sort();

  if (symbols.length === 0) {
    return '—';
  }

  return symbols
    .map((symbol) => `${symbol}: ${formatBacktestingLegLots(lotsBySymbol[symbol]!)}`)
    .join('\n');
}

/** Формат объёма для ячейки таблицы позиций */
export function formatBacktestingPositionVolume(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  return value.toLocaleString('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

/**
 * Форматирует объём по ногам для ячейки таблицы позиций.
 * Порядок символов — как в legs; без legs — алфавитный.
 */
export function formatBacktestPositionVolumeBySymbol(
  volumeBySymbol: BacktestPositionVolumeBySymbol,
  legSymbols?: string[],
): string {
  const orderedFromLegs =
    legSymbols != null && legSymbols.length > 0
      ? legSymbols.filter((symbol) => volumeBySymbol[symbol] != null)
      : [];
  const symbols = orderedFromLegs.length > 0 ? orderedFromLegs : Object.keys(volumeBySymbol).sort();

  if (symbols.length === 0) {
    return '—';
  }

  return symbols
    .map((symbol) => `${symbol}: ${formatBacktestingPositionVolume(volumeBySymbol[symbol]!)}`)
    .join('\n');
}
