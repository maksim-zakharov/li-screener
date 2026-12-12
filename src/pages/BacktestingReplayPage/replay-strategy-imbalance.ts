// @ts-nocheck
/**
 * Стратегия «Imbalance»:
 * крупный объём ≥20k / окно склейки принтов → свеча имбаланса →
 * зона расширяется по новым H/L, пока свеча не закроется за пределами →
 * close > high → long, close < low → short.
 * Стоп за зоной; тейк — ближайший круглый уровень (шаг 0.05).
 * В позиции: новый breakout по тренду → trail стопа; против → FLIP
 * (пресет Imbalance RR≤4: без FLIP, вход только при RR ≤ IMBALANCE_MAX_RR).
 */

import { SCALPING_PRINT_AGGREGATE_MS } from '../Scalping/scalping-print-aggregate-ms';

/** Шаг пункта CNYRUB. */
const POINT = 0.0005;

/** Мин. объём бакета, лоты. */
export const IMBALANCE_MIN_LOTS = 20_000;
/** Окно агрегации, ms (= лента / size). */
export const IMBALANCE_AGGREGATE_MS = SCALPING_PRINT_AGGREGATE_MS;
/** ТФ свечи имбаланса, sec. */
export const IMBALANCE_CANDLE_SEC = 5;
/** Макс. свечей ожидания breakout. */
export const IMBALANCE_MAX_BARS = 24;
/** Запас стопа за край зоны, пункты. */
export const IMBALANCE_STOP_PAD_PTS = 3;
/** Шаг круглых уровней тейка (12.00 / 12.05 / 12.10 …). */
export const IMBALANCE_ROUND_STEP = 0.05;
/** Мин. дистанция до тейка, пункты (иначе следующий круглый). */
export const IMBALANCE_MIN_TP_PTS = 1;
/** Пауза между входами, ms. */
export const IMBALANCE_DEBOUNCE_MS = 30_000;
/**
 * Макс. RR (reward/risk) для пресета Imbalance RR≤4.
 * Отсекает входы с далёким круглым TP относительно стопа.
 */
export const IMBALANCE_MAX_RR = 4;

/** Бакет склейки принтов. */
export interface ImbalanceBucket {
  /** Начало, ms */
  startMs: number;
  /** Сторона удара */
  side: 'buy' | 'sell';
  /** Объём */
  qty: number;
  /** Мин. цена */
  minPrice: number;
  /** Макс. цена */
  maxPrice: number;
  /** Число принтов */
  count: number;
  /** Конец бакета, ms */
  endMs: number;
}

/** Свеча 5с. */
export interface ImbalanceCandle {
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

/** Исход зоны. */
export type ImbalanceZoneOutcome = 'open' | 'long' | 'short';

/** Зона имбаланса для графика / UI. */
export interface ImbalanceZone {
  /** Id */
  id: string;
  /** Open-time первой свечи имбаланса, sec */
  timeFromSec: number;
  /** Open-time свечи выхода (или последней при open), sec */
  timeToSec: number;
  /** High зоны (расширенный) */
  high: number;
  /** Low зоны */
  low: number;
  /** Исход */
  outcome: ImbalanceZoneOutcome;
  /** Объём удара */
  hitQty: number;
  /** Сторона исходного удара */
  hitSide: 'buy' | 'sell';
}

/** Активный pending: ждём close за зоной. */
export interface ImbalancePending {
  /** Id зоны */
  zoneId: string;
  /** Open-time импульса, sec */
  impulseTimeSec: number;
  /** Текущий high зоны */
  zoneHigh: number;
  /** Текущий low зоны */
  zoneLow: number;
  /** Сколько закрытых свечей после импульса */
  barsAfterImpulse: number;
  /** Объём удара */
  hitQty: number;
  /** Сторона удара */
  hitSide: 'buy' | 'sell';
  /** Конец удара, ms */
  hitEndMs: number;
}

/** Сигнал входа. */
export interface ImbalanceBreakoutSignal {
  /** long/short */
  side: 'buy' | 'sell';
  /** Цена входа = close */
  entry: number;
  /** Время закрытия breakout-свечи, ms */
  entryMs: number;
  /** Стоп */
  stop: number;
  /** Тейк */
  tp: number;
  /** Id зоны */
  zoneId: string;
}

/** Состояние стратегии. */
export interface ImbalanceState {
  /** Бакеты */
  buckets: Map<string, ImbalanceBucket>;
  /** Уже обработанные бакеты */
  fired: Set<string>;
  /** Свечи */
  candles: Map<number, ImbalanceCandle>;
  /** Open-time текущей свечи */
  openCandleSec: number | null;
  /** Активный pending (одна зона) */
  pending: ImbalancePending | null;
  /** Закрытые и открытая зоны (для графика) */
  zones: ImbalanceZone[];
  /** Последний вход, ms */
  lastEntryMs: number;
  /** Занято до, ms */
  busyUntilMs: number;
  /** Счётчик id */
  seq: number;
}

/**
 * Пустое состояние.
 */
export function createImbalanceState(): ImbalanceState {
  return {
    buckets: new Map(),
    fired: new Set(),
    candles: new Map(),
    openCandleSec: null,
    pending: null,
    zones: [],
    lastEntryMs: Number.NEGATIVE_INFINITY,
    busyUntilMs: Number.NEGATIVE_INFINITY,
    seq: 0,
  };
}

/**
 * Сброс.
 */
export function resetImbalanceState(state: ImbalanceState): void {
  state.buckets.clear();
  state.fired.clear();
  state.candles.clear();
  state.openCandleSec = null;
  state.pending = null;
  state.zones = [];
  state.lastEntryMs = Number.NEGATIVE_INFINITY;
  state.busyUntilMs = Number.NEGATIVE_INFINITY;
  state.seq = 0;
}

/**
 * Open-time свечи.
 */
export function imbalanceCandleTimeSec(timeMs: number): number {
  return Math.floor(timeMs / 1000 / IMBALANCE_CANDLE_SEC) * IMBALANCE_CANDLE_SEC;
}

/**
 * Обновляет свечу.
 */
export function updateImbalanceCandle(
  state: ImbalanceState,
  timeMs: number,
  price: number,
): ImbalanceCandle {
  const timeSec = imbalanceCandleTimeSec(timeMs);
  const existing = state.candles.get(timeSec);
  if (!existing) {
    const c: ImbalanceCandle = { timeSec, o: price, h: price, l: price, c: price };
    state.candles.set(timeSec, c);
    return c;
  }
  existing.h = Math.max(existing.h, price);
  existing.l = Math.min(existing.l, price);
  existing.c = price;
  return existing;
}

/**
 * Ключ бакета.
 */
export function imbalanceBucketKey(startMs: number, side: 'buy' | 'sell'): string {
  return `${startMs}|${side}`;
}

/**
 * Добавляет принт в бакет.
 */
export function addToImbalanceBucket(
  state: ImbalanceState,
  timeMs: number,
  price: number,
  volume: number,
  side: 'buy' | 'sell',
): ImbalanceBucket {
  const startMs =
    Math.floor(timeMs / IMBALANCE_AGGREGATE_MS) * IMBALANCE_AGGREGATE_MS;
  const key = imbalanceBucketKey(startMs, side);
  const existing = state.buckets.get(key);
  if (!existing) {
    const bucket: ImbalanceBucket = {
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
export function finalizeImbalanceBuckets(
  state: ImbalanceState,
  timeMs: number,
): ImbalanceBucket[] {
  const ready: ImbalanceBucket[] = [];
  for (const [key, bucket] of state.buckets) {
    if (timeMs < bucket.startMs + IMBALANCE_AGGREGATE_MS) continue;
    state.buckets.delete(key);
    if (bucket.qty < IMBALANCE_MIN_LOTS) continue;
    if (state.fired.has(key)) continue;
    state.fired.add(key);
    ready.push(bucket);
  }
  return ready;
}

/**
 * Ставит pending-зону после крупного удара.
 */
export function armImbalancePending(
  state: ImbalanceState,
  bucket: ImbalanceBucket,
): ImbalancePending | null {
  if (state.pending) return null;
  const impulseTimeSec = imbalanceCandleTimeSec(bucket.endMs);
  const candle = state.candles.get(impulseTimeSec);
  const zoneHigh = candle?.h ?? bucket.maxPrice;
  const zoneLow = candle?.l ?? bucket.minPrice;
  if (!(zoneHigh > zoneLow)) return null;

  state.seq += 1;
  const zoneId = `imb-${state.seq}`;
  const pending: ImbalancePending = {
    zoneId,
    impulseTimeSec,
    zoneHigh,
    zoneLow,
    barsAfterImpulse: 0,
    hitQty: bucket.qty,
    hitSide: bucket.side,
    hitEndMs: bucket.endMs,
  };
  state.pending = pending;
  upsertOpenZone(state, pending);
  return pending;
}

/**
 * Обновляет/создаёт open-зону в списке.
 */
function upsertOpenZone(state: ImbalanceState, pending: ImbalancePending): void {
  const timeToSec =
    pending.barsAfterImpulse > 0
      ? pending.impulseTimeSec + pending.barsAfterImpulse * IMBALANCE_CANDLE_SEC
      : pending.impulseTimeSec;
  const existing = state.zones.find((z) => z.id === pending.zoneId);
  if (existing) {
    existing.timeToSec = timeToSec;
    existing.high = pending.zoneHigh;
    existing.low = pending.zoneLow;
    existing.outcome = 'open';
    return;
  }
  state.zones.push({
    id: pending.zoneId,
    timeFromSec: pending.impulseTimeSec,
    timeToSec,
    high: pending.zoneHigh,
    low: pending.zoneLow,
    outcome: 'open',
    hitQty: pending.hitQty,
    hitSide: pending.hitSide,
  });
}

/**
 * Ближайший круглый уровень строго в сторону прибыли.
 * Buy → вверх, sell → вниз; если entry уже на уровне — следующий.
 */
export function nearestImbalanceRoundTp(
  side: 'buy' | 'sell',
  entry: number,
  step: number = IMBALANCE_ROUND_STEP,
): number | null {
  if (!(step > 0) || !(entry > 0)) return null;
  const eps = 1e-9;
  if (side === 'buy') {
    let tp = (Math.floor(entry / step + eps) + 1) * step;
    if (tp <= entry + eps) tp += step;
    return Math.round(tp * 1e10) / 1e10;
  }
  let tp = (Math.ceil(entry / step - eps) - 1) * step;
  if (tp >= entry - eps) tp -= step;
  return Math.round(tp * 1e10) / 1e10;
}

/**
 * Стоп за зоной; тейк — ближайший круглый уровень в сторону сделки.
 */
export function calcImbalanceStopTp(
  side: 'buy' | 'sell',
  entry: number,
  zoneLow: number,
  zoneHigh: number,
): { stop: number; tp: number; risk: number } | null {
  const pad = IMBALANCE_STOP_PAD_PTS * POINT;
  const minReward = IMBALANCE_MIN_TP_PTS * POINT;
  let stop: number;
  let risk: number;
  if (side === 'buy') {
    stop = zoneLow - pad;
    risk = entry - stop;
  } else {
    stop = zoneHigh + pad;
    risk = stop - entry;
  }
  if (!(risk >= POINT)) return null;

  let tp = nearestImbalanceRoundTp(side, entry);
  if (tp == null) return null;

  if (side === 'buy') {
    while (tp - entry < minReward - 1e-12) {
      tp = Math.round((tp + IMBALANCE_ROUND_STEP) * 1e10) / 1e10;
    }
    if (!(tp - entry >= POINT)) return null;
  } else {
    while (entry - tp < minReward - 1e-12) {
      tp = Math.round((tp - IMBALANCE_ROUND_STEP) * 1e10) / 1e10;
    }
    if (!(entry - tp >= POINT)) return null;
  }
  return { stop, tp, risk };
}

/**
 * RR = |tp − entry| / risk. null если риск некорректен.
 */
export function calcImbalanceRr(
  side: 'buy' | 'sell',
  entry: number,
  stop: number,
  tp: number,
): number | null {
  const risk = side === 'buy' ? entry - stop : stop - entry;
  if (!(risk >= POINT)) return null;
  const reward = side === 'buy' ? tp - entry : entry - tp;
  if (!(reward >= POINT)) return null;
  return reward / risk;
}

/**
 * Обрабатывает закрытие свечи closedSec.
 */
export function onImbalanceCandleClosed(
  state: ImbalanceState,
  closedSec: number,
): ImbalanceBreakoutSignal | null {
  const pending = state.pending;
  if (!pending) return null;

  const closed = state.candles.get(closedSec);
  if (!closed) return null;

  // Импульс ещё не закрыт — только фиксируем H/L импульса
  if (closedSec < pending.impulseTimeSec) return null;
  if (closedSec === pending.impulseTimeSec) {
    pending.zoneHigh = Math.max(pending.zoneHigh, closed.h);
    pending.zoneLow = Math.min(pending.zoneLow, closed.l);
    upsertOpenZone(state, pending);
    return null;
  }

  pending.barsAfterImpulse += 1;
  if (pending.barsAfterImpulse > IMBALANCE_MAX_BARS) {
    // таймаут — убираем open-зону
    state.zones = state.zones.filter((z) => z.id !== pending.zoneId);
    state.pending = null;
    return null;
  }

  // Сначала close за пределами текущей зоны
  if (closed.c > pending.zoneHigh) {
    return finalizeBreakout(state, pending, closed, closedSec, 'buy');
  }
  if (closed.c < pending.zoneLow) {
    return finalizeBreakout(state, pending, closed, closedSec, 'sell');
  }

  // Иначе расширяем зону
  if (closed.h > pending.zoneHigh) pending.zoneHigh = closed.h;
  if (closed.l < pending.zoneLow) pending.zoneLow = closed.l;
  upsertOpenZone(state, pending);
  return null;
}

/**
 * Фиксирует breakout-зону и возвращает сигнал.
 */
function finalizeBreakout(
  state: ImbalanceState,
  pending: ImbalancePending,
  closed: ImbalanceCandle,
  closedSec: number,
  side: 'buy' | 'sell',
): ImbalanceBreakoutSignal | null {
  const levels = calcImbalanceStopTp(side, closed.c, pending.zoneLow, pending.zoneHigh);
  if (!levels) {
    state.zones = state.zones.filter((z) => z.id !== pending.zoneId);
    state.pending = null;
    return null;
  }

  const zone = state.zones.find((z) => z.id === pending.zoneId);
  if (zone) {
    zone.timeToSec = closedSec;
    zone.high = pending.zoneHigh;
    zone.low = pending.zoneLow;
    zone.outcome = side === 'buy' ? 'long' : 'short';
  }

  const entryMs = (closedSec + IMBALANCE_CANDLE_SEC) * 1000 - 1;
  state.pending = null;
  return {
    side,
    entry: closed.c,
    entryMs,
    stop: levels.stop,
    tp: levels.tp,
    zoneId: pending.zoneId,
  };
}

/**
 * Переход на новую свечу → закрываем предыдущие.
 */
export function processImbalanceCandleTransition(
  state: ImbalanceState,
  timeMs: number,
): ImbalanceBreakoutSignal | null {
  const curSec = imbalanceCandleTimeSec(timeMs);
  if (state.openCandleSec == null) {
    state.openCandleSec = curSec;
    return null;
  }
  if (curSec <= state.openCandleSec) return null;

  let signal: ImbalanceBreakoutSignal | null = null;
  for (let sec = state.openCandleSec; sec < curSec; sec += IMBALANCE_CANDLE_SEC) {
    const next = onImbalanceCandleClosed(state, sec);
    if (next) signal = next;
  }
  state.openCandleSec = curSec;

  // open-зона тянется до текущей (в т.ч. формирующейся) свечи
  if (state.pending) {
    const pending = state.pending;
    const timeToSec = state.openCandleSec ?? pending.impulseTimeSec;
    const existing = state.zones.find((z) => z.id === pending.zoneId);
    if (existing) {
      existing.timeToSec = Math.max(existing.timeToSec, timeToSec);
      existing.high = pending.zoneHigh;
      existing.low = pending.zoneLow;
      existing.outcome = 'open';
    } else {
      upsertOpenZone(state, pending);
    }
  }
  return signal;
}

/**
 * Зоны для графика (копия).
 */
export function listImbalanceZones(state: ImbalanceState): readonly ImbalanceZone[] {
  return state.zones.map((z) => ({ ...z }));
}

/**
 * Маппинг зон → боксы для LWC-плагина.
 */
export function mapImbalanceZonesToBoxes(
  zones: readonly ImbalanceZone[],
): readonly {
  timeFromSec: number;
  timeToSec: number;
  barSec: number;
  high: number;
  low: number;
  outcome: ImbalanceZoneOutcome;
}[] {
  return zones.map((z) => ({
    timeFromSec: z.timeFromSec,
    timeToSec: z.timeToSec,
    barSec: IMBALANCE_CANDLE_SEC,
    high: z.high,
    low: z.low,
    outcome: z.outcome,
  }));
}
