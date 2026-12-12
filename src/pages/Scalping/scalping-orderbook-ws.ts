// @ts-nocheck
import type { DataService } from '../../api/common/data.service';
import { subscribeScreenerCanvasOrderbook, subscribeScreenerCanvasTrades } from '../Screener/screener-canvas-ws';
import type { ScreenerCanvasOrderbook } from '../Screener/screener-canvas-orderbook';
import type { ScreenerCanvasTrade } from '../Screener/screener-canvas-trades';
import type { ScalpingOrderbookBook, ScalpingOrderbookTrade } from './scalping-orderbook-types';
import { isScalpingOrderbookSupported } from './scalping-orderbook-types';

type UnsubscribeFn = () => void;

/**
 * Можно ли подписаться на стакан/принты для chart-тикера на /scalping.
 */
export function canSubscribeScalpingOrderbook(exchangeId: string, market: 'spot' | 'futures'): boolean {
  return isScalpingOrderbookSupported(exchangeId, market);
}

/**
 * Маппинг стакана скринера → виджет /scalping.
 */
export function mapScreenerBookToScalping(book: ScreenerCanvasOrderbook): ScalpingOrderbookBook {
  return {
    bids: book.bids.map((l) => ({ price: l.price, qty: l.qty })),
    asks: book.asks.map((l) => ({ price: l.price, qty: l.qty })),
  };
}

/**
 * Маппинг сделок скринера → лента /scalping.
 */
export function mapScreenerTradesToScalping(trades: readonly ScreenerCanvasTrade[]): ScalpingOrderbookTrade[] {
  return trades.map((t) => ({
    timeMs: t.timeMs,
    price: t.price,
    qty: t.qty,
    quoteQty: t.quoteQty,
    side: t.side,
  }));
}

/**
 * Подписка на стакан Hyperliquid/Aster через общий screener WS-слой.
 * @returns отписка или null, если биржа не поддержана / нет dataService
 */
export function subscribeScalpingOrderbookBook(
  dataService: DataService | undefined,
  chartTicker: string,
  onBook: (book: ScalpingOrderbookBook) => void,
): UnsubscribeFn | null {
  if (!dataService || !chartTicker.trim()) return null;
  return subscribeScreenerCanvasOrderbook(dataService, chartTicker, (book) => {
    onBook(mapScreenerBookToScalping(book));
  });
}

/**
 * Подписка на принты Hyperliquid/Aster.
 */
export function subscribeScalpingOrderbookTrades(
  dataService: DataService | undefined,
  chartTicker: string,
  onTrades: (trades: ScalpingOrderbookTrade[]) => void,
): UnsubscribeFn | null {
  if (!dataService || !chartTicker.trim()) return null;
  return subscribeScreenerCanvasTrades(dataService, chartTicker, (trades) => {
    onTrades(mapScreenerTradesToScalping(trades));
  });
}
