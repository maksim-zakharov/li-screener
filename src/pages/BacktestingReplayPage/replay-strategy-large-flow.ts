// @ts-nocheck
/**
 * Стратегия «Large Flow»:
 * крупный объём ≥20k / окно склейки принтов → газ-confirm +3с → вход на экстремум бакета,
 * стоп от low/high 1с-свечи ±3п, RR 2.5.
 */

import { SCALPING_PRINT_AGGREGATE_MS } from '../Scalping/scalping-print-aggregate-ms';

/** Шаг пункта CNYRUB (совпадает с CNYRUB_POINT_SIZE в engine). */
const POINT = 0.0005;

/** Мин. объём бакета, лоты. */
export const LARGE_FLOW_MIN_LOTS = 20_000;
/** Окно агрегации крупной сделки, ms (= лента / size). */
export const LARGE_FLOW_AGGREGATE_MS = SCALPING_PRINT_AGGREGATE_MS;
/** Окно газ-confirm после удара, ms. */
export const LARGE_FLOW_CONFIRM_MS = 3_000;
/** Мин. ход с потоком за confirm, пункты. */
export const LARGE_FLOW_CONF_MIN_CLOSE_PTS = 2;
/** Макс. откат против потока за confirm, пункты. */
export const LARGE_FLOW_CONF_MAX_MAE_PTS = 2;
/** Запас стопа за экстремум 1с-свечи, пункты. */
export const LARGE_FLOW_STOP_PAD_PTS = 3;
/** R:R тейк / риск. */
export const LARGE_FLOW_RR = 2.5;
/** Пауза между входами, ms. */
export const LARGE_FLOW_DEBOUNCE_MS = 30_000;
/** ТФ свечи для стопа, sec. */
export const LARGE_FLOW_CANDLE_SEC = 1;

/** Состояние открытого бакета склейки принтов. */
export interface LargeFlowBucket {
  /** Начало бакета, ms */
  startMs: number;
  /** Сторона агрессора */
  side: 'buy' | 'sell';
  /** Суммарный объём */
  qty: number;
  /** Мин. цена */
  minPrice: number;
  /** Макс. цена */
  maxPrice: number;
  /** Число принтов */
  count: number;
  /** Время последней сделки в бакете */
  endMs: number;
}

/** Ожидание газ-confirm после крупного удара. */
export interface LargeFlowPending {
  /** Сторона удара / входа */
  side: 'buy' | 'sell';
  /** Цена входа = экстремум бакета */
  entryExt: number;
  /** Конец бакета, ms */
  hitEndMs: number;
  /** До какого времени копим путь confirm */
  confirmUntilMs: number;
  /** Low 1с-свечи удара */
  candleLow: number;
  /** High 1с-свечи удара */
  candleHigh: number;
  /** Объём удара */
  qty: number;
  /** Макс. ход с потоком, пункты */
  mfePts: number;
  /** Макс. откат против, пункты */
  maePts: number;
  /** Последняя цена в окне */
  lastPrice: number;
}

/** Свеча для стопа. */
export interface LargeFlowCandle {
  /** Open time, unix sec */
  timeSec: number;
  /** Open */
  o: number;
  /** High */
  h: number;
  /** Low */
  l: number;
  /** Close */
  c: number;
}

/** Состояние large-flow на движке. */
export interface LargeFlowState {
  /** Текущие бакеты key=`${start}|${side}` */
  buckets: Map<string, LargeFlowBucket>;
  /** Уже обработанные бакеты */
  fired: Set<string>;
  /** Pending confirm */
  pending: LargeFlowPending | null;
  /** Свечи 1с */
  candles: Map<number, LargeFlowCandle>;
  /** Последний вход, ms */
  lastEntryMs: number;
  /** Занято до (после выхода), ms */
  busyUntilMs: number;
}

/**
 * Пустое состояние large-flow.
 */
export function createLargeFlowState(): LargeFlowState {
  return {
    buckets: new Map(),
    fired: new Set(),
    pending: null,
    candles: new Map(),
    lastEntryMs: Number.NEGATIVE_INFINITY,
    busyUntilMs: Number.NEGATIVE_INFINITY,
  };
}

/**
 * Сброс large-flow.
 */
export function resetLargeFlowState(state: LargeFlowState): void {
  state.buckets.clear();
  state.fired.clear();
  state.pending = null;
  state.candles.clear();
  state.lastEntryMs = Number.NEGATIVE_INFINITY;
  state.busyUntilMs = Number.NEGATIVE_INFINITY;
}

/**
 * Open-time свечи для timeMs.
 */
export function largeFlowCandleTimeSec(timeMs: number): number {
  return Math.floor(timeMs / 1000 / LARGE_FLOW_CANDLE_SEC) * LARGE_FLOW_CANDLE_SEC;
}

/**
 * Обновляет 1с-свечу.
 */
export function updateLargeFlowCandle(
  state: LargeFlowState,
  timeMs: number,
  price: number,
): LargeFlowCandle {
  const timeSec = largeFlowCandleTimeSec(timeMs);
  const existing = state.candles.get(timeSec);
  if (!existing) {
    const c: LargeFlowCandle = { timeSec, o: price, h: price, l: price, c: price };
    state.candles.set(timeSec, c);
    return c;
  }
  existing.h = Math.max(existing.h, price);
  existing.l = Math.min(existing.l, price);
  existing.c = price;
  return existing;
}

/**
 * Свеча по timeMs (exact или ближайшая слева).
 */
export function largeFlowCandleAt(
  state: LargeFlowState,
  timeMs: number,
): LargeFlowCandle | null {
  const timeSec = largeFlowCandleTimeSec(timeMs);
  const exact = state.candles.get(timeSec);
  if (exact) return exact;
  let best: LargeFlowCandle | null = null;
  for (const c of state.candles.values()) {
    if (c.timeSec <= timeSec && (!best || c.timeSec > best.timeSec)) {
      best = c;
    }
  }
  return best;
}

/**
 * Ключ бакета.
 */
export function largeFlowBucketKey(startMs: number, side: 'buy' | 'sell'): string {
  return `${startMs}|${side}`;
}

/**
 * Добавляет принт в бакет.
 */
export function addToLargeFlowBucket(
  state: LargeFlowState,
  timeMs: number,
  price: number,
  volume: number,
  side: 'buy' | 'sell',
): LargeFlowBucket {
  const startMs =
    Math.floor(timeMs / LARGE_FLOW_AGGREGATE_MS) * LARGE_FLOW_AGGREGATE_MS;
  const key = largeFlowBucketKey(startMs, side);
  const existing = state.buckets.get(key);
  if (!existing) {
    const bucket: LargeFlowBucket = {
      startMs,
      side,
      qty: volume,
      minPrice: price,
      maxPrice: price,
      count: 1,
      endMs: timeMs,
    };
    state.buckets.set(key, bucket);
    return bucket;
  }
  existing.qty += volume;
  existing.count += 1;
  existing.endMs = Math.max(existing.endMs, timeMs);
  existing.minPrice = Math.min(existing.minPrice, price);
  existing.maxPrice = Math.max(existing.maxPrice, price);
  return existing;
}

/**
 * Финализирует закрытые бакеты → крупные удары.
 */
export function finalizeLargeFlowBuckets(
  state: LargeFlowState,
  timeMs: number,
): LargeFlowBucket[] {
  const ready: LargeFlowBucket[] = [];
  for (const [key, bucket] of state.buckets) {
    if (timeMs < bucket.startMs + LARGE_FLOW_AGGREGATE_MS) continue;
    state.buckets.delete(key);
    if (bucket.qty < LARGE_FLOW_MIN_LOTS) continue;
    if (state.fired.has(key)) continue;
    state.fired.add(key);
    ready.push(bucket);
  }
  return ready;
}

/**
 * Ход с потоком в пунктах (положительный = в сторону side).
 */
export function largeFlowWithFlowPts(
  side: 'buy' | 'sell',
  from: number,
  to: number,
): number {
  const raw = to - from;
  return (side === 'buy' ? raw : -raw) / POINT;
}

/**
 * Обновляет MFE/MAE pending по новой цене.
 */
export function updateLargeFlowPendingPath(pending: LargeFlowPending, price: number): void {
  const withFlow = largeFlowWithFlowPts(pending.side, pending.entryExt, price);
  if (withFlow > pending.mfePts) pending.mfePts = withFlow;
  const against = -withFlow;
  if (against > pending.maePts) pending.maePts = against;
  pending.lastPrice = price;
}

/**
 * Газ-confirm: close с потоком ≥2п и MAE ≤2п.
 */
export function isLargeFlowConfirmOk(pending: LargeFlowPending): boolean {
  const closePts = largeFlowWithFlowPts(pending.side, pending.entryExt, pending.lastPrice);
  return (
    closePts >= LARGE_FLOW_CONF_MIN_CLOSE_PTS && pending.maePts <= LARGE_FLOW_CONF_MAX_MAE_PTS
  );
}

/**
 * Считает стоп/тейк: long стоп под low свечи, short над high.
 */
export function calcLargeFlowStopTp(
  side: 'buy' | 'sell',
  entry: number,
  candleLow: number,
  candleHigh: number,
): { stop: number; tp: number; risk: number } | null {
  const pad = LARGE_FLOW_STOP_PAD_PTS * POINT;
  if (side === 'buy') {
    const stop = candleLow - pad;
    const risk = entry - stop;
    if (!(risk >= POINT)) return null;
    return { stop, tp: entry + LARGE_FLOW_RR * risk, risk };
  }
  const stop = candleHigh + pad;
  const risk = stop - entry;
  if (!(risk >= POINT)) return null;
  return { stop, tp: entry - LARGE_FLOW_RR * risk, risk };
}
