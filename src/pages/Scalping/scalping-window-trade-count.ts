// @ts-nocheck
import { asterFuturesService } from '../../api/common/cex/aster-futures.service';
import { binanceFuturesService } from '../../api/common/cex/binance/binance-futures.service';
import { bingxFuturesService } from '../../api/common/cex/bingx/bingx-futures.service';
import { bitgetFuturesService } from '../../api/common/cex/bitget/bitget-futures.service';
import { bybitService } from '../../api/common/cex/bybit/bybit.service';
import { gateFuturesService } from '../../api/common/cex/gate/gate-futures.service';
import { hyperliquidService } from '../../api/common/cex/hyperliquid/hyperliquid.service';
import { kucoinFuturesService } from '../../api/common/cex/kucoin/kucoin-futures.service';
import { mexcFuturesService } from '../../api/common/cex/mexc/mexc.service';
import { okxFuturesService } from '../../api/common/cex/okx/okx-futures.service';
import { ourbitFuturesService } from '../../api/common/cex/ourbit-futures.service';

/** Лимит одной страницы recent-trades у большинства бирж. */
export const RECENT_TRADES_LIMIT = 1000;

/** Публичный `GET /api/v1/market/histories` KuCoin Spot: последние 100 сделок, без пагинации. */
export const KUCOIN_SPOT_HISTORIES_LIMIT = 100;

/** Публичный `GET /api/v1/trade/history` KuCoin Futures: обычно тоже последние 100. */
export const KUCOIN_FUTURES_TRADE_HISTORY_LIMIT = 100;

/** Максимум страниц при лимите ≥1000. */
export const TRADE_COUNT_MAX_PAGES_LARGE = 10;

/** Максимум страниц при лимите ≤100 (OKX / Bitget). */
export const TRADE_COUNT_MAX_PAGES_SMALL = 30;

/** Страница публичных сделок. */
export interface PagedTradesPage {
  /** Сырые сделки страницы */
  items: unknown;
  /** Курсор следующей страницы; нет — листать больше некуда */
  nextCursor?: string;
}

/** Результат подсчёта публичных сделок за окно. */
export interface PublicTradeCountResult {
  /** Число сделок в окне (нижняя оценка, если `capped`). */
  count: number;
  /**
   * true, если биржа отдала полный лимит и самая старая сделка ещё внутри окна —
   * реальное число сделок больше.
   */
  capped: boolean;
}

/**
 * Нормализует символ к `BASE_QUOTE` (Gate / OKX-style).
 */
export function toUnderscoreUsdtPair(symbol: string): string {
  const u = symbol.trim().toUpperCase().replace(/[-/]/g, '_');
  if (u.includes('_')) return u;
  if (u.endsWith('USDT')) return `${u.slice(0, -4)}_USDT`;
  if (u.endsWith('USDC')) return `${u.slice(0, -4)}_USDC`;
  return u;
}

/**
 * Слитый символ `BASEUSDT` (Binance / Bybit linear).
 */
export function toCompactUsdtPair(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/[-_/]/g, '');
}

/**
 * Unix-секунды из поля времени сделки (sec / ms / ns).
 */
export function tradeTimestampToUnixSec(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'string' ? Number.parseFloat(raw) : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  /** KuCoin spot/futures: наносекунды (~1e18). */
  if (n > 1e15) return Math.floor(n / 1e9);
  /** Миллисекунды. */
  if (n > 1e12) return Math.floor(n / 1000);
  return Math.floor(n);
}

function readTradeTimeSec(rec: Record<string, unknown>): number | null {
  if (rec.create_time_ms != null && rec.create_time_ms !== '') {
    const n = typeof rec.create_time_ms === 'string' ? Number.parseFloat(rec.create_time_ms) : Number(rec.create_time_ms);
    if (Number.isFinite(n) && n > 0) {
      /** Gate: create_time_ms всегда миллисекунды (иногда дробные). */
      return Math.floor(n / 1000);
    }
  }
  for (const k of ['T', 'time', 'ts', 'timestamp', 'createTime', 'create_time', 't'] as const) {
    const sec = tradeTimestampToUnixSec(rec[k]);
    if (sec != null) return sec;
  }
  return null;
}

/**
 * Считает сделки в `[fromSec, toSec]` и флаг обрезки по лимиту ответа биржи.
 * `responseCap` — сколько сделок биржа отдаёт максимум; если ответ полный и самая старая сделка ещё в окне, `capped`.
 */
export function countTradesInWindowResult(
  raw: unknown,
  fromSec: number,
  toSec: number,
  responseCap?: number,
): PublicTradeCountResult | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  let count = 0;
  let parsed = 0;
  let oldestSec: number | null = null;
  for (const item of raw) {
    if (item == null || typeof item !== 'object') continue;
    const t = readTradeTimeSec(item as Record<string, unknown>);
    if (t == null) continue;
    parsed += 1;
    if (oldestSec == null || t < oldestSec) oldestSec = t;
    if (t >= fromSec && t <= toSec) count += 1;
  }
  if (parsed === 0) return undefined;
  const capped = responseCap != null && responseCap > 0 && raw.length >= responseCap && oldestSec != null && oldestSec >= fromSec;
  return { count, capped };
}

/**
 * Считает сделки в `[fromSec, toSec]` из массива сырых трейдов.
 */
export function countTradesInWindow(raw: unknown, fromSec: number, toSec: number): number | undefined {
  return countTradesInWindowResult(raw, fromSec, toSec)?.count;
}

/**
 * Сколько страниц листать при данном размере страницы.
 */
export function tradeCountMaxPages(pageSize: number): number {
  return pageSize <= 100 ? TRADE_COUNT_MAX_PAGES_SMALL : TRADE_COUNT_MAX_PAGES_LARGE;
}

function asTradeRecord(item: unknown): Record<string, unknown> | null {
  if (item == null || typeof item !== 'object') return null;
  return item as Record<string, unknown>;
}

/**
 * Id сделки для курсора пагинации.
 */
export function readTradeId(rec: Record<string, unknown>): string | null {
  for (const k of ['tradeId', 'id', 'a', 'sequence', 'tid', 'trade_id'] as const) {
    const v = rec[k];
    if (v == null || v === '') continue;
    return String(v);
  }
  return null;
}

/**
 * Отпечаток страницы, чтобы остановиться, если биржа игнорирует курсор.
 */
export function tradesPageFingerprint(raw: unknown): string {
  if (!Array.isArray(raw) || raw.length === 0) return '';
  const first = asTradeRecord(raw[0]);
  const last = asTradeRecord(raw[raw.length - 1]);
  if (!first || !last) return String(raw.length);
  return `${raw.length}:${readTradeId(first) ?? ''}:${readTradeTimeSec(first) ?? ''}:${readTradeId(last) ?? ''}:${readTradeTimeSec(last) ?? ''}`;
}

function unwrapTradeList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw == null || typeof raw !== 'object') return [];
  const o = raw as Record<string, unknown>;
  if (Array.isArray(o.data)) return o.data;
  if (o.data != null && typeof o.data === 'object') {
    const d = o.data as Record<string, unknown>;
    if (Array.isArray(d.list)) return d.list;
    if (Array.isArray(d.items)) return d.items;
  }
  if (o.result != null && typeof o.result === 'object') {
    const r = o.result as Record<string, unknown>;
    if (Array.isArray(r.list)) return r.list;
  }
  return [];
}

function readTradeTimeMs(rec: Record<string, unknown>): number | null {
  if (rec.create_time_ms != null && rec.create_time_ms !== '') {
    const n = typeof rec.create_time_ms === 'string' ? Number.parseFloat(rec.create_time_ms) : Number(rec.create_time_ms);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  for (const k of ['T', 'ts', 'time', 'timestamp', 'createTime'] as const) {
    const raw = rec[k];
    const n = typeof raw === 'string' ? Number.parseFloat(raw) : Number(raw);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (n > 1e15) return Math.floor(n / 1e6);
    if (n > 1e12) return Math.floor(n);
    return Math.floor(n * 1000);
  }
  return null;
}

function readLastTradeTimeMs(raw: unknown): number | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const last = asTradeRecord(raw[raw.length - 1]);
  return last ? readTradeTimeMs(last) : null;
}

function oldestTradeId(raw: unknown): string | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  let oldestId: string | undefined;
  let oldestSec: number | null = null;
  for (const item of raw) {
    const rec = asTradeRecord(item);
    if (!rec) continue;
    const t = readTradeTimeSec(rec);
    const id = readTradeId(rec);
    if (t == null || id == null) continue;
    if (oldestSec == null || t < oldestSec) {
      oldestSec = t;
      oldestId = id;
    }
  }
  return oldestId;
}

/**
 * Листает страницы, пока окно `[fromSec, toSec]` не покрыто, данные не кончились или страница не повторилась.
 */
export async function countTradesFromPages(
  fromSec: number,
  toSec: number,
  pageSize: number,
  fetchPage: (cursor: string | undefined) => Promise<PagedTradesPage>,
  maxPages: number = tradeCountMaxPages(pageSize),
): Promise<PublicTradeCountResult | undefined> {
  let total = 0;
  let parsedAny = false;
  let cursor: string | undefined;
  let prevFingerprint = '';
  let windowCovered = false;

  for (let i = 0; i < maxPages; i += 1) {
    const page = await fetchPage(cursor);
    const items = Array.isArray(page.items) ? page.items : unwrapTradeList(page.items);
    if (items.length === 0) {
      windowCovered = parsedAny;
      break;
    }
    const fingerprint = tradesPageFingerprint(items);
    if (fingerprint && fingerprint === prevFingerprint) {
      break;
    }
    prevFingerprint = fingerprint;
    const summary = countTradesInWindowResult(items, fromSec, toSec, pageSize);
    if (!summary) {
      windowCovered = parsedAny;
      break;
    }
    parsedAny = true;
    total += summary.count;
    const needMore = summary.capped && Boolean(page.nextCursor);
    if (!needMore) {
      windowCovered = !summary.capped;
      break;
    }
    cursor = page.nextCursor;
  }

  if (!parsedAny) return undefined;
  return { count: total, capped: !windowCovered };
}

/**
 * Path Gate spot trades за окно `[fromSec, toSec]`.
 */
export function buildGateSpotTradesPath(pair: string, fromSec: number, toSec: number, page: number): string {
  return `/api/v4/spot/trades?currency_pair=${encodeURIComponent(pair)}&limit=${RECENT_TRADES_LIMIT}&from=${fromSec}&to=${toSec}&page=${page}`;
}

/**
 * Path Gate futures USDT-M trades за окно `[fromSec, toSec]`.
 */
export function buildGateFuturesTradesPath(contract: string, fromSec: number, toSec: number, page: number): string {
  return `/api/v4/futures/usdt/trades?contract=${encodeURIComponent(contract)}&limit=${RECENT_TRADES_LIMIT}&from=${fromSec}&to=${toSec}&page=${page}`;
}

/**
 * REST: Gate spot trades за окно, страницы при необходимости.
 */
export async function fetchGateSpotTradeCount(symbol: string, fromSec: number, toSec: number): Promise<PublicTradeCountResult | undefined> {
  const pair = toUnderscoreUsdtPair(symbol);
  return countTradesFromPages(fromSec, toSec, RECENT_TRADES_LIMIT, async (cursor) => {
    const page = cursor ? Number(cursor) : 1;
    const raw = await gateFuturesService.fetchSpotTrades({
      currencyPair: pair,
      fromSec,
      toSec,
      page,
      limit: RECENT_TRADES_LIMIT,
    });
    const items = unwrapTradeList(raw);
    return { items, nextCursor: items.length >= RECENT_TRADES_LIMIT ? String(page + 1) : undefined };
  });
}

/**
 * REST: Gate futures USDT-M trades за окно, страницы при необходимости.
 */
export async function fetchGateFuturesTradeCount(
  symbol: string,
  fromSec: number,
  toSec: number,
): Promise<PublicTradeCountResult | undefined> {
  const contract = toUnderscoreUsdtPair(symbol);
  return countTradesFromPages(fromSec, toSec, RECENT_TRADES_LIMIT, async (cursor) => {
    const page = cursor ? Number(cursor) : 1;
    const raw = await gateFuturesService.fetchFuturesUsdtTrades({
      contract,
      fromSec,
      toSec,
      page,
      limit: RECENT_TRADES_LIMIT,
    });
    const items = unwrapTradeList(raw);
    return { items, nextCursor: items.length >= RECENT_TRADES_LIMIT ? String(page + 1) : undefined };
  });
}

/**
 * REST: KuCoin spot. Публичный histories не принимает from/to и не листается — только последние 100.
 */
export async function fetchKucoinSpotTradeCount(
  symbol: string,
  fromSec: number,
  toSec: number,
): Promise<PublicTradeCountResult | undefined> {
  const raw = await kucoinFuturesService.fetchSpotMarketHistories(symbol);
  const data = unwrapTradeList((raw as { data?: unknown })?.data ?? raw);
  return countTradesInWindowResult(data, fromSec, toSec, KUCOIN_SPOT_HISTORIES_LIMIT);
}

/**
 * REST: KuCoin futures. Публичный trade/history тоже без пагинации, обычно 100.
 */
export async function fetchKucoinFuturesTradeCount(
  symbol: string,
  fromSec: number,
  toSec: number,
): Promise<PublicTradeCountResult | undefined> {
  const raw = await kucoinFuturesService.fetchFuturesTradeHistory(symbol);
  const data = unwrapTradeList((raw as { data?: unknown })?.data ?? raw);
  return countTradesInWindowResult(data, fromSec, toSec, KUCOIN_FUTURES_TRADE_HISTORY_LIMIT);
}

/**
 * POST: Hyperliquid `recentTrades` (без пагинации по времени).
 */
export async function fetchHyperliquidFuturesTradeCount(
  symbol: string,
  fromSec: number,
  toSec: number,
): Promise<PublicTradeCountResult | undefined> {
  const raw = await hyperliquidService.fetchRecentTrades(symbol);
  return countTradesInWindowResult(raw, fromSec, toSec);
}

/**
 * Binance-style `aggTrades` с startTime/endTime и сдвигом startTime.
 */
async function fetchAggTradesCount(
  fromSec: number,
  toSec: number,
  fetchPage: (startTimeMs: number, endTimeMs: number) => Promise<unknown>,
): Promise<PublicTradeCountResult | undefined> {
  const endMs = toSec * 1000;
  return countTradesFromPages(fromSec, toSec, RECENT_TRADES_LIMIT, async (cursor) => {
    const startMs = Number(cursor ?? fromSec * 1000);
    const raw = await fetchPage(startMs, endMs);
    const items = unwrapTradeList(raw);
    const lastMs = readLastTradeTimeMs(items);
    const nextCursor = items.length >= RECENT_TRADES_LIMIT && lastMs != null && lastMs < endMs ? String(lastMs + 1) : undefined;
    return { items, nextCursor };
  });
}

/**
 * OKX history-trades: курсор `after` = id самой старой сделки на странице.
 */
async function fetchOkxHistoryTradesCount(instId: string, fromSec: number, toSec: number): Promise<PublicTradeCountResult | undefined> {
  const pageSize = 100;
  return countTradesFromPages(fromSec, toSec, pageSize, async (cursor) => {
    const raw = await okxFuturesService.fetchMarketHistoryTrades({
      instId,
      limit: pageSize,
      after: cursor,
    });
    const items = unwrapTradeList(raw);
    const oldestId = oldestTradeId(items);
    return { items, nextCursor: items.length >= pageSize ? oldestId : undefined };
  });
}

/**
 * Bitget fills-history: startTime/endTime + idLessThan.
 */
async function fetchBitgetFillsHistoryCount(
  isSpot: boolean,
  symbol: string,
  fromSec: number,
  toSec: number,
): Promise<PublicTradeCountResult | undefined> {
  const compact = toCompactUsdtPair(symbol);
  const pageSize = 100;
  const startMs = fromSec * 1000;
  const endMs = toSec * 1000;
  return countTradesFromPages(fromSec, toSec, pageSize, async (cursor) => {
    const raw = await bitgetFuturesService.fetchFillsHistory({
      isSpot,
      symbol: compact,
      startTimeMs: startMs,
      endTimeMs: endMs,
      limit: pageSize,
      idLessThan: cursor,
    });
    const items = unwrapTradeList(raw);
    const oldestId = oldestTradeId(items);
    return { items, nextCursor: items.length >= pageSize ? oldestId : undefined };
  });
}

/**
 * Количество публичных сделок за окно `[fromSec, toSec]` отдельным REST/POST.
 */
export async function fetchPublicTradeCountInWindow(params: {
  /** Id биржи скринера/скальпинга */
  exchange: string;
  /** Рынок */
  market: 'futures' | 'spot' | string;
  /** Символ как в таблице */
  symbol: string;
  /** Начало окна, Unix sec */
  fromSec: number;
  /** Конец окна, Unix sec */
  toSec: number;
}): Promise<PublicTradeCountResult | undefined> {
  const exchange = params.exchange.trim().toLowerCase();
  const isSpot = params.market === 'spot';
  const underscore = toUnderscoreUsdtPair(params.symbol);
  const compact = toCompactUsdtPair(params.symbol);

  try {
    if (exchange === 'gate') {
      return isSpot
        ? fetchGateSpotTradeCount(params.symbol, params.fromSec, params.toSec)
        : fetchGateFuturesTradeCount(params.symbol, params.fromSec, params.toSec);
    }

    if (exchange === 'kucoin') {
      return isSpot
        ? fetchKucoinSpotTradeCount(params.symbol, params.fromSec, params.toSec)
        : fetchKucoinFuturesTradeCount(params.symbol, params.fromSec, params.toSec);
    }

    if (exchange === 'hyperliquid') {
      if (isSpot) return undefined;
      return fetchHyperliquidFuturesTradeCount(params.symbol, params.fromSec, params.toSec);
    }

    if (exchange === 'binance') {
      return fetchAggTradesCount(params.fromSec, params.toSec, (startTimeMs, endTimeMs) =>
        isSpot
          ? binanceFuturesService.fetchSpotAggTrades({ symbol: compact, startTimeMs, endTimeMs, limit: RECENT_TRADES_LIMIT })
          : binanceFuturesService.fetchFuturesAggTrades({ symbol: compact, startTimeMs, endTimeMs, limit: RECENT_TRADES_LIMIT }),
      );
    }

    if (exchange === 'aster') {
      return fetchAggTradesCount(params.fromSec, params.toSec, (startTimeMs, endTimeMs) =>
        isSpot
          ? asterFuturesService.fetchSpotAggTrades({ symbol: compact, startTimeMs, endTimeMs, limit: RECENT_TRADES_LIMIT })
          : asterFuturesService.fetchFuturesAggTrades({ symbol: compact, startTimeMs, endTimeMs, limit: RECENT_TRADES_LIMIT }),
      );
    }

    if (exchange === 'bybit') {
      const raw = await bybitService.fetchRecentTrades({
        category: isSpot ? 'spot' : 'linear',
        symbol: compact,
        limit: RECENT_TRADES_LIMIT,
      });
      const list = (raw as { result?: { list?: unknown } })?.result?.list;
      return countTradesInWindowResult(list, params.fromSec, params.toSec, RECENT_TRADES_LIMIT);
    }

    if (exchange === 'okx') {
      const instId = isSpot ? underscore.replace('_', '-') : `${underscore.replace('_', '-')}-SWAP`;
      return fetchOkxHistoryTradesCount(instId, params.fromSec, params.toSec);
    }

    if (exchange === 'mexc') {
      if (isSpot) {
        return fetchAggTradesCount(params.fromSec, params.toSec, (startTimeMs, endTimeMs) =>
          mexcFuturesService.fetchSpotAggTrades({ symbol: compact, startTimeMs, endTimeMs, limit: RECENT_TRADES_LIMIT }),
        );
      }
      const raw = await mexcFuturesService.fetchContractDeals({ symbol: underscore, limit: RECENT_TRADES_LIMIT });
      const data = (raw as { data?: unknown })?.data ?? raw;
      return countTradesInWindowResult(data, params.fromSec, params.toSec, RECENT_TRADES_LIMIT);
    }

    if (exchange === 'bitget') {
      return fetchBitgetFillsHistoryCount(isSpot, params.symbol, params.fromSec, params.toSec);
    }

    if (exchange === 'bingx') {
      if (isSpot) {
        const raw = await bingxFuturesService.fetchSpotMarketTrades({ symbol: compact, limit: RECENT_TRADES_LIMIT });
        const data = (raw as { data?: unknown })?.data;
        return countTradesInWindowResult(
          Array.isArray(data) ? data : (data as { data?: unknown })?.data,
          params.fromSec,
          params.toSec,
          RECENT_TRADES_LIMIT,
        );
      }
      const raw = await bingxFuturesService.fetchSwapQuoteTrades({ symbol: compact, limit: RECENT_TRADES_LIMIT });
      const data = (raw as { data?: unknown })?.data;
      return countTradesInWindowResult(data, params.fromSec, params.toSec, RECENT_TRADES_LIMIT);
    }

    if (exchange === 'ourbit') {
      if (isSpot) {
        return fetchAggTradesCount(params.fromSec, params.toSec, (startTimeMs, endTimeMs) =>
          ourbitFuturesService.fetchSpotAggTrades({ symbol: compact, startTimeMs, endTimeMs, limit: RECENT_TRADES_LIMIT }),
        );
      }
      return undefined;
    }

    return undefined;
  } catch {
    return undefined;
  }
}
