// @ts-nocheck
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import {
  dedupeMoexRubfFundingBySettlementDay,
  resolveMoexRubfFundingRatePerContract,
  resolveMoexRubfFundingSettlementTimeMs,
} from '@/api/common/moex/moex-rubf-funding.service';
import { isMoexNamedPerpetualTicker, isMoexSwaprateFundingTicker } from '@/api/utils/tickers';
import type { FundingHistoryItem } from '@/api/pump-api';

import {
  calcBacktestingMoexRubfContractsFromVolume,
  isBacktestingForexLeg,
} from './backtesting-leg-buying-power';
import { isBacktestingWeekendMsk } from './backtesting-session';

dayjs.extend(utc);
dayjs.extend(timezone);

const BACKTESTING_FUNDING_MSK = 'Europe/Moscow';

/**
 * MOEX-нога с ISS swaprates: *RUBF (USDRUBF/…) и именованные вечные (GAZPF/SBERF/…).
 */
export function isBacktestingMoexRubfLeg(symbol: string): boolean {
  const trimmed = symbol.trim();
  if (isMoexSwaprateFundingTicker(trimmed)) {
    return true;
  }

  const base = trimmed.split('-')[0];
  return base != null && isMoexSwaprateFundingTicker(base);
}

/** Тикер для ISS swaprates (*RUBF или именованный вечный) */
export function getBacktestingMoexRubfFundingSymbol(symbol: string): string | null {
  const trimmed = symbol.trim().toUpperCase();
  if (isMoexSwaprateFundingTicker(trimmed)) {
    return trimmed;
  }

  const base = trimmed.split('-')[0];
  if (base != null && isMoexSwaprateFundingTicker(base)) {
    return base;
  }

  return null;
}

/** Именованный вечный MOEX (GAZPF/SBERF) — фандинг как у *RUBF, без выходных-правил валютных */
export function isBacktestingMoexNamedPerpetualFundingLeg(symbol: string): boolean {
  const fundingSymbol = getBacktestingMoexRubfFundingSymbol(symbol);
  return fundingSymbol != null && isMoexNamedPerpetualTicker(fundingSymbol);
}

/**
 * Валютные *RUBF (USDRUBF/EURRUBF/CNYRUBF): особые правила фандинга
 * (пропуск выходных при входе). РЕПО по ПС считается отдельно, как у остальных MOEX.
 */
export function isBacktestingMoexCurrencyRubfLeg(symbol: string): boolean {
  const fundingSymbol = getBacktestingMoexRubfFundingSymbol(symbol);
  return fundingSymbol === 'USDRUBF' || fundingSymbol === 'EURRUBF' || fundingSymbol === 'CNYRUBF';
}

/**
 * Вторник 00:00 МСК после выходных входа (если вход в сб/вс).
 * ISS daily swaprate за выходные приходит меткой пн 00:00 — его тоже пропускаем.
 */
export function getBacktestingCurrencyRubfEntryWeekendEndExclusiveSec(entryTimeSec: number): number | null {
  if (!isBacktestingWeekendMsk(entryTimeSec)) {
    return null;
  }

  const entryDay = dayjs.unix(entryTimeSec).tz(BACKTESTING_FUNDING_MSK).startOf('day');
  const weekDay = entryDay.day();
  if (weekDay === 6) {
    /** сб → вт 00:00 (пропуск сб/вс и пн 00:00 ISS) */
    return entryDay.add(3, 'day').unix();
  }
  if (weekDay === 0) {
    /** вс → вт 00:00 */
    return entryDay.add(2, 'day').unix();
  }
  return null;
}

/**
 * Валютный *RUBF: вход в выходные → фандинг за эти выходные не платится и не начисляется
 * (включая дневную метку пн 00:00 с ISS, т.к. сб/вс свечей нет).
 */
export function shouldSkipCurrencyRubfWeekendFunding(
  symbol: string,
  entryTimeSec: number,
  fundingTimeMs: number,
): boolean {
  if (!isBacktestingMoexCurrencyRubfLeg(symbol)) {
    return false;
  }

  const weekendEndSec = getBacktestingCurrencyRubfEntryWeekendEndExclusiveSec(entryTimeSec);
  if (weekendEndSec == null) {
    return false;
  }

  const fundingSec = fundingTimeMs / 1000;
  if (!Number.isFinite(fundingSec)) {
    return false;
  }

  return fundingSec < weekendEndSec;
}

/**
 * PnL одного начисления фандинга, ₽.
 * Положительный фандинг: лонг платит, шорт получает; отрицательный — наоборот.
 */
export function calcMoexRubfFundingPaymentRub(
  fundingRatePerContract: number,
  legSide: 'long' | 'short',
  quantity: number,
): number {
  if (!Number.isFinite(fundingRatePerContract) || !Number.isFinite(quantity) || quantity <= 0) {
    return 0;
  }

  const sideSign = legSide === 'long' ? 1 : -1;
  return -sideSign * fundingRatePerContract * quantity;
}

/** Превью фандинга за одно начисление на лонг / шорт */
export function calcMoexRubfFundingPreviewPerEvent(
  fundingRatePerContract: number,
  contracts: number,
): {
  /** Лонг по ноге */
  long: number | null;
  /** Шорт по ноге */
  short: number | null;
} {
  if (!Number.isFinite(fundingRatePerContract) || !Number.isFinite(contracts) || contracts <= 0) {
    return { long: null, short: null };
  }

  return {
    long: calcMoexRubfFundingPaymentRub(fundingRatePerContract, 'long', contracts),
    short: calcMoexRubfFundingPaymentRub(fundingRatePerContract, 'short', contracts),
  };
}

/**
 * Количество контрактов *RUBF для фандинга.
 * Приоритет: явные `contracts` с ввода → оценка из объёма → quantity заявки.
 */
export function resolveBacktestingMoexRubfFundingQuantity(
  symbol: string,
  order: { quantity: number; amount: number; contracts?: number },
): number {
  if (order.contracts != null && Number.isFinite(order.contracts) && order.contracts > 0) {
    return order.contracts;
  }

  const fromVolume = calcBacktestingMoexRubfContractsFromVolume(symbol, order.amount);
  if (fromVolume != null && fromVolume > 0) {
    return fromVolume;
  }

  return order.quantity;
}

/** Одно дневное начисление фандинга *RUBF по ноге за период удержания */
export interface BacktestingMoexFundingDayEvent {
  /** Время клиринга (settlement), ms */
  settlementMs: number;
  /** Сырой курс из ISS */
  rawRate: number;
  /** Курс ₽ за 1 контракт после множителя */
  ratePerContract: number;
  /** Количество контрактов позиции */
  quantity: number;
  /** PnL начисления, ₽ (с учётом стороны и объёма) */
  paymentRub: number;
}

/**
 * Дневные начисления фандинга MOEX *RUBF за период удержания
 * (то же окно/фильтры, что у calcMoexLegFundingPnl).
 */
export function listMoexLegFundingEvents(
  symbol: string,
  legSide: 'long' | 'short',
  quantity: number,
  entryTimeSec: number,
  exitTimeSec: number,
  fundingHistory: FundingHistoryItem[],
): BacktestingMoexFundingDayEvent[] {
  if (
    isBacktestingForexLeg(symbol) ||
    !isBacktestingMoexRubfLeg(symbol) ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    fundingHistory.length === 0
  ) {
    return [];
  }

  const fundingSymbol = getBacktestingMoexRubfFundingSymbol(symbol);
  if (fundingSymbol == null) {
    return [];
  }

  const entryMs = entryTimeSec * 1000;
  const exitMs = exitTimeSec * 1000;
  const events: BacktestingMoexFundingDayEvent[] = [];

  for (const item of dedupeMoexRubfFundingBySettlementDay(fundingHistory)) {
    const settlementMs = resolveMoexRubfFundingSettlementTimeMs(item.fundingTime);
    if (settlementMs <= entryMs || settlementMs > exitMs) {
      continue;
    }

    if (shouldSkipCurrencyRubfWeekendFunding(symbol, entryTimeSec, settlementMs)) {
      continue;
    }

    const rawRate = Number(item.fundingRate);
    if (!Number.isFinite(rawRate)) {
      continue;
    }

    const ratePerContract = resolveMoexRubfFundingRatePerContract(fundingSymbol, rawRate);
    events.push({
      settlementMs,
      rawRate,
      ratePerContract,
      quantity,
      paymentRub: calcMoexRubfFundingPaymentRub(ratePerContract, legSide, quantity),
    });
  }

  return events;
}

/** PnL фандинга MOEX *RUBF за период удержания */
export function calcMoexLegFundingPnl(
  symbol: string,
  legSide: 'long' | 'short',
  quantity: number,
  entryTimeSec: number,
  exitTimeSec: number,
  fundingHistory: FundingHistoryItem[],
): number {
  return listMoexLegFundingEvents(
    symbol,
    legSide,
    quantity,
    entryTimeSec,
    exitTimeSec,
    fundingHistory,
  ).reduce((sum, event) => sum + event.paymentRub, 0);
}
