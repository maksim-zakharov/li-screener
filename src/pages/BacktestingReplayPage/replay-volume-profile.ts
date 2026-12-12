// @ts-nocheck
import type { ReplayTimelineEvent } from './replay-api';
import { replayEventTimeMs } from './replay-map';

/** Сделка для профиля объёма. */
export interface ReplayVolumeProfileTrade {
  /** Время, ms */
  timeMs: number;
  /** Цена */
  price: number;
  /** Объём */
  qty: number;
  /** Сторона */
  side: 'buy' | 'sell';
}

/** Диапазон профиля на графике (время в unix sec). */
export interface VolumeProfileRegion {
  /** Левая граница (время свечи на графике), sec */
  timeFromSec: number;
  /** Правая граница (время свечи на графике), sec */
  timeToSec: number;
  /**
   * Exclusive-конец для сделок, sec (обычно timeToSec + step свечи).
   * Нужен, чтобы включать все сделки последней свечи, не ломая timeToCoordinate.
   */
  tradeToSec?: number;
  /** Нижняя цена */
  priceFrom: number;
  /** Верхняя цена */
  priceTo: number;
}

/** Бин профиля по цене. */
export interface VolumeProfileBin {
  /** Цена уровня (тик) */
  price: number;
  /** Покупки */
  buyQty: number;
  /** Продажи */
  sellQty: number;
  /** Сумма */
  totalQty: number;
}

/**
 * Достаёт сделки с ценой/стороной для профиля объёма.
 */
export function collectReplayVolumeProfileTrades(
  events: readonly ReplayTimelineEvent[],
): ReplayVolumeProfileTrade[] {
  const out: ReplayVolumeProfileTrade[] = [];
  for (const event of events) {
    if (event.kind !== 'trade' || !event.trade) continue;
    const timeMs = replayEventTimeMs(event);
    const price = Number(event.trade.price);
    const qty = Number(event.trade.qty);
    if (!(timeMs > 0) || !(price > 0) || !Number.isFinite(qty) || !(qty > 0)) continue;
    const sideRaw = String(event.trade.side ?? '').toLowerCase();
    const side = sideRaw === 'sell' || sideRaw === 'ask' || sideRaw === 's' ? 'sell' : 'buy';
    out.push({ timeMs, price, qty, side });
  }
  return out;
}

/**
 * Шаг свечи по соседним барам, sec.
 */
export function resolveVolumeProfileCandleStepSec(
  candles: readonly { time: number }[],
  fallbackSec = 60,
): number {
  if (candles.length >= 2) {
    const last = candles[candles.length - 1];
    const prev = candles[candles.length - 2];
    if (last && prev) {
      const step = last.time - prev.time;
      if (step > 0) return step;
    }
  }
  return fallbackSec > 0 ? fallbackSec : 60;
}

/**
 * Время (sec) по logical-индексу: внутри ряда — интерполяция, за краями — экстраполяция.
 * Нужно, чтобы рамку профиля можно было тянуть правее последней свечи.
 */
export function volumeProfileLogicalToTimeSec(
  candles: readonly { time: number }[],
  logical: number,
  stepSec?: number,
): number | null {
  if (candles.length === 0 || !Number.isFinite(logical)) return null;
  const step = stepSec != null && stepSec > 0 ? stepSec : resolveVolumeProfileCandleStepSec(candles);
  const lastIdx = candles.length - 1;
  if (logical <= 0) {
    return candles[0].time + logical * step;
  }
  if (logical >= lastIdx) {
    return candles[lastIdx].time + (logical - lastIdx) * step;
  }
  const i0 = Math.floor(logical);
  const i1 = Math.min(lastIdx, i0 + 1);
  const t0 = candles[i0].time;
  const t1 = candles[i1].time;
  const frac = logical - i0;
  return t0 + (t1 - t0) * frac;
}

/**
 * Logical-индекс по времени (sec), с экстраполяцией за края ряда свечей.
 */
export function volumeProfileTimeSecToLogical(
  candles: readonly { time: number }[],
  timeSec: number,
  stepSec?: number,
): number | null {
  if (candles.length === 0 || !Number.isFinite(timeSec)) return null;
  const step = stepSec != null && stepSec > 0 ? stepSec : resolveVolumeProfileCandleStepSec(candles);
  const first = candles[0].time;
  const lastIdx = candles.length - 1;
  const last = candles[lastIdx].time;
  if (timeSec <= first) {
    return (timeSec - first) / step;
  }
  if (timeSec >= last) {
    return lastIdx + (timeSec - last) / step;
  }
  // Бинарный поиск интервала.
  let lo = 0;
  let hi = lastIdx;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= timeSec) lo = mid;
    else hi = mid;
  }
  const t0 = candles[lo].time;
  const t1 = candles[hi].time;
  if (!(t1 > t0)) return lo;
  return lo + (timeSec - t0) / (t1 - t0);
}

/**
 * Нормализует регион (timeFrom ≤ timeTo, priceFrom ≤ priceTo).
 */
export function normalizeVolumeProfileRegion(region: VolumeProfileRegion): VolumeProfileRegion {
  const timeFromSec = Math.min(region.timeFromSec, region.timeToSec);
  const timeToSec = Math.max(region.timeFromSec, region.timeToSec);
  const tradeToSec =
    region.tradeToSec != null && Number.isFinite(region.tradeToSec)
      ? Math.max(timeToSec, region.tradeToSec)
      : undefined;
  return {
    timeFromSec,
    timeToSec,
    ...(tradeToSec != null ? { tradeToSec } : {}),
    priceFrom: Math.min(region.priceFrom, region.priceTo),
    priceTo: Math.max(region.priceFrom, region.priceTo),
  };
}

/**
 * Регион профиля по последним N свечам (время + high/low с паддингом).
 */
export function createVolumeProfileRegionFromLastCandles(
  candles: readonly { time: number; high: number; low: number }[],
  options?: {
    /** Число свечей справа (по умолчанию 4) */
    barCount?: number;
    /** Шаг свечи, sec (иначе из разницы последних) */
    stepSec?: number;
    /** Паддинг цены в тиках */
    pricePadTicks?: number;
    /** Шаг цены */
    tick?: number;
  },
): VolumeProfileRegion | null {
  if (candles.length === 0) return null;
  const barCount = Math.max(1, Math.min(options?.barCount ?? 4, candles.length));
  const slice = candles.slice(-barCount);
  const first = slice[0];
  const last = slice[slice.length - 1];
  if (!first || !last) return null;

  let stepSec = options?.stepSec ?? 0;
  if (!(stepSec > 0) && candles.length >= 2) {
    const prev = candles[candles.length - 2];
    if (prev) stepSec = Math.max(1, last.time - prev.time);
  }
  if (!(stepSec > 0)) stepSec = 60;

  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const candle of slice) {
    if (Number.isFinite(candle.low)) low = Math.min(low, candle.low);
    if (Number.isFinite(candle.high)) high = Math.max(high, candle.high);
  }
  if (!(low < Number.POSITIVE_INFINITY) || !(high > Number.NEGATIVE_INFINITY)) return null;

  const tick = options?.tick != null && options.tick > 0 ? options.tick : 1;
  const pad = Math.max(tick, (options?.pricePadTicks ?? 2) * tick);

  return normalizeVolumeProfileRegion({
    timeFromSec: first.time,
    // Правый край = конец последней свечи (можно тянуть дальше в пустоту).
    timeToSec: last.time + stepSec,
    priceFrom: low - pad,
    priceTo: high + pad,
  });
}

/**
 * Дефолтный регион вокруг клика (~20% видимого времени, ~35% видимой цены).
 */
export function createDefaultVolumeProfileRegion(options: {
  /** Время клика, sec */
  clickTimeSec: number;
  /** Цена клика */
  clickPrice: number;
  /** Видимый диапазон времени, sec */
  visibleTimeFromSec: number;
  /** Видимый диапазон времени, sec */
  visibleTimeToSec: number;
  /** Видимая нижняя цена */
  visiblePriceFrom: number;
  /** Видимая верхняя цена */
  visiblePriceTo: number;
  /** Мин. шаг цены */
  tick: number;
}): VolumeProfileRegion {
  const tSpan = Math.max(1, options.visibleTimeToSec - options.visibleTimeFromSec);
  const pLo = Math.min(options.visiblePriceFrom, options.visiblePriceTo);
  const pHi = Math.max(options.visiblePriceFrom, options.visiblePriceTo);
  const pSpan = Math.max(options.tick > 0 ? options.tick * 10 : 1, pHi - pLo);
  const halfT = Math.max(30, tSpan * 0.1);
  const halfP = Math.max(options.tick > 0 ? options.tick * 5 : 0.01, pSpan * 0.175);
  return normalizeVolumeProfileRegion({
    timeFromSec: options.clickTimeSec - halfT,
    timeToSec: options.clickTimeSec + halfT,
    priceFrom: options.clickPrice - halfP,
    priceTo: options.clickPrice + halfP,
  });
}

/**
 * Агрегирует сделки в горизонтальные бины buy/sell по тику цены.
 * Сделки ожидаются отсортированными по timeMs (как в loadedEvents).
 */
export function buildVolumeProfileBins(
  trades: readonly ReplayVolumeProfileTrade[],
  region: VolumeProfileRegion,
  tick: number,
): VolumeProfileBin[] {
  const safe = normalizeVolumeProfileRegion(region);
  const timeFromMs = safe.timeFromSec * 1000;
  const timeToMs =
    (safe.tradeToSec != null && safe.tradeToSec > safe.timeToSec
      ? safe.tradeToSec
      : safe.timeToSec) * 1000;
  const safeTick = tick > 0 && Number.isFinite(tick) ? tick : 1;
  const bins = new Map<number, VolumeProfileBin>();

  // Бинарный поиск начала диапазона по времени.
  let lo = 0;
  let hi = trades.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (trades[mid].timeMs < timeFromMs) lo = mid + 1;
    else hi = mid;
  }

  for (let i = lo; i < trades.length; i += 1) {
    const trade = trades[i];
    if (trade.timeMs >= timeToMs) break;
    if (trade.price < safe.priceFrom || trade.price > safe.priceTo) continue;
    const key = Math.round(trade.price / safeTick) * safeTick;
    const price = Number(key.toFixed(10));
    let bin = bins.get(price);
    if (!bin) {
      bin = { price, buyQty: 0, sellQty: 0, totalQty: 0 };
      bins.set(price, bin);
    }
    if (trade.side === 'buy') bin.buyQty += trade.qty;
    else bin.sellQty += trade.qty;
    bin.totalQty += trade.qty;
  }

  return [...bins.values()].sort((a, b) => a.price - b.price);
}
