// @ts-nocheck
/** Комиссия MOEX фьючи, % от ПС (контракты × ГО) */
export const BACKTESTING_MOEX_COMMISSION_PERCENT = 0.01;

/**
 * Акции TQBR: 0,03% от нотионала (КЛ×КА×СА) на каждую ногу.
 * Как тейкер на Мосбирже (https://www.moex.com/s1197); в пропе «Акции» берётся с обеих ног.
 */
export const BACKTESTING_MOEX_EQUITY_COMMISSION_PERCENT = 0.03;

/** @deprecated алиас {@link BACKTESTING_MOEX_EQUITY_COMMISSION_PERCENT} */
export const BACKTESTING_MOEX_EQUITY_TAKER_COMMISSION_PERCENT = BACKTESTING_MOEX_EQUITY_COMMISSION_PERCENT;

/** Комиссия MOEX фьючи на одну сделку: 0,01% × ПС */
export function calcMoexCommissionRub(buyingPowerRub: number): number {
  if (!Number.isFinite(buyingPowerRub) || buyingPowerRub <= 0) {
    return 0;
  }

  return buyingPowerRub * (BACKTESTING_MOEX_COMMISSION_PERCENT / 100);
}

/**
 * Комиссия MOEX/пропа акции TQBR: 0,03% от нотионала (на обычку и преф).
 */
export function calcMoexEquityShareCommissionRub(notionalRub: number): number {
  if (!Number.isFinite(notionalRub) || notionalRub <= 0) {
    return 0;
  }

  return notionalRub * (BACKTESTING_MOEX_EQUITY_COMMISSION_PERCENT / 100);
}

/** @deprecated Используйте {@link calcMoexCommissionRub} */
export const calcMoexPropMakerCommissionRub = calcMoexCommissionRub;
