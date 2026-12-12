// @ts-nocheck
import type { ReplayBookLevel, ReplayTimelineEvent } from './replay-api';
import { replayEventTimeMs } from './replay-map';

/**
 * Мин. шаг между снимками стакана при загрузке дня.
 * Полный день SI ≈ 700k+ снимков с JSON — браузер/прокси не дотягивают до вечера.
 * Seek/playhead по-прежнему догружает плотное окно.
 */
export const REPLAY_ORDERBOOK_DAY_MIN_GAP_MS = 1_000;

/** Сколько уровней стакана оставляем в day-buffer (BBO + запас). */
export const REPLAY_ORDERBOOK_DAY_MAX_LEVELS = 10;

/**
 * Обрезает bids/asks до maxLevels (уже отсортированные с сервера не гарантируем).
 */
export function trimReplayOrderbookEventDepth(
  event: ReplayTimelineEvent,
  maxLevels: number = REPLAY_ORDERBOOK_DAY_MAX_LEVELS,
): ReplayTimelineEvent {
  if (!event.orderbook || !(maxLevels > 0)) return event;
  const bids = Array.isArray(event.orderbook.bids)
    ? (event.orderbook.bids as ReplayBookLevel[]).slice(0, maxLevels)
    : event.orderbook.bids;
  const asks = Array.isArray(event.orderbook.asks)
    ? (event.orderbook.asks as ReplayBookLevel[]).slice(0, maxLevels)
    : event.orderbook.asks;
  return {
    ...event,
    orderbook: {
      ...event.orderbook,
      bids,
      asks,
      depth: Math.min(event.orderbook.depth ?? maxLevels, maxLevels),
    },
  };
}

/** Результат прореживания страницы стаканов. */
export interface ThinnedOrderbooksAppend {
  /** Полный накопленный ASC */
  events: ReplayTimelineEvent[];
  /** Дельта для integrateEvents (новые + замены в бакете) */
  delta: ReplayTimelineEvent[];
}

/**
 * Прореживает ASC-страницу стаканов относительно уже накопленного хвоста.
 * В каждом окне minGapMs оставляем самый свежий снимок.
 */
export function appendThinnedOrderbooks(
  existing: readonly ReplayTimelineEvent[],
  page: readonly ReplayTimelineEvent[],
  minGapMs: number = REPLAY_ORDERBOOK_DAY_MIN_GAP_MS,
): ReplayTimelineEvent[] {
  return appendThinnedOrderbooksWithDelta(existing, page, minGapMs).events;
}

/**
 * Как {@link appendThinnedOrderbooks}, плюс delta для плеера.
 */
export function appendThinnedOrderbooksWithDelta(
  existing: readonly ReplayTimelineEvent[],
  page: readonly ReplayTimelineEvent[],
  minGapMs: number = REPLAY_ORDERBOOK_DAY_MIN_GAP_MS,
): ThinnedOrderbooksAppend {
  if (!page.length) {
    return { events: existing.map((event) => event), delta: [] };
  }
  const out = existing.map((event) => event);
  const delta: ReplayTimelineEvent[] = [];
  // Граница бакета — время первого снимка в окне (не last replace), иначе gap сжимается.
  let bucketStartMs =
    out.length > 0 ? replayEventTimeMs(out[out.length - 1]) : Number.NEGATIVE_INFINITY;

  for (const raw of page) {
    const event = trimReplayOrderbookEventDepth(raw);
    const ms = replayEventTimeMs(event);
    if (!(ms > 0)) continue;
    if (out.length === 0 || ms - bucketStartMs >= minGapMs) {
      out.push(event);
      bucketStartMs = ms;
      delta.push(event);
      continue;
    }
    // Тот же бакет — заменяем более свежим.
    out[out.length - 1] = event;
    if (delta.length > 0 && replayEventTimeMs(delta[delta.length - 1]) >= bucketStartMs) {
      delta[delta.length - 1] = event;
    } else {
      delta.push(event);
    }
  }
  return { events: out, delta };
}
