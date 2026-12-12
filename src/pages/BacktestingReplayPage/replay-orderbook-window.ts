// @ts-nocheck
import type { ScalpingOrderbookTrade } from '../Scalping/scalping-orderbook-types';
import {
  findFirstScalpingTradeIndexAtOrAfter,
  findLastScalpingTradeIndexAtOrBefore,
} from '../Scalping/scalping-orderbook-clusters';
import type { ReplayCoverageSegment } from './replay-coverage';
import { isMsInCoverage, mergeLoadedRanges } from './replay-coverage';
import { REPLAY_ORDERBOOK_SEEK_LOOKBACK_MS } from './replay-api';

/**
 * Сколько event-time вперёд буферизовать стакан (как «кусок» YouTube).
 * ~2 мин при sample 20ms ≈ 6k снимков — один/несколько HTTP-чанков.
 */
export const REPLAY_ORDERBOOK_AHEAD_MS = 120_000;

/**
 * Окно ленты принтов для кластеров стакана в реплее (не весь день).
 * Плеер по-прежнему хранит все сделки; в canvas уходит только хвост.
 */
export const REPLAY_ORDERBOOK_TRADES_WINDOW_MS = 15 * 60_000;

/** Lookback до playhead для seed/свежего BBO. */
export const REPLAY_ORDERBOOK_LOOKBACK_MS = REPLAY_ORDERBOOK_SEEK_LOOKBACK_MS;

/**
 * Пока впереди буфера осталось меньше порога — догружаем следующий кусок (только при play).
 */
export const REPLAY_ORDERBOOK_PREFETCH_WHEN_REMAINING_MS = 40_000;

/** Лимит снимков на один запрос окна стакана. */
export const REPLAY_ORDERBOOK_WINDOW_PAGE_LIMIT = 2_000;

/**
 * Окно стакана вокруг playhead: [playhead−lookback, playhead+ahead).
 */
export function resolveReplayOrderbookWindow(params: {
  /** Playhead */
  playheadMs: number;
  /** Начало дня */
  dayFromMs: number;
  /** Конец дня */
  dayToMs: number;
  /** Вперёд, мс */
  aheadMs?: number;
  /** Назад, мс */
  lookbackMs?: number;
}): { fromMs: number; toMs: number } | null {
  const { playheadMs, dayFromMs, dayToMs } = params;
  if (!(playheadMs > 0) || !(dayToMs > dayFromMs)) return null;
  const aheadMs = params.aheadMs ?? REPLAY_ORDERBOOK_AHEAD_MS;
  const lookbackMs = params.lookbackMs ?? REPLAY_ORDERBOOK_LOOKBACK_MS;
  const fromMs = Math.max(dayFromMs, playheadMs - lookbackMs);
  const toMs = Math.min(dayToMs, playheadMs + aheadMs);
  if (!(toMs > fromMs)) return null;
  return { fromMs, toMs };
}

/**
 * Сколько event-time стакана уже есть впереди playhead (0 — playhead вне coverage).
 */
export function orderbookAheadBufferedMs(
  coverage: readonly ReplayCoverageSegment[],
  playheadMs: number,
): number {
  if (!(playheadMs > 0) || !coverage.length) return 0;
  for (const seg of coverage) {
    if (playheadMs >= seg.fromMs && playheadMs <= seg.toMs) {
      return Math.max(0, seg.toMs - playheadMs);
    }
  }
  return 0;
}

/**
 * Нужен ли seek-fetch: нет покрытия у playhead (или дыра сразу впереди).
 */
export function orderbookNeedsSeekFetch(
  coverage: readonly ReplayCoverageSegment[],
  playheadMs: number,
  minAheadMs: number = 5_000,
): boolean {
  if (!(playheadMs > 0)) return false;
  if (!isMsInCoverage(playheadMs, coverage, 250)) return true;
  return orderbookAheadBufferedMs(coverage, playheadMs) < minAheadMs;
}

/**
 * Окно prefetch вперёд от уже забуференного хвоста (только при play).
 * null — буфера достаточно.
 */
export function resolveReplayOrderbookPrefetchWindow(params: {
  /** Playhead */
  playheadMs: number;
  /** Конец дня */
  dayToMs: number;
  /** Текущее покрытие стакана */
  coverage: readonly ReplayCoverageSegment[];
  /** Целевой запас вперёд */
  aheadMs?: number;
  /** Порог остатка для догрузки */
  remainingThresholdMs?: number;
}): { fromMs: number; toMs: number } | null {
  const aheadMs = params.aheadMs ?? REPLAY_ORDERBOOK_AHEAD_MS;
  const threshold = params.remainingThresholdMs ?? REPLAY_ORDERBOOK_PREFETCH_WHEN_REMAINING_MS;
  const bufferedAhead = orderbookAheadBufferedMs(params.coverage, params.playheadMs);
  if (bufferedAhead >= threshold) return null;
  const fromMs = params.playheadMs + Math.max(0, bufferedAhead - 500);
  const toMs = Math.min(params.dayToMs, params.playheadMs + aheadMs);
  if (!(toMs > fromMs + 200)) return null;
  return { fromMs, toMs };
}

/**
 * Добавляет сегмент покрытия стакана (склейка перекрытий).
 */
export function appendOrderbookCoverage(
  coverage: readonly ReplayCoverageSegment[],
  next: ReplayCoverageSegment,
): ReplayCoverageSegment[] {
  return mergeLoadedRanges(coverage, next);
}

/**
 * Срез сделок для кластеров стакана: [playhead − windowMs, playhead] по timeMs.
 * Бинарный поиск границ O(log n); без полного day-slice до playhead.
 */
export function sliceReplayOrderbookTradesWindow(
  trades: readonly ScalpingOrderbookTrade[],
  playheadMs: number,
  windowMs: number = REPLAY_ORDERBOOK_TRADES_WINDOW_MS,
): ScalpingOrderbookTrade[] {
  if (!trades.length || !(playheadMs > 0) || !(windowMs > 0)) {
    return [];
  }
  const fromMs = playheadMs - windowMs;
  const hi = findLastScalpingTradeIndexAtOrBefore(trades, playheadMs);
  if (hi < 0) {
    return [];
  }
  const lo = findFirstScalpingTradeIndexAtOrAfter(trades, fromMs);
  if (lo > hi) {
    return [];
  }
  return trades.slice(lo, hi + 1) as ScalpingOrderbookTrade[];
}
