// @ts-nocheck
import type { FundingExchange } from '@/api/pump-api';
import type { FundingHistoryItem } from '@/api/pump-api';

import { BACKTESTING_XP_PNL_USD_RUB_RATE } from './backtesting-config';
import {
  getBacktestingCexUsdtLotNotionalUsd,
  isBacktestingAsterLeg,
  isBacktestingBinanceLeg,
  isBacktestingBybitLeg,
  isBacktestingGateLeg,
  isBacktestingHotcoinLeg,
  isBacktestingOkxLeg,
} from './backtesting-leg-buying-power';
import type { BacktestingMoexFundingDayEvent } from './backtesting-moex-funding';

/** Биржа CEX-фандинга в бэктесте */
export type BacktestingCexFundingExchange = Extract<
  FundingExchange,
  'binance' | 'bybit' | 'aster' | 'hotcoin' | 'gate' | 'okx'
>;

/** Ссылка на API фандинга CEX-ноги */
export interface BacktestingCexFundingRef {
  /** Биржа для getFundingHistory */
  exchange: BacktestingCexFundingExchange;
  /** Символ без префикса (`BZUSDT`) */
  apiSymbol: string;
}

/**
 * API-символ / биржа CEX из тикера бэктеста
 * (`BINANCE:CLUSDT` → binance/CLUSDT, `GATEIO:BZ_USDT` → gate/BZ_USDT,
 * `OKX:BZ-USDT-SWAP` → okx/BZ-USDT-SWAP, …).
 */
export function getBacktestingCexFundingRef(symbol: string): BacktestingCexFundingRef | null {
  const trimmed = symbol.trim();
  const upper = trimmed.toUpperCase();
  if (isBacktestingBinanceLeg(trimmed)) {
    const apiSymbol = upper.slice('BINANCE:'.length).trim();
    return apiSymbol.length > 0 ? { exchange: 'binance', apiSymbol } : null;
  }
  if (isBacktestingBybitLeg(trimmed)) {
    const apiSymbol = upper.slice('BYBIT:'.length).trim();
    return apiSymbol.length > 0 ? { exchange: 'bybit', apiSymbol } : null;
  }
  if (isBacktestingAsterLeg(trimmed)) {
    const apiSymbol = upper.slice('ASTER:'.length).trim();
    return apiSymbol.length > 0 ? { exchange: 'aster', apiSymbol } : null;
  }
  if (isBacktestingHotcoinLeg(trimmed)) {
    const apiSymbol = upper.slice('HOTCOIN:'.length).trim();
    return apiSymbol.length > 0 ? { exchange: 'hotcoin', apiSymbol } : null;
  }
  if (isBacktestingGateLeg(trimmed)) {
    const apiSymbol = upper.includes(':') ? upper.slice(upper.indexOf(':') + 1).trim() : '';
    return apiSymbol.length > 0 ? { exchange: 'gate', apiSymbol } : null;
  }
  if (isBacktestingOkxLeg(trimmed)) {
    const apiSymbol = upper.slice('OKX:'.length).trim();
    return apiSymbol.length > 0 ? { exchange: 'okx', apiSymbol } : null;
  }
  return null;
}

/** @deprecated используйте {@link getBacktestingCexFundingRef} */
export function getBacktestingBinanceFundingSymbol(symbol: string): string | null {
  const ref = getBacktestingCexFundingRef(symbol);
  return ref?.exchange === 'binance' ? ref.apiSymbol : null;
}

/** true, если по ноге грузим/считаем CEX-фандинг (Binance / Bybit / Aster / Hotcoin / Gate / OKX) */
export function isBacktestingCexFundingLeg(symbol: string): boolean {
  return getBacktestingCexFundingRef(symbol) != null;
}

/** @deprecated используйте {@link isBacktestingCexFundingLeg} */
export function isBacktestingBinanceFundingLeg(symbol: string): boolean {
  return getBacktestingCexFundingRef(symbol)?.exchange === 'binance';
}

/**
 * Лоты CEX для фандинга.
 * Приоритет: явные `contracts` → `quantity` (уже в лотах для CEX-ног).
 */
export function resolveBacktestingCexFundingLots(order: {
  quantity: number;
  contracts?: number;
}): number {
  if (order.contracts != null && Number.isFinite(order.contracts) && order.contracts > 0) {
    return order.contracts;
  }
  return order.quantity;
}

/** @deprecated используйте {@link resolveBacktestingCexFundingLots} */
export const resolveBacktestingBinanceFundingLots = resolveBacktestingCexFundingLots;

/**
 * PnL одного начисления CEX-фандинга, ₽.
 * Положительный rate: лонг платит, шорт получает.
 */
export function calcCexFundingPaymentRub(
  fundingRate: number,
  notionalUsd: number,
  legSide: 'long' | 'short',
): number {
  if (!Number.isFinite(fundingRate) || !Number.isFinite(notionalUsd) || notionalUsd <= 0) {
    return 0;
  }
  const sideSign = legSide === 'long' ? 1 : -1;
  return -sideSign * fundingRate * notionalUsd * BACKTESTING_XP_PNL_USD_RUB_RATE;
}

/** @deprecated используйте {@link calcCexFundingPaymentRub} */
export const calcBinanceFundingPaymentRub = calcCexFundingPaymentRub;

/**
 * Начисления CEX-фандинга за период удержания
 * (окно как у MOEX: settlement ∈ (entry, exit]).
 */
export function listCexLegFundingEvents(
  symbol: string,
  legSide: 'long' | 'short',
  lots: number,
  entryTimeSec: number,
  exitTimeSec: number,
  fundingHistory: FundingHistoryItem[],
): BacktestingMoexFundingDayEvent[] {
  if (
    !isBacktestingCexFundingLeg(symbol) ||
    !Number.isFinite(lots) ||
    lots <= 0 ||
    fundingHistory.length === 0
  ) {
    return [];
  }

  const lotNotionalUsd = getBacktestingCexUsdtLotNotionalUsd(symbol);
  if (!Number.isFinite(lotNotionalUsd) || lotNotionalUsd <= 0) {
    return [];
  }

  const entryMs = entryTimeSec * 1000;
  const exitMs = exitTimeSec * 1000;
  const notionalUsd = lots * lotNotionalUsd;
  const events: BacktestingMoexFundingDayEvent[] = [];

  for (const item of fundingHistory) {
    const settlementMs = Number(item.fundingTime);
    if (!Number.isFinite(settlementMs) || settlementMs <= entryMs || settlementMs > exitMs) {
      continue;
    }

    const rawRate = Number(item.fundingRate);
    if (!Number.isFinite(rawRate)) {
      continue;
    }

    /** ₽ за 1 лот на этом начислении */
    const ratePerContract = rawRate * lotNotionalUsd * BACKTESTING_XP_PNL_USD_RUB_RATE;
    events.push({
      settlementMs,
      rawRate,
      ratePerContract,
      quantity: lots,
      paymentRub: calcCexFundingPaymentRub(rawRate, notionalUsd, legSide),
    });
  }

  return events;
}

/** @deprecated используйте {@link listCexLegFundingEvents} */
export const listBinanceLegFundingEvents = listCexLegFundingEvents;

/** PnL CEX-фандинга за период удержания, ₽ */
export function calcCexLegFundingPnl(
  symbol: string,
  legSide: 'long' | 'short',
  lots: number,
  entryTimeSec: number,
  exitTimeSec: number,
  fundingHistory: FundingHistoryItem[],
): number {
  return listCexLegFundingEvents(
    symbol,
    legSide,
    lots,
    entryTimeSec,
    exitTimeSec,
    fundingHistory,
  ).reduce((sum, day) => sum + day.paymentRub, 0);
}

/** @deprecated используйте {@link calcCexLegFundingPnl} */
export const calcBinanceLegFundingPnl = calcCexLegFundingPnl;
