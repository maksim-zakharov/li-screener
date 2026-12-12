// @ts-nocheck
import {
  isBacktestingForexLeg,
  isBacktestingMoexEquityShareLeg,
  isBacktestingMoexFuturesLeg,
} from './backtesting-leg-buying-power';
import { calcForexOvernightSwapUnits } from './backtesting-forex-carry';

/** Ставка РЕПО брокера MOEX (15 % годовых) */
export const BACKTESTING_MOEX_REPO_RATE = 0.15;

/** Дней в году для расчёта РЕПО */
export const BACKTESTING_MOEX_REPO_DAYS_PER_YEAR = 365;

/** Опции расчёта ПС/РЕПО по живому биржевому ГО ISS */
export interface BacktestingMoexRepoOptions {
  /** Биржевое ГО ISS на 1 контракт, ₽ */
  initialMarginPerContract?: number | null;
  /** Плечо биржи = объём/ГО (если ГО нет, но плечо известно) */
  exchangeLeverage?: number | null;
}

/** Суточное РЕПО в ₽ по ПС (отрицательное — мы платим) */
export function calcMoexDailyRepoRub(buyingPowerRub: number): number {
  if (!Number.isFinite(buyingPowerRub) || buyingPowerRub <= 0) {
    return 0;
  }

  return -(buyingPowerRub * BACKTESTING_MOEX_REPO_RATE) / BACKTESTING_MOEX_REPO_DAYS_PER_YEAR;
}

/**
 * ПС в ₽ по объёму позиции MOEX при известном плече биржи.
 * Без плеча — 0.
 */
export function calcMoexBuyingPowerRubFromVolume(
  volumeRub: number,
  exchangeLeverage?: number | null,
): number {
  if (!Number.isFinite(volumeRub) || volumeRub <= 0) {
    return 0;
  }
  if (exchangeLeverage != null && Number.isFinite(exchangeLeverage) && exchangeLeverage > 0) {
    return volumeRub / exchangeLeverage;
  }
  return 0;
}

/** РЕПО за 1 ночь на покупку и продажу (одинаково — всегда платим) */
export function calcMoexDailyRepoCosts(buyingPowerRub: number): {
  /** РЕПО при лонге по ноге */
  long: number;
  /** РЕПО при шорте по ноге */
  short: number;
} {
  const repo = calcMoexDailyRepoRub(buyingPowerRub);
  return { long: repo, short: repo };
}

/**
 * База РЕПО ноги:
 * - фьючи: ГО × qty (контракты);
 * - акции TQBR: КЛ × КА × СА = qty(акции) × цена — без вычета депозита D;
 * - иначе объём ÷ плечо. Без данных — 0.
 */
export function resolveMoexLegRepoBuyingPowerRub(
  symbol: string,
  quantity: number,
  exitPrice: number,
  options?: BacktestingMoexRepoOptions | null,
): number {
  if (isBacktestingForexLeg(symbol)) {
    return 0;
  }
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return 0;
  }

  const go = options?.initialMarginPerContract;
  if (isBacktestingMoexFuturesLeg(symbol) && go != null && Number.isFinite(go) && go > 0) {
    return quantity * go;
  }

  if (!Number.isFinite(exitPrice) || exitPrice <= 0) {
    return 0;
  }

  /**
   * Площадка «Акции»: (КЛ × КА × СА) × 0.15 / 365, без депозита трейдера.
   * `quantity` — число акций (КЛ × КА), `exitPrice` — СА.
   */
  if (isBacktestingMoexEquityShareLeg(symbol)) {
    return exitPrice * quantity;
  }

  return calcMoexBuyingPowerRubFromVolume(exitPrice * quantity, options?.exchangeLeverage);
}

/** PnL РЕПО MOEX-ноги за период удержания (в т.ч. валютные *RUBF; Forex — только свопы) */
export function calcMoexLegRepoPnl(
  symbol: string,
  quantity: number,
  exitPrice: number,
  entryTimeSec: number,
  exitTimeSec: number,
  options?: BacktestingMoexRepoOptions | null,
): number {
  if (isBacktestingForexLeg(symbol)) {
    return 0;
  }

  const buyingPower = resolveMoexLegRepoBuyingPowerRub(symbol, quantity, exitPrice, options);
  if (!(buyingPower > 0)) {
    return 0;
  }

  const dailyRepo = calcMoexDailyRepoRub(buyingPower);
  const repoUnits = calcForexOvernightSwapUnits(entryTimeSec, exitTimeSec);

  return dailyRepo * repoUnits;
}
