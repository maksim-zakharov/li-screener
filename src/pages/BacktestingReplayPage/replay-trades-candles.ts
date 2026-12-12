// @ts-nocheck
import type { ReplayTimelineEvent } from './replay-api';
import { replayEventTimeMs } from './replay-map';

/** Доступные ТФ графика реплея (шаг свечи, сек). */
export type ReplayChartTimeframeSec = 0.5 | 1 | 5 | 15 | 60 | 300 | 900 | 3600;

/** Пресеты ТФ: 0.5с / 1с / 5с / 15с / 1м / 5м / 15м / 1ч. */
export const REPLAY_CHART_TIMEFRAMES: readonly {
  /** Шаг свечи, сек */
  stepSec: ReplayChartTimeframeSec;
  /** Подпись кнопки */
  label: string;
}[] = [
  { stepSec: 0.5, label: '0.5с' },
  { stepSec: 1, label: '1с' },
  { stepSec: 5, label: '5с' },
  { stepSec: 15, label: '15с' },
  { stepSec: 60, label: '1м' },
  { stepSec: 300, label: '5м' },
  { stepSec: 900, label: '15м' },
  { stepSec: 3600, label: '1ч' },
];

/**
 * Бакет свечи (unix sec, может быть дробным для 0.5с) из event ms.
 * Считаем через stepMs, чтобы не ловить float-ошибки `* 0.5`.
 */
export function resolveReplayCandleBucketSec(timeMs: number, stepSec: number): number {
  const safeStep = stepSec > 0 && Number.isFinite(stepSec) ? stepSec : 1;
  const stepMs = Math.max(1, Math.round(safeStep * 1000));
  if (!(timeMs > 0) || !Number.isFinite(timeMs)) return 0;
  return (Math.floor(timeMs / stepMs) * stepMs) / 1000;
}

/** ТФ по умолчанию. */
export const REPLAY_CHART_DEFAULT_TIMEFRAME_SEC: ReplayChartTimeframeSec = 900;

/** Сколько свечей видно по умолчанию на графике (даже если загружена одна). */
export const REPLAY_CHART_DEFAULT_VISIBLE_BARS = 100;

/**
 * При seek назад пересобираем только хвост (префикс свечей оставляем).
 * 10 баров: на 1м ≈ 10 мин, на 15м ≈ 2.5 ч.
 */
export const REPLAY_CANDLE_SEEK_TAIL_BARS = 10;

/** Автоотступ справа от последней свечи (слоты шкалы). */
export const REPLAY_CHART_RIGHT_OFFSET_BARS = 20;

/** Свеча OHLCV для lightweight-charts. */
export interface ReplayTradeCandle {
  /** Unix sec */
  time: number;
  /** Open */
  open: number;
  /** High */
  high: number;
  /** Low */
  low: number;
  /** Close */
  close: number;
  /** Объём в лотах */
  volume: number;
}

/**
 * Подбирает шаг агрегации (сек) по длительности периода и числу сделок.
 * @deprecated для UI реплея — фиксированные ТФ {@link REPLAY_CHART_TIMEFRAMES}.
 */
export function resolveReplayCandleStepSec(spanMs: number, tradeCount: number): number {
  if (!(spanMs > 0) || tradeCount <= 1) return 1;
  const targetBars = Math.min(400, Math.max(40, tradeCount));
  const raw = Math.ceil(spanMs / 1000 / targetBars);
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  for (const step of steps) {
    if (step >= raw) return step;
  }
  return 3600;
}

/**
 * Строит OHLCV-свечи из trade-событий реплея.
 * @param untilMs — только сделки с t ≤ untilMs (для пошагового реплея); без лимита — все.
 */
export function buildReplayTradeCandles(
  events: readonly ReplayTimelineEvent[],
  stepSec: number = 1,
  untilMs?: number,
): ReplayTradeCandle[] {
  const cursor = createReplayCandleCursor(stepSec);
  return rebuildReplayCandleCursor(cursor, events, untilMs);
}

/** Курсор инкрементальной сборки свечей (без полного скана на каждый кадр). */
export interface ReplayCandleCursor {
  /** Шаг свечи, сек */
  stepSec: number;
  /** Свечи по bucket time */
  byBucket: Map<number, ReplayTradeCandle>;
  /** Отсортированный снимок для графика */
  candles: ReplayTradeCandle[];
  /** Индекс следующего события в буфере */
  nextEventIndex: number;
  /** Playhead, до которого применены сделки */
  untilMs: number;
  /** Якорь: первый элемент буфера (смена = prepend/reset) */
  anchorEvent: ReplayTimelineEvent | null;
  /** Длина буфера на момент последнего sync */
  eventsLen: number;
}

/**
 * Создаёт пустой курсор свечей.
 */
export function createReplayCandleCursor(stepSec: number = 1): ReplayCandleCursor {
  return {
    stepSec: stepSec > 0 ? stepSec : 1,
    byBucket: new Map(),
    candles: [],
    nextEventIndex: 0,
    untilMs: Number.NEGATIVE_INFINITY,
    anchorEvent: null,
    eventsLen: 0,
  };
}

/**
 * Полная пересборка курсора до untilMs (seek назад / смена ТФ / prepend).
 */
export function rebuildReplayCandleCursor(
  cursor: ReplayCandleCursor,
  events: readonly ReplayTimelineEvent[],
  untilMs?: number,
): ReplayTradeCandle[] {
  const safeStep = cursor.stepSec > 0 ? cursor.stepSec : 1;
  cursor.stepSec = safeStep;
  cursor.byBucket = new Map();
  cursor.nextEventIndex = 0;
  cursor.untilMs = Number.NEGATIVE_INFINITY;
  cursor.anchorEvent = events.length > 0 ? events[0] : null;
  cursor.eventsLen = events.length;
  return advanceReplayCandleCursor(cursor, events, untilMs);
}

/**
 * Дописывает свечи вперёд по playhead.
 * Seek назад в пределах хвоста — обрезаем {@link REPLAY_CANDLE_SEEK_TAIL_BARS} и догоняем;
 * глубже / смена ТФ / prepend — полный rebuild.
 */
export function syncReplayCandleCursor(
  cursor: ReplayCandleCursor,
  events: readonly ReplayTimelineEvent[],
  stepSec: number,
  untilMs?: number,
): ReplayTradeCandle[] {
  const safeStep = stepSec > 0 ? stepSec : 1;
  const hasUntil = untilMs != null && Number.isFinite(untilMs);
  const targetUntil = hasUntil ? (untilMs as number) : Number.POSITIVE_INFINITY;
  const anchor = events.length > 0 ? events[0] : null;
  const stepChanged = cursor.stepSec !== safeStep;
  const seekBack = targetUntil < cursor.untilMs;
  const bufferChanged = anchor !== cursor.anchorEvent || events.length !== cursor.eventsLen;

  if (stepChanged || bufferChanged) {
    cursor.stepSec = safeStep;
    return rebuildReplayCandleCursor(cursor, events, untilMs);
  }

  if (seekBack) {
    cursor.stepSec = safeStep;
    return rewindReplayCandleCursor(cursor, events, targetUntil);
  }

  cursor.eventsLen = events.length;
  return advanceReplayCandleCursor(cursor, events, untilMs);
}

/**
 * Seek назад: сохраняет префикс свечей, пересобирает хвост из событий.
 */
export function rewindReplayCandleCursor(
  cursor: ReplayCandleCursor,
  events: readonly ReplayTimelineEvent[],
  untilMs: number,
): ReplayTradeCandle[] {
  const safeStep = cursor.stepSec > 0 ? cursor.stepSec : 1;
  if (!(untilMs > 0) || !Number.isFinite(untilMs) || cursor.candles.length === 0) {
    return rebuildReplayCandleCursor(cursor, events, untilMs);
  }

  const targetBucket = resolveReplayCandleBucketSec(untilMs, safeStep);
  const cutoffBucket = targetBucket - (REPLAY_CANDLE_SEEK_TAIL_BARS - 1) * safeStep;
  const firstBucket = cursor.candles[0]?.time ?? 0;

  // Цель раньше префикса или хвост покрывает всё — проще полный rebuild.
  if (!(cutoffBucket > firstBucket)) {
    return rebuildReplayCandleCursor(cursor, events, untilMs);
  }

  for (const bucket of [...cursor.byBucket.keys()]) {
    if (bucket >= cutoffBucket) cursor.byBucket.delete(bucket);
  }
  cursor.candles = [...cursor.byBucket.values()].sort((a, b) => a.time - b.time);
  cursor.nextEventIndex = lowerBoundReplayTradeEventIndex(events, Math.round(cutoffBucket * 1000));
  cursor.untilMs = Math.round(cutoffBucket * 1000) - 1;
  cursor.eventsLen = events.length;
  cursor.anchorEvent = events.length > 0 ? events[0] : null;
  return advanceReplayCandleCursor(cursor, events, untilMs);
}

/**
 * Индекс первого события с t ≥ ms (для отката курсора свечей).
 */
function lowerBoundReplayTradeEventIndex(events: readonly ReplayTimelineEvent[], ms: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (replayEventTimeMs(events[mid]) < ms) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Применяет сделки с nextEventIndex пока t ≤ untilMs.
 */
export function advanceReplayCandleCursor(
  cursor: ReplayCandleCursor,
  events: readonly ReplayTimelineEvent[],
  untilMs?: number,
): ReplayTradeCandle[] {
  const safeStep = cursor.stepSec > 0 ? cursor.stepSec : 1;
  const hasUntil = untilMs != null && Number.isFinite(untilMs);
  const limitMs = hasUntil ? (untilMs as number) : Number.POSITIVE_INFINITY;
  let dirty = false;

  while (cursor.nextEventIndex < events.length) {
    const event = events[cursor.nextEventIndex];
    const ms = replayEventTimeMs(event);
    if (!(ms > 0) || ms > limitMs) break;
    cursor.nextEventIndex += 1;
    if (!event.trade) continue;
    const price = Number(event.trade.price);
    const qty = Number(event.trade.qty);
    if (!(price > 0) || !Number.isFinite(qty) || qty <= 0) continue;
    const bucket = resolveReplayCandleBucketSec(ms, safeStep);
    const existing = cursor.byBucket.get(bucket);
    if (!existing) {
      cursor.byBucket.set(bucket, {
        time: bucket,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: qty,
      });
    } else {
      existing.high = Math.max(existing.high, price);
      existing.low = Math.min(existing.low, price);
      existing.close = price;
      existing.volume += qty;
    }
    dirty = true;
  }

  cursor.untilMs = limitMs;
  if (dirty || cursor.candles.length !== cursor.byBucket.size) {
    cursor.candles = [...cursor.byBucket.values()].sort((a, b) => a.time - b.time);
  }
  return cursor.candles;
}
