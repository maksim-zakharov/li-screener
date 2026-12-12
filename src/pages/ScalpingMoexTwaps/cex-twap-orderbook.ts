// @ts-nocheck
import { getTickerWithSuffix, quoteSymbolForArbLegMarket } from '../../api/utils/tickers';
import type { TwapStatsExchange } from './futures-day-stats';

/** Пропсы {@link CryptoArbsScalpingOrderbookWidget} для CEX TWAP. */
export interface CexTwapOrderbookLeg {
  /** Биржа для OrderbookManager (GATE → GATEIO). */
  exchange: string;
  /** Базовый тикер (BTC). */
  ticker: string;
  /** Полный quote-символ ноги (BTCUSDT.F / BTCUSDT.S / BTC). */
  quoteSymbol: string;
}

/** Рынок панели стакана (подпись над виджетом). */
export type CexTwapOrderbookMarketKind = 'futures' | 'spot';

/** Стакан + подпись рынка для правой колонки CEX TWAP. */
export interface CexTwapOrderbookPane {
  /** Futures или spot. */
  kind: CexTwapOrderbookMarketKind;
  /** Нога стакана. */
  leg: CexTwapOrderbookLeg;
}

/**
 * Биржа стакана из TwapStatsExchange (снимает `_SPOT`, Gate → GATEIO).
 */
export function resolveCexTwapOrderbookExchange(exchange: TwapStatsExchange): string {
  if (exchange === 'GATE' || exchange === 'GATE_SPOT') {
    return 'GATEIO';
  }
  return exchange.replace(/_SPOT$/, '');
}

/**
 * База из символа списка TWAP (`BTCUSDT` / `BTC_USDT` / `BTC` → `BTC`).
 */
export function resolveCexTwapOrderbookBase(symbol: string, exchange: TwapStatsExchange): string {
  const upper = symbol.trim().toUpperCase();
  if (!upper) return '';
  if (exchange === 'HYPERLIQUID') {
    return upper;
  }
  if (exchange === 'GATE' || exchange === 'GATE_SPOT') {
    return upper.replace(/_USDT$/i, '').replace(/USDT$/i, '') || upper;
  }
  return upper.replace(/USDT$/i, '') || upper;
}

/**
 * Резолвит exchange/ticker/quoteSymbol для скальперского стакана справа от графика на CEX TWAP.
 */
export function resolveCexTwapOrderbookLeg(
  exchange: TwapStatsExchange,
  selectedSymbol: string,
): CexTwapOrderbookLeg | null {
  const raw = selectedSymbol.trim();
  if (!raw) return null;

  const bookExchange = resolveCexTwapOrderbookExchange(exchange);
  const isSpot = exchange.endsWith('_SPOT');
  const ticker = resolveCexTwapOrderbookBase(raw, exchange);
  if (!ticker) return null;

  if (isSpot) {
    const quoteSymbol = quoteSymbolForArbLegMarket(bookExchange, ticker, 'spot');
    if (!quoteSymbol) return null;
    return { exchange: bookExchange, ticker, quoteSymbol };
  }

  if (bookExchange === 'HYPERLIQUID') {
    return { exchange: bookExchange, ticker, quoteSymbol: ticker };
  }

  /** Для Gate/Binance/… берём канонический futures quote из общего хелпера. */
  const quoteSymbol = getTickerWithSuffix(bookExchange, ticker);
  if (!quoteSymbol) return null;
  return { exchange: bookExchange, ticker, quoteSymbol };
}

/**
 * Futures TwapStatsExchange для семейства (BYBIT_SPOT → BYBIT).
 */
export function resolveCexTwapFuturesExchange(exchange: TwapStatsExchange): TwapStatsExchange {
  if (exchange === 'BYBIT_SPOT') return 'BYBIT';
  if (exchange === 'GATE_SPOT') return 'GATE';
  if (exchange === 'BITGET_SPOT') return 'BITGET';
  return exchange;
}

/**
 * Spot-пара для биржи, если есть (Bybit / Gate / Bitget). Иначе null.
 */
export function resolveCexTwapSpotExchange(exchange: TwapStatsExchange): TwapStatsExchange | null {
  const futures = resolveCexTwapFuturesExchange(exchange);
  if (futures === 'BYBIT') return 'BYBIT_SPOT';
  if (futures === 'GATE') return 'GATE_SPOT';
  if (futures === 'BITGET') return 'BITGET_SPOT';
  return null;
}

/**
 * Панели стакана справа: для Bybit/Gate/Bitget — всегда futures + spot;
 * для остальных — один futures.
 */
export function resolveCexTwapOrderbookPanes(
  exchange: TwapStatsExchange,
  selectedSymbol: string,
): CexTwapOrderbookPane[] {
  const futuresExchange = resolveCexTwapFuturesExchange(exchange);
  const spotExchange = resolveCexTwapSpotExchange(exchange);
  const panes: CexTwapOrderbookPane[] = [];

  const futuresLeg = resolveCexTwapOrderbookLeg(futuresExchange, selectedSymbol);
  if (futuresLeg) {
    panes.push({ kind: 'futures', leg: futuresLeg });
  }

  if (spotExchange) {
    const spotLeg = resolveCexTwapOrderbookLeg(spotExchange, selectedSymbol);
    if (spotLeg) {
      panes.push({ kind: 'spot', leg: spotLeg });
    }
  }

  return panes;
}
