// @ts-nocheck
import type { ICifraWsQuote } from '../../api/public-ws/cifra-backend.ws-client';
import type { ScalpingOrderbookBook, ScalpingOrderbookTrade } from '../Scalping/scalping-orderbook-types';
import type { ICifraWsOrderbook } from '../../api/public-ws/cifra-backend.ws-client';

/**
 * Маппинг стакана Цифры → canvas-виджет.
 */
export function mapCifraOrderbookToScalping(book: ICifraWsOrderbook): ScalpingOrderbookBook {
  return {
    bids: (book.bids ?? [])
      .map((row) => ({ price: Number(row.price), qty: Number(row.qty) }))
      .filter((row) => Number.isFinite(row.price) && Number.isFinite(row.qty) && row.price > 0 && row.qty > 0)
      .sort((a, b) => b.price - a.price),
    asks: (book.asks ?? [])
      .map((row) => ({ price: Number(row.price), qty: Number(row.qty) }))
      .filter((row) => Number.isFinite(row.price) && Number.isFinite(row.qty) && row.price > 0 && row.qty > 0)
      .sort((a, b) => a.price - b.price),
  };
}

/**
 * Парсит ltt Tradernet в epoch ms (поддерживает unix и HH:MM:SS сегодня).
 */
export function parseCifraLttToMs(ltt: string | undefined, fallbackMs: number): number {
  if (!ltt || !ltt.trim()) return fallbackMs;
  const trimmed = ltt.trim();
  const asNum = Number(trimmed);
  if (Number.isFinite(asNum) && asNum > 1_000_000_000) {
    return asNum > 1e12 ? asNum : asNum * 1000;
  }
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(trimmed);
  if (!match) return fallbackMs;
  const now = new Date(fallbackMs);
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  if (![hours, minutes, seconds].every((n) => Number.isFinite(n))) return fallbackMs;
  now.setHours(hours, minutes, seconds, 0);
  return now.getTime();
}

/**
 * Last trade из расширенной котировки q.
 */
export function mapCifraQuoteToScalpingTrade(quote: ICifraWsQuote): ScalpingOrderbookTrade | null {
  const price = Number(quote.ltp ?? quote.price);
  const qty = Number(quote.lts ?? 0);
  if (!(Number.isFinite(price) && price > 0) || !(Number.isFinite(qty) && qty > 0)) {
    return null;
  }
  const fallbackMs = typeof quote.timestamp === 'number' && Number.isFinite(quote.timestamp) ? quote.timestamp * 1000 : Date.now();
  let side: ScalpingOrderbookTrade['side'] = 'buy';
  const ask = Number(quote.ask);
  const bid = Number(quote.bid);
  if (Number.isFinite(ask) && ask > 0 && price >= ask) {
    side = 'buy';
  } else if (Number.isFinite(bid) && bid > 0 && price <= bid) {
    side = 'sell';
  }
  return {
    timeMs: parseCifraLttToMs(quote.ltt, fallbackMs),
    price,
    qty,
    quoteQty: price * qty,
    side,
  };
}

/**
 * Ключ дедупа last trade (чтобы не плодить шарики на каждом tick BBO).
 */
export function buildCifraLastTradeDedupeKey(quote: ICifraWsQuote): string {
  return `${quote.ltp ?? quote.price}|${quote.lts ?? 0}|${quote.ltt ?? ''}`;
}
