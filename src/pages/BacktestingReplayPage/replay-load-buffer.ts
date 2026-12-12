// @ts-nocheck
import { mergeReplayTimelineAsc, type ReplayTimelineEvent } from './replay-api';
import {
  buildReplayCoverageSegments,
  type ReplayCoverageSegment,
} from './replay-coverage';
import {
  appendThinnedOrderbooksWithDelta,
  REPLAY_ORDERBOOK_DAY_MIN_GAP_MS,
} from './replay-orderbook-load';
import {
  collectReplayVolumeProfileTrades,
  type ReplayVolumeProfileTrade,
} from './replay-volume-profile';

/** Накопитель дня: раздельные ASC-стримы. */
export interface ReplayLoadDayBuffer {
  /** Сделки */
  trades: ReplayTimelineEvent[];
  /** Стаканы */
  orderbooks: ReplayTimelineEvent[];
}

/** Снимок после применения страницы. */
export interface ReplayLoadBufferSnapshot {
  /** Полный merged ASC */
  events: ReplayTimelineEvent[];
  /** Обновлённый day-buffer */
  day: ReplayLoadDayBuffer;
  /** Extent всех событий (union) */
  extent: { from: number; to: number } | null;
  /** Extent только сделок */
  tradesExtent: { from: number; to: number } | null;
  /** Extent только стаканов */
  orderbooksExtent: { from: number; to: number } | null;
  /** Coverage union (для snap/seek) */
  coverage: ReplayCoverageSegment[];
  /** Coverage сделок */
  tradesCoverage: ReplayCoverageSegment[];
  /** Coverage стаканов */
  orderbooksCoverage: ReplayCoverageSegment[];
  /** Сделки для volume profile */
  vpTrades: ReplayVolumeProfileTrade[];
  /** Дельта стаканов для integrateEvents (только stream=orderbooks) */
  orderbooksDelta: ReplayTimelineEvent[];
}

/**
 * Пустой day-buffer.
 */
export function createReplayLoadDayBuffer(): ReplayLoadDayBuffer {
  return { trades: [], orderbooks: [] };
}

/**
 * Extent [min,max] по t событий.
 */
export function loadedExtentFromReplayEvents(
  events: readonly ReplayTimelineEvent[],
): { from: number; to: number } | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const event of events) {
    const ms = Date.parse(event.t);
    if (!Number.isFinite(ms)) continue;
    if (ms < min) min = ms;
    if (ms > max) max = ms;
  }
  if (!(max >= min) || !Number.isFinite(min)) return null;
  return { from: min, to: max };
}

/**
 * Считает snapshot из day-buffer (без merge chunk-окна).
 */
export function snapshotReplayLoadDay(
  day: ReplayLoadDayBuffer,
  orderbooksDelta: readonly ReplayTimelineEvent[] = [],
): ReplayLoadBufferSnapshot {
  const events = mergeReplayTimelineAsc(day.trades, day.orderbooks);
  return {
    events,
    day,
    extent: loadedExtentFromReplayEvents(events),
    tradesExtent: loadedExtentFromReplayEvents(day.trades),
    orderbooksExtent: loadedExtentFromReplayEvents(day.orderbooks),
    coverage: buildReplayCoverageSegments(events, 60_000),
    tradesCoverage: buildReplayCoverageSegments(day.trades, 60_000),
    orderbooksCoverage: buildReplayCoverageSegments(day.orderbooks, 60_000),
    vpTrades: collectReplayVolumeProfileTrades(events),
    orderbooksDelta: [...orderbooksDelta],
  };
}

/**
 * ASC-append страницы стрима в day-buffer.
 * Стаканы прореживаются ({@link REPLAY_ORDERBOOK_DAY_MIN_GAP_MS}), сделки — как есть.
 */
export function appendReplayLoadStreamPage(params: {
  /** Накопитель дня */
  day: ReplayLoadDayBuffer;
  /** Поток */
  stream: 'trades' | 'orderbooks';
  /** События страницы (ASC) */
  pageEvents: readonly ReplayTimelineEvent[];
  /** Шаг прореживания стакана */
  orderbookMinGapMs?: number;
}): ReplayLoadBufferSnapshot {
  if (params.stream === 'trades') {
    const trades =
      params.pageEvents.length === 0
        ? params.day.trades
        : params.day.trades.concat(params.pageEvents);
    return snapshotReplayLoadDay({ trades, orderbooks: params.day.orderbooks });
  }
  const thinned = appendThinnedOrderbooksWithDelta(
    params.day.orderbooks,
    params.pageEvents,
    params.orderbookMinGapMs ?? REPLAY_ORDERBOOK_DAY_MIN_GAP_MS,
  );
  return snapshotReplayLoadDay(
    { trades: params.day.trades, orderbooks: thinned.events },
    thinned.delta,
  );
}

/**
 * Вливает текущее окно (chunk trades/obs) в day-buffer и считает coverage/VP.
 * @deprecated для ASC day-load предпочитать {@link appendReplayLoadStreamPage}.
 */
export function applyReplayLoadChunkToDay(params: {
  /** Накопитель дня */
  day: ReplayLoadDayBuffer;
  /** Границы окна */
  chunkFromMs: number;
  chunkToMs: number;
  /** Сделки окна (ASC) */
  chunkTrades: readonly ReplayTimelineEvent[];
  /** Стаканы окна (ASC) */
  chunkOrderbooks: readonly ReplayTimelineEvent[];
}): ReplayLoadBufferSnapshot {
  const chunkMerged = mergeReplayTimelineAsc(params.chunkTrades, params.chunkOrderbooks);
  const outsideChunk = mergeReplayTimelineAsc(params.day.trades, params.day.orderbooks).filter(
    (event) => {
      const ms = Date.parse(event.t);
      return !Number.isFinite(ms) || ms < params.chunkFromMs || ms > params.chunkToMs;
    },
  );
  const events = mergeReplayTimelineAsc(outsideChunk, chunkMerged);
  const day: ReplayLoadDayBuffer = {
    trades: events.filter((event) => event.kind === 'trade' || Boolean(event.trade)),
    orderbooks: events.filter((event) => event.kind === 'orderbook' || Boolean(event.orderbook)),
  };
  return snapshotReplayLoadDay(day);
}
