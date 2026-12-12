// @ts-nocheck
import { BACKTESTING_XP_PNL_USD_RUB_RATE } from './backtesting-config';
import { isBacktestingUsdHedgeLeg } from './backtesting-config';
import {
  BACKTESTING_PROP_LEVERAGE_DEFAULT,
  calcBacktestingLegPositionMetrics,
  calcBacktestingMoexMarginRub,
  hasBacktestingLiveLegNotional,
  isBacktestingHyperliquidLeg,
  isBacktestingMoexEquityShareLeg,
  isBacktestingMoexFuturesLeg,
  lookupBacktestingMoexInitialMarginRub,
  type BacktestingLiveLegNotionals,
} from './backtesting-leg-buying-power';
import type { BacktestAlignedBar } from './backtesting-types';

/** Стартовый депозит по площадкам (сумма марж), ₽ */
export interface BacktestingVenueDepositsRub {
  /** Маржа MOEX-ног */
  moexRub: number;
  /** Маржа Forex / HL-ног */
  forexRub: number;
  /** Сумма площадок */
  totalRub: number;
}

/** Дней в неделе для экстраполяции доходности */
export const BACKTESTING_DEPOSIT_DAYS_PER_WEEK = 7;

/** Дней в месяце для экстраполяции доходности */
export const BACKTESTING_DEPOSIT_DAYS_PER_MONTH = 30;

/** Доходность PnL относительно депозита (сумма марж по ногам) */
export interface BacktestDepositReturnMetrics {
  /** Депозит в ₽ (= сумма марж) */
  depositRub: number;
  /** Доля PnL от депозита за весь период, % */
  totalPercent: number;
  /** Средняя доля в день, % */
  dailyPercent: number;
  /** Экстраполяция на 7 дней, % */
  weeklyPercent: number;
  /** Экстраполяция на 30 дней, % */
  monthlyPercent: number;
  /** Длина периода бэктеста, дней */
  periodDays: number;
}

/** Число дней периода по первой и последней свече */
export function calcBacktestPeriodDays(alignedBars: BacktestAlignedBar[]): number {
  if (alignedBars.length === 0) {
    return 1;
  }

  const startSec = alignedBars[0]!.time;
  const endSec = alignedBars[alignedBars.length - 1]!.time;
  const spanSec = Math.max(0, endSec - startSec);

  return Math.max(1, spanSec / 86_400);
}

/**
 * Live для метрик не-MOEX ног: если HL без цены — null (хардкод),
 * иначе передаём live как есть.
 */
function resolveLiveForDepositLegMetrics(
  symbol: string,
  live?: BacktestingLiveLegNotionals | null,
): BacktestingLiveLegNotionals | null | undefined {
  if (live == null) {
    return live;
  }
  if (isBacktestingHyperliquidLeg(symbol) && !hasBacktestingLiveLegNotional(symbol, live)) {
    return null;
  }
  /**
   * Акции TQBR: если в live только ГО (без объёма) — хардкод нотионала,
   * иначе метрики null и депозит equity = 0 / ПС.
   */
  if (isBacktestingMoexEquityShareLeg(symbol) && !hasBacktestingLiveLegNotional(symbol, live)) {
    return null;
  }
  return live;
}

/** Маржа акции в ₽ для депозита equity (= объём ÷ плечо), не ПС и не сырой объём. */
function calcEquityShareDepositMarginRub(
  symbol: string,
  contracts: number,
  live: BacktestingLiveLegNotionals | null | undefined,
  propLeverage: number,
): number | null {
  const metrics = calcBacktestingLegPositionMetrics(
    symbol,
    contracts,
    resolveLiveForDepositLegMetrics(symbol, live),
    propLeverage,
  );
  if (metrics == null || !(metrics.margin > 0)) {
    return null;
  }
  /** volume/currency уже в ₽ для MOEX; маржа = volume ÷ leverage */
  return metrics.margin;
}

/**
 * Суммарная маржа (начальный баланс / депозит) по ногам в ₽.
 * MOEX-фьючи: контракты × ГО ISS ÷ плечо пропа (объём не нужен).
 * Акции TQBR: через метрики — объём = ПС = маржа × плечо (маржа = объём ÷ плечо).
 * Forex: маржа в $ × курс PnL.
 */
export function calcBacktestingTotalMarginRub(
  legs: { symbol: string }[],
  contractsBySymbol: Record<string, number>,
  live?: BacktestingLiveLegNotionals | null,
  propLeverage: number = BACKTESTING_PROP_LEVERAGE_DEFAULT,
): number | null {
  let totalRub = 0;

  for (const leg of legs) {
    const contracts = contractsBySymbol[leg.symbol];
    if (contracts == null || !Number.isFinite(contracts) || contracts <= 0) {
      continue;
    }

    if (isBacktestingMoexFuturesLeg(leg.symbol)) {
      const go = lookupBacktestingMoexInitialMarginRub(leg.symbol, live);
      if (go == null || !(go > 0)) {
        continue;
      }
      totalRub += calcBacktestingMoexMarginRub(contracts * go, propLeverage);
      continue;
    }

    if (isBacktestingMoexEquityShareLeg(leg.symbol)) {
      const equityMargin = calcEquityShareDepositMarginRub(leg.symbol, contracts, live, propLeverage);
      if (equityMargin == null) {
        return null;
      }
      totalRub += equityMargin;
      continue;
    }

    const metrics = calcBacktestingLegPositionMetrics(
      leg.symbol,
      contracts,
      resolveLiveForDepositLegMetrics(leg.symbol, live),
      propLeverage,
    );
    if (metrics == null) {
      return null;
    }

    if (metrics.currency === 'USD') {
      totalRub += metrics.margin * BACKTESTING_XP_PNL_USD_RUB_RATE;
    } else {
      totalRub += metrics.margin;
    }
  }

  return totalRub > 0 ? totalRub : null;
}

/**
 * Маржа по площадкам (начальный депозит MOEX / Forex).
 * Ноги с контрактами ≤ 0 пропускаются; Forex без объёма даёт forexRub = 0.
 */
export function calcBacktestingVenueDepositsRub(
  legs: { symbol: string }[],
  contractsBySymbol: Record<string, number>,
  live?: BacktestingLiveLegNotionals | null,
  propLeverage: number = BACKTESTING_PROP_LEVERAGE_DEFAULT,
): BacktestingVenueDepositsRub {
  let moexRub = 0;
  let forexRub = 0;

  for (const leg of legs) {
    const contracts = contractsBySymbol[leg.symbol];
    if (contracts == null || !Number.isFinite(contracts) || contracts <= 0) {
      continue;
    }

    const isForex = isBacktestingUsdHedgeLeg(leg.symbol);
    let marginRub = 0;

    if (isBacktestingMoexFuturesLeg(leg.symbol)) {
      const go = lookupBacktestingMoexInitialMarginRub(leg.symbol, live);
      if (go == null || !(go > 0)) {
        continue;
      }
      marginRub = calcBacktestingMoexMarginRub(contracts * go, propLeverage);
    } else if (isBacktestingMoexEquityShareLeg(leg.symbol)) {
      const equityMargin = calcEquityShareDepositMarginRub(leg.symbol, contracts, live, propLeverage);
      if (equityMargin == null) {
        continue;
      }
      marginRub = equityMargin;
    } else {
      const metrics = calcBacktestingLegPositionMetrics(
        leg.symbol,
        contracts,
        resolveLiveForDepositLegMetrics(leg.symbol, live),
        propLeverage,
      );
      if (metrics == null) {
        continue;
      }
      marginRub =
        metrics.currency === 'USD' ? metrics.margin * BACKTESTING_XP_PNL_USD_RUB_RATE : metrics.margin;
    }

    if (isForex) {
      forexRub += marginRub;
    } else {
      moexRub += marginRub;
    }
  }

  return {
    moexRub,
    forexRub,
    totalRub: moexRub + forexRub,
  };
}

/**
 * PnL в % к депозиту (сумма марж): за период, в день / неделю / месяц.
 */
export function calcBacktestDepositReturnMetrics(
  totalPnlRub: number,
  depositRub: number,
  periodDays: number,
): BacktestDepositReturnMetrics | null {
  if (!Number.isFinite(totalPnlRub) || !Number.isFinite(depositRub) || depositRub <= 0) {
    return null;
  }

  if (!Number.isFinite(periodDays) || periodDays <= 0) {
    return null;
  }

  const totalPercent = (totalPnlRub / depositRub) * 100;
  const dailyPercent = totalPercent / periodDays;
  const weeklyPercent = dailyPercent * BACKTESTING_DEPOSIT_DAYS_PER_WEEK;
  const monthlyPercent = dailyPercent * BACKTESTING_DEPOSIT_DAYS_PER_MONTH;

  return {
    depositRub,
    totalPercent,
    dailyPercent,
    weeklyPercent,
    monthlyPercent,
    periodDays,
  };
}

/** Формат доли доходности, % */
export function formatBacktestingDepositPercent(value: number): string {
  const formatted = value.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (value > 0) {
    return `+${formatted}%`;
  }
  return `${formatted}%`;
}
