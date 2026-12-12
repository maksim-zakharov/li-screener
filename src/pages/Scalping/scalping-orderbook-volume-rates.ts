// @ts-nocheck
import type {
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
} from './scalping-orderbook-types';

/**
 * Высота шапки над лентой сделок, px.
 * 4 + 16 (TV) + 4 + 16 (×N) + 4.
 * Строки «Ср. объём/с» / «Объём/с» временно скрыты.
 */
export const SCALPING_ORDERBOOK_TAPE_METRICS_H = 44;

/** Период среднего объёма/с по умолчанию, сек. */
export const SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC = 10;

/** Окно «объём в секунду», мс. */
export const SCALPING_ORDERBOOK_VOLUME_PER_SEC_MS = 1_000;

/** Единица объёма для метрик (как на ленте). */
export type ScalpingOrderbookVolumeRateUnit = 'lots' | 'notional';

/** Формат числа метрик. */
export type ScalpingOrderbookVolumeRateFormat = 'compact' | 'exact';

/** Метрики объёма ленты. */
export interface ScalpingOrderbookVolumeRates {
  /** Объём за последнюю секунду (лоты или нотионал) */
  volumePerSec: number;
  /** Средний объём в секунду за окно avgWindowSec */
  avgVolumePerSec: number;
  /** Окно среднего, сек */
  avgWindowSec: number;
}

/**
 * Нормализует период среднего объёма (сек), ≥ 1.
 */
export function normalizeScalpingOrderbookAvgVolumeWindowSec(
  raw: unknown,
  fallback: number = SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC,
): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(3_600, Math.floor(n));
}

/**
 * Сумма объёма событий в интервале [nowMs − windowMs, nowMs].
 * Обход с конца (события ASC) — O(число в окне).
 */
export function sumScalpingOrderbookVolumeInWindow(params: {
  /** Времена, мс (ASC) */
  times: readonly number[];
  /** Объёмы в тех же индексах */
  qtys: readonly number[];
  /** Сейчас, мс */
  nowMs: number;
  /** Длина окна, мс */
  windowMs: number;
}): number {
  const { times, qtys, nowMs, windowMs } = params;
  if (!(nowMs > 0) || !(windowMs > 0) || times.length === 0) return 0;
  const fromInclusive = nowMs - windowMs;
  let sum = 0;
  for (let i = times.length - 1; i >= 0; i--) {
    const t = times[i]!;
    if (!(t > 0) || t > nowMs) continue;
    if (t < fromInclusive) break;
    const qty = qtys[i]!;
    if (Number.isFinite(qty) && qty > 0) sum += qty;
  }
  return sum;
}

function tradeQty(trade: ScalpingOrderbookTrade, unit: ScalpingOrderbookVolumeRateUnit): number {
  if (unit === 'notional') {
    return Number.isFinite(trade.quoteQty) && trade.quoteQty > 0 ? trade.quoteQty : 0;
  }
  return Number.isFinite(trade.qty) && trade.qty > 0 ? trade.qty : 0;
}

function clusterQty(
  cluster: ScalpingOrderbookTradeCluster,
  unit: ScalpingOrderbookVolumeRateUnit,
): number {
  if (unit === 'notional') {
    return Number.isFinite(cluster.quoteQty) && cluster.quoteQty > 0 ? cluster.quoteQty : 0;
  }
  return Number.isFinite(cluster.qty) && cluster.qty > 0 ? cluster.qty : 0;
}

/**
 * Нормализует скорость реплея (> 0). Live / 1× → 1.
 */
export function normalizeScalpingOrderbookReplaySpeed(raw: unknown, fallback: number = 1): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || !(n > 0)) return fallback;
  return n;
}

/**
 * Считает объём/с и средний объём/с по сделкам (предпочтительно) или кластерам.
 *
 * Окна в **рыночном** времени масштабируются на `replaySpeed`:
 * 1 с просмотра при 5× = последние 5 с рынка; ставка всё равно «за рыночную секунду»
 * (`sum / (windowSec * speed)`).
 */
export function computeScalpingOrderbookVolumeRates(params: {
  /** Сделки (ASC), если есть */
  trades?: readonly ScalpingOrderbookTrade[];
  /** Кластеры ленты (fallback) */
  clusters?: readonly ScalpingOrderbookTradeCluster[];
  /** Сейчас / playhead, мс */
  nowMs: number;
  /** Период среднего, сек (стенные / настройки) */
  avgWindowSec?: number;
  /** Лоты или деньги */
  volumeUnit?: ScalpingOrderbookVolumeRateUnit;
  /**
   * Скорость реплея (1 = realtime / live).
   * Окно «1 с» и среднее × speed по шкале event_time.
   */
  replaySpeed?: number;
}): ScalpingOrderbookVolumeRates {
  const avgWindowSec = normalizeScalpingOrderbookAvgVolumeWindowSec(params.avgWindowSec);
  const speed = normalizeScalpingOrderbookReplaySpeed(params.replaySpeed);
  const unit = params.volumeUnit === 'notional' ? 'notional' : 'lots';
  const nowMs = params.nowMs;
  const empty: ScalpingOrderbookVolumeRates = {
    volumePerSec: 0,
    avgVolumePerSec: 0,
    avgWindowSec,
  };
  if (!(nowMs > 0)) return empty;

  const trades = params.trades ?? [];
  const clusters = params.clusters ?? [];
  const useTrades = trades.length > 0;
  const times: number[] = [];
  const qtys: number[] = [];
  if (useTrades) {
    for (const trade of trades) {
      times.push(trade.timeMs);
      qtys.push(tradeQty(trade, unit));
    }
  } else {
    for (const cluster of clusters) {
      times.push(cluster.timeMs);
      qtys.push(clusterQty(cluster, unit));
    }
  }

  /** 1 с просмотра → speed секунд рынка */
  const volumeWindowMs = SCALPING_ORDERBOOK_VOLUME_PER_SEC_MS * speed;
  const avgWindowMs = avgWindowSec * 1_000 * speed;
  const volumeSum = sumScalpingOrderbookVolumeInWindow({
    times,
    qtys,
    nowMs,
    windowMs: volumeWindowMs,
  });
  const avgSum = sumScalpingOrderbookVolumeInWindow({
    times,
    qtys,
    nowMs,
    windowMs: avgWindowMs,
  });
  return {
    volumePerSec: volumeSum / speed,
    avgVolumePerSec: avgSum / (avgWindowSec * speed),
    avgWindowSec,
  };
}

/**
 * Формат числа для метрик объёма/с.
 */
export function formatScalpingOrderbookVolumeRate(
  value: number,
  qtyFormat: ScalpingOrderbookVolumeRateFormat = 'compact',
): string {
  if (!Number.isFinite(value) || !(value > 0)) return '0';
  if (value < 10) return value.toFixed(1);
  const n = Math.round(value);
  if (qtyFormat === 'exact') return String(n);
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m >= 10 ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    const k = n / 1_000;
    return `${k >= 10 ? k.toFixed(0) : k.toFixed(1)}K`;
  }
  return String(n);
}
