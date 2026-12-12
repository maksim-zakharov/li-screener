// @ts-nocheck
import { isBacktestingForexLeg } from './backtesting-leg-buying-power';
import type { BacktestOrderSide } from './backtesting-types';

/**
 * Относительный bid-ask спред (доля цены) по ключу ноги.
 * Пример ALFAFX USDRUB 0.17%: mid=100 → buy 100.17, sell 99.83.
 */
export const BACKTESTING_LEG_BID_ASK_SPREAD_PERCENT: Record<string, number> = {
  'ALFAFX:USDRUB': 0.0017,
};

/**
 * Фиксированное ухудшение цены за сделку (в пунктах котировки).
 * ALFAFX CNYRUB: 1.4 коп. → mid±0.014.
 */
export const BACKTESTING_LEG_BID_ASK_ADVERSE_ABS: Record<string, number> = {
  'ALFAFX:CNYRUB': 0.014,
};

/** Полный bid-ask спред в пунктах цены (ask − bid) по ключу ноги */
export const BACKTESTING_LEG_BID_ASK_SPREAD: Record<string, number> = {
  USDCNH_xp: 0.001,
  USDCNH: 0.001,
  'FXPRO:USDCNH': 0.001,
  EURCNH_xp: 0.001,
  EURCNH: 0.001,
  SI: 0,
  USDRUBF: 0,
  GLDRUBF: 0,
  GLDRUB_TOM: 0,
  SLVRUBF: 0,
  USDRUB: 0.01,
  EURRUB: 0.01,
  EU: 0,
  EURRUBF: 0,
  CNY: 0,
  UCNY: 0,
  CNYRUBF: 0,
  CNYRUB_TOM: 0,
  'TD:CNY-RUB': 0.001,
  'TD:USD-RUB': 0.01,
  'CIFRA:USDT-RUB.IMEX': 0.01,
  'BCSFX:USDRUB': 0.01,
  'BCSFX:CNYRUB': 0.001,
  GOLD: 0,
  SILV: 0,
  PLT: 0,
  PLD: 0,
  ED: 0,
  BR: 0,
  NG: 0,
  BRNUSD_xp: 0.01,
  BRENT: 0.01,
  NGCUSD_xp: 0.001,
  XAUUSD_xp: 0.01,
  XAGUSD_xp: 0.001,
  XPTUSD_xp: 0.01,
  XPDUSD_xp: 0.01,
  XAUUSD: 0.01,
  'FXPRO:XAUUSD': 0.01,
  XAGUSD: 0.001,
  'FXPRO:XAGUSD': 0.001,
  XPTUSD: 0.01,
  XPDUSD: 0.01,
  'ALFAFX:XAUUSD': 0.01,
  'ALFAFX:XAGUSD': 0.001,
  'ALFAFX:XPTUSD': 0.01,
  'ALFAFX:XPDUSD': 0.01,
  'VANTAGE:XAUUSD': 0.01,
  'VANTAGE:XAGUSD': 0.001,
  'BCSFX:XAUUSD': 0.01,
  'BCSFX:XAGUSD': 0.001,
  'BCSFX:XPTUSD': 0.01,
  'BCSFX:XPDUSD': 0.01,
  ALIBABA: 0,
  COCOA: 0,
  MIX: 0,
  IMOEXF: 0,
  RTKM: 0,
  RTKMP: 0,
  TATN: 0,
  TATNP: 0,
  MTLR: 0,
  MTLRP: 0,
  BANE: 0,
  BANEP: 0,
  'HYPERLIQUID:xyz:BABA': 0.01,
  'HYPERLIQUID:xyz:GOLD': 0.01,
  'HYPERLIQUID:xyz:SILVER': 0.001,
  'HYPERLIQUID:xyz:PLATINUM': 0.01,
  'HYPERLIQUID:xyz:PALLADIUM': 0.01,
  'HYPERLIQUID:xyz:BRENTOIL': 0.01,
  'HYPERLIQUID:xyz:NATGAS': 0.001,
  'HYPERLIQUID:xyz:EUR': 0.0001,
  'BINANCE:CLUSDT': 0.01,
  'BINANCE:BZUSDT': 0.01,
  'BYBIT:BZUSDT': 0.01,
  'BYBIT:BTCUSDT': 0.1,
  'BYBIT:ETHUSDT': 0.01,
  BTC: 0,
  BTCUSDF: 0,
  ETH: 0,
  ETHUSDF: 0,
  'ASTER:BZUSDT': 0.01,
  'HOTCOIN:BZUSDT': 0.01,
  'GATEIO:BZ_USDT': 0.01,
  'OKX:BZ-USDT-SWAP': 0.01,
  'BLOFIN:BZ-USDT': 0.01,
  '#Cocoa_U26': 1,
  '#Cocoa_N26': 1,
  '#Cocoa_Z26': 1,
};

/** Эталонный mid Forex для расчёта проскальзывания в UI */
export const BACKTESTING_FOREX_BID_ASK_REFERENCE_MID: Record<string, number> = {
  USDCNH_xp: 6.7635,
  USDCNH: 6.7635,
  'FXPRO:USDCNH': 6.7635,
  EURCNH_xp: 7.8265,
  EURCNH: 7.8265,
  XAUUSD_xp: 4_062,
  XAGUSD_xp: 30,
  XPTUSD_xp: 1_000,
  XPDUSD_xp: 1_000,
  XAUUSD: 4_062,
  'FXPRO:XAUUSD': 4_062,
  XAGUSD: 30,
  'FXPRO:XAGUSD': 30,
  XPTUSD: 1_000,
  XPDUSD: 1_000,
  'ALFAFX:XAUUSD': 4_062,
  'ALFAFX:XAGUSD': 30,
  'ALFAFX:XPTUSD': 1_000,
  'ALFAFX:XPDUSD': 1_000,
  'VANTAGE:XAUUSD': 4_062,
  'VANTAGE:XAGUSD': 30,
  'BCSFX:XAUUSD': 4_062,
  'BCSFX:XAGUSD': 30,
  'BCSFX:XPTUSD': 1_000,
  'BCSFX:XPDUSD': 1_000,
  EURUSD_xp: 1.09,
  USDRUB: 78,
  EURRUB: 90,
  'TD:CNY-RUB': 11.5,
  'TD:USD-RUB': 78,
  'CIFRA:USDT-RUB.IMEX': 78,
  'ALFAFX:USDRUB': 78,
  'ALFAFX:CNYRUB': 11.5,
  'BCSFX:USDRUB': 78,
  'BCSFX:CNYRUB': 11.5,
  'HYPERLIQUID:xyz:BABA': 100,
  'HYPERLIQUID:xyz:GOLD': 4_062,
  'HYPERLIQUID:xyz:SILVER': 30,
  'HYPERLIQUID:xyz:PLATINUM': 1_000,
  'HYPERLIQUID:xyz:PALLADIUM': 1_000,
  'HYPERLIQUID:xyz:BRENTOIL': 70,
  'HYPERLIQUID:xyz:NATGAS': 3.5,
  'HYPERLIQUID:xyz:EUR': 1.09,
  'BINANCE:CLUSDT': 70,
  'BINANCE:BZUSDT': 70,
  'BYBIT:BZUSDT': 70,
  'BYBIT:BTCUSDT': 100_000,
  'BYBIT:ETHUSDT': 3_500,
  'ASTER:BZUSDT': 70,
  'HOTCOIN:BZUSDT': 70,
  'GATEIO:BZ_USDT': 70,
  'OKX:BZ-USDT-SWAP': 70,
  'BLOFIN:BZ-USDT': 70,
  BRNUSD_xp: 70,
  BRENT: 70,
  NGCUSD_xp: 3.5,
  '#Cocoa_U26': 8_000,
  '#Cocoa_N26': 8_000,
  '#Cocoa_Z26': 8_000,
};

/** Ключ спреда по символу ноги */
export function getBacktestingLegBidAskSpreadKey(symbol: string): string | null {
  if (isBacktestingForexLeg(symbol)) {
    return symbol;
  }

  const base = symbol.split('-')[0];

  if (
    base === 'SI' ||
    base === 'EU' ||
    base === 'CNY' ||
    base === 'UCNY' ||
    base === 'GOLD' ||
    base === 'SILV' ||
    base === 'PLT' ||
    base === 'PLD' ||
    base === 'ED' ||
    base === 'ALIBABA' ||
    base === 'COCOA' ||
    base === 'BTC' ||
    base === 'ETH'
  ) {
    return base;
  }

  if (
    symbol === 'USDRUBF' ||
    symbol === 'EURRUBF' ||
    symbol === 'CNYRUBF' ||
    symbol === 'GLDRUBF' ||
    symbol === 'GLDRUB_TOM' ||
    symbol === 'SLVRUBF' ||
    symbol === 'CNYRUB_TOM' ||
    symbol === 'BTCUSDF' ||
    symbol === 'ETHUSDF'
  ) {
    return symbol;
  }

  return null;
}

/** Относительный спред ноги (доля цены), если задан процентом */
export function getBacktestingLegBidAskSpreadPercent(symbol: string): number | null {
  const key = getBacktestingLegBidAskSpreadKey(symbol);
  if (key == null) {
    return null;
  }

  const percent = BACKTESTING_LEG_BID_ASK_SPREAD_PERCENT[key];
  if (percent == null || !Number.isFinite(percent) || percent <= 0) {
    return null;
  }

  return percent;
}

/** Фиксированное ухудшение цены за сделку, если задано */
export function getBacktestingLegBidAskAdverseAbs(symbol: string): number | null {
  const key = getBacktestingLegBidAskSpreadKey(symbol);
  if (key == null) {
    return null;
  }

  const adverse = BACKTESTING_LEG_BID_ASK_ADVERSE_ABS[key];
  if (adverse == null || !Number.isFinite(adverse) || adverse <= 0) {
    return null;
  }

  return adverse;
}

/**
 * Bid-ask спред ноги (ask − bid) в пунктах цены.
 * Процент: 2 × pct × mid; фикса: 2 × adverse; иначе таблица абсолютных спредов.
 */
export function getBacktestingLegBidAskSpread(symbol: string): number | null {
  const key = getBacktestingLegBidAskSpreadKey(symbol);
  if (key == null) {
    return null;
  }

  const percent = BACKTESTING_LEG_BID_ASK_SPREAD_PERCENT[key];
  if (percent != null && Number.isFinite(percent) && percent > 0) {
    const referenceMid = BACKTESTING_FOREX_BID_ASK_REFERENCE_MID[key];
    if (referenceMid != null && referenceMid > 0) {
      /** ask − bid при buy=mid×(1+pct), sell=mid×(1−pct) */
      return 2 * percent * referenceMid;
    }
    return null;
  }

  const adverse = BACKTESTING_LEG_BID_ASK_ADVERSE_ABS[key];
  if (adverse != null && Number.isFinite(adverse) && adverse > 0) {
    return 2 * adverse;
  }

  return BACKTESTING_LEG_BID_ASK_SPREAD[key] ?? null;
}

/**
 * Цена исполнения маркет-ордера.
 * Процент (ALFAFX USDRUB): mid×(1±pct).
 * Фикса (ALFAFX CNYRUB 1.4 коп.): mid±adverse.
 * Абсолютный спред: mid ± (ask−bid)/2.
 */
export function applyBacktestingMarketPrice(symbol: string, midPrice: number, side: BacktestOrderSide): number {
  if (!Number.isFinite(midPrice) || midPrice <= 0) {
    return midPrice;
  }

  const percent = getBacktestingLegBidAskSpreadPercent(symbol);
  if (percent != null) {
    return side === 'buy' ? midPrice * (1 + percent) : midPrice * (1 - percent);
  }

  const adverse = getBacktestingLegBidAskAdverseAbs(symbol);
  if (adverse != null) {
    return side === 'buy' ? midPrice + adverse : midPrice - adverse;
  }

  const spread = getBacktestingLegBidAskSpread(symbol);
  if (spread == null || spread <= 0) {
    return midPrice;
  }

  const halfSpread = spread / 2;
  return side === 'buy' ? midPrice + halfSpread : midPrice - halfSpread;
}

/**
 * Проскальзывание маркета на одну сделку.
 * Процент: pct × объём; фикса: adverse × объём; абсолют Forex: (ask−bid)/2 / mid × объём; MOEX: half × контракты.
 */
export function calcBacktestingLegSpreadSlippagePerSide(
  symbol: string,
  midPrice: number,
  contracts: number,
  volume: number,
): number | null {
  if (!Number.isFinite(contracts) || contracts <= 0) {
    return null;
  }

  const percent = getBacktestingLegBidAskSpreadPercent(symbol);
  if (percent != null) {
    if (!Number.isFinite(volume) || volume <= 0) {
      return null;
    }
    return percent * volume;
  }

  const adverse = getBacktestingLegBidAskAdverseAbs(symbol);
  if (adverse != null) {
    if (!Number.isFinite(volume) || volume <= 0) {
      return null;
    }
    /** ΔP × объём лота (для CNYRUB: 0.014 × 1000 CNY = 14 ₽ на лот) */
    return adverse * volume;
  }

  const spread = getBacktestingLegBidAskSpread(symbol);
  if (spread == null || spread <= 0) {
    return null;
  }

  const halfSpread = spread / 2;

  if (isBacktestingForexLeg(symbol)) {
    if (!Number.isFinite(midPrice) || midPrice <= 0 || !Number.isFinite(volume) || volume <= 0) {
      return null;
    }

    return (halfSpread / midPrice) * volume;
  }

  return halfSpread * contracts;
}

/** Исполнение по mid или с учётом bid-ask */
export function getBacktestingLegExecutionPrice(symbol: string, midPrice: number, side: BacktestOrderSide): number {
  return applyBacktestingMarketPrice(symbol, midPrice, side);
}
