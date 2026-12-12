// @ts-nocheck
import type { Orderbook } from 'alor-api';
import type { AlorMoexAlltrade } from '../../api/private-ws/alor-moex.ws-client';
import type {
  ScalpingOrderbookBook,
  ScalpingOrderbookTrade,
} from '../Scalping/scalping-orderbook-types';

/**
 * Маппинг стакана Alor → формат canvas-виджета /scalping.
 */
export function mapAlorOrderbookToScalping(book: Orderbook): ScalpingOrderbookBook {
  const mapSide = (side: Orderbook['bids'] | Orderbook['asks'] | undefined) =>
    (side ?? [])
      .map((row) => ({
        price: Number(row?.price),
        qty: Number(row?.volume),
      }))
      .filter((row) => Number.isFinite(row.price) && Number.isFinite(row.qty) && row.price > 0);

  return {
    bids: mapSide(book.bids).sort((a, b) => b.price - a.price),
    asks: mapSide(book.asks).sort((a, b) => a.price - b.price),
  };
}

/**
 * Маппинг сделки Alor alltrades → формат ленты шариков.
 */
export function mapAlorTradeToScalping(trade: AlorMoexAlltrade): ScalpingOrderbookTrade {
  const qty = Number(trade.qty);
  const price = Number(trade.price);
  return {
    timeMs: trade.timestamp,
    price,
    qty,
    quoteQty: Number.isFinite(qty) && Number.isFinite(price) ? qty * price : 0,
    side: trade.side === 'sell' ? 'sell' : 'buy',
  };
}
