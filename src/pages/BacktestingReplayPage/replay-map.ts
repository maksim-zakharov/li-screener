// @ts-nocheck
import type { ScalpingOrderbookBook, ScalpingOrderbookTrade } from '../Scalping/scalping-orderbook-types';
import type { ReplayBookLevel, ReplayOrderbookPayload, ReplayTimelineEvent, ReplayTradePayload } from './replay-api';

/**
 * Парсит уровень стакана из CH JSON.
 */
function mapLevel(raw: ReplayBookLevel | Record<string, unknown>): { price: number; qty: number } | null {
  const price = Number((raw as ReplayBookLevel).price);
  const qty = Number((raw as ReplayBookLevel).volume ?? (raw as ReplayBookLevel).qty ?? 0);
  if (!Number.isFinite(price) || !Number.isFinite(qty) || price <= 0) return null;
  return { price, qty };
}

/**
 * Нормализует bids/asks: массив или JSON-строка.
 */
function normalizeLevels(raw: ReplayOrderbookPayload['bids']): ReplayBookLevel[] {
  if (Array.isArray(raw)) return raw as ReplayBookLevel[];
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as ReplayBookLevel[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Маппинг orderbook payload → ScalpingOrderbookBook.
 */
export function mapReplayOrderbookToScalping(payload: ReplayOrderbookPayload | undefined): ScalpingOrderbookBook | null {
  if (!payload) return null;
  const bidsRaw = normalizeLevels(payload.bids);
  const asksRaw = normalizeLevels(payload.asks);
  const bids = bidsRaw
    .map((row) => mapLevel(row))
    .filter((row): row is { price: number; qty: number } => row != null)
    .sort((a, b) => b.price - a.price);
  const asks = asksRaw
    .map((row) => mapLevel(row))
    .filter((row): row is { price: number; qty: number } => row != null)
    .sort((a, b) => a.price - b.price);
  if (bids.length === 0 && asks.length === 0) return null;
  return { bids, asks };
}

/**
 * Есть ли в событии непустой стакан (не `[]`).
 */
export function isUsableReplayOrderbookEvent(event: ReplayTimelineEvent | null | undefined): boolean {
  if (!event?.orderbook) return false;
  return mapReplayOrderbookToScalping(event.orderbook) != null;
}

/**
 * Маппинг trade → ScalpingOrderbookTrade.
 */
export function mapReplayTradeToScalping(trade: ReplayTradePayload, timeMs: number): ScalpingOrderbookTrade {
  const qty = Number(trade.qty);
  const price = Number(trade.price);
  const sideRaw = String(trade.side ?? '').toLowerCase();
  const side = sideRaw === 'sell' || sideRaw === 'ask' || sideRaw === 's' ? 'sell' : 'buy';
  return {
    timeMs,
    price,
    qty,
    quoteQty: Number.isFinite(qty) && Number.isFinite(price) ? qty * price : 0,
    side,
  };
}

/**
 * Время события в ms.
 */
export function replayEventTimeMs(event: ReplayTimelineEvent): number {
  const ms = Date.parse(event.t);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Скорости воспроизведения.
 */
export const REPLAY_SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30] as const;

/** Тип скорости. */
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];
