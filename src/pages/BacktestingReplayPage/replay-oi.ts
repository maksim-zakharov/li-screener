// @ts-nocheck
import type { IAlgopackOiHistoryPoint } from '../../api/algopack.api';
import { chartTickerSupportsOpenInterest } from '../../api/common/algopack-oi-chart-symbol';

/** Точка линии OI для lightweight-charts. */
export interface ReplayOiLinePoint {
  /** Unix sec */
  time: number;
  /** Значение */
  value: number;
}

/** Серии OI для графика реплея: физ/юр × long/short/clients. */
export interface ReplayOiChartSeries {
  /** Лонг физлиц */
  fizLong: ReplayOiLinePoint[];
  /** Шорт физлиц */
  fizShort: ReplayOiLinePoint[];
  /** Клиенты физ в лонге */
  fizLongClients: ReplayOiLinePoint[];
  /** Клиенты физ в шорте */
  fizShortClients: ReplayOiLinePoint[];
  /** Лонг юрлиц */
  yurLong: ReplayOiLinePoint[];
  /** Шорт юрлиц */
  yurShort: ReplayOiLinePoint[];
  /** Клиенты юр в лонге */
  yurLongClients: ReplayOiLinePoint[];
  /** Клиенты юр в шорте */
  yurShortClients: ReplayOiLinePoint[];
  /**
   * @deprecated = fizLong
   */
  fiz: ReplayOiLinePoint[];
  /**
   * @deprecated = yurLong
   */
  yur: ReplayOiLinePoint[];
}

/**
 * Тикер реплея, для которого есть AlgoGoPack FUTOI
 * (датированные + вечные *RUBF / именованные перпы).
 */
export function replaySymbolSupportsOpenInterest(symbol: string | undefined | null): boolean {
  return chartTickerSupportsOpenInterest(symbol);
}

/**
 * Убирает хвостовые точки с обвалом (артефакт FUTOI), как в datafeed.
 */
export function dropTrailingReplayOiSpikes(
  points: readonly ReplayOiLinePoint[],
  minRatio: number = 0.5,
): ReplayOiLinePoint[] {
  const out = [...points];
  while (out.length >= 2) {
    const last = out[out.length - 1];
    const prev = out[out.length - 2];
    if (prev.value > 0 && last.value < prev.value * minRatio) {
      out.pop();
      continue;
    }
    break;
  }
  return out;
}

/**
 * Маппинг ответа oi-history → серии long/short/clients по физ и юр.
 */
export function mapAlgopackOiHistoryToReplaySeries(
  items: readonly IAlgopackOiHistoryPoint[],
): ReplayOiChartSeries {
  const buckets: Record<
    | 'fizLong'
    | 'fizShort'
    | 'fizLongClients'
    | 'fizShortClients'
    | 'yurLong'
    | 'yurShort'
    | 'yurLongClients'
    | 'yurShortClients',
    ReplayOiLinePoint[]
  > = {
    fizLong: [],
    fizShort: [],
    fizLongClients: [],
    fizShortClients: [],
    yurLong: [],
    yurShort: [],
    yurLongClients: [],
    yurShortClients: [],
  };

  for (const item of items) {
    const t = Number(item.time);
    const timeSec = t > 1e12 ? Math.floor(t / 1000) : Math.floor(t);
    if (!(timeSec > 0)) continue;

    const push = (key: keyof typeof buckets, raw: number | undefined) => {
      let value = Number(raw ?? 0);
      if (!Number.isFinite(value)) return;
      // FUTOI: pos_short отрицательный — на графике объём шорта.
      if (key === 'fizShort' || key === 'yurShort') {
        value = Math.abs(value);
      }
      if (value < 0) return;
      buckets[key].push({ time: timeSec, value });
    };

    push('fizLong', item.fizLong ?? item.fiz ?? item.value);
    push('fizShort', item.fizShort);
    push('fizLongClients', item.fizLongClients);
    push('fizShortClients', item.fizShortClients);
    push('yurLong', item.yurLong ?? item.yur);
    push('yurShort', item.yurShort);
    push('yurLongClients', item.yurLongClients);
    push('yurShortClients', item.yurShortClients);
  }

  const finalize = (points: ReplayOiLinePoint[]) =>
    dedupeAscendingOi(dropTrailingReplayOiSpikes(points.sort((a, b) => a.time - b.time)));

  const fizLong = finalize(buckets.fizLong);
  const yurLong = finalize(buckets.yurLong);

  return {
    fizLong,
    fizShort: finalize(buckets.fizShort),
    fizLongClients: finalize(buckets.fizLongClients),
    fizShortClients: finalize(buckets.fizShortClients),
    yurLong,
    yurShort: finalize(buckets.yurShort),
    yurLongClients: finalize(buckets.yurLongClients),
    yurShortClients: finalize(buckets.yurShortClients),
    fiz: fizLong,
    yur: yurLong,
  };
}

/**
 * LWC требует строго возрастающее время без дублей.
 */
function dedupeAscendingOi(points: readonly ReplayOiLinePoint[]): ReplayOiLinePoint[] {
  const out: ReplayOiLinePoint[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && point.time === last.time) {
      out[out.length - 1] = point;
      continue;
    }
    if (last && point.time < last.time) continue;
    out.push(point);
  }
  return out;
}

/** Четыре дельты OI (физ/юр × long/short) для гистограмм. */
export interface ReplayOiDeltaHistograms {
  /** Δ физ Long */
  fizLong: ReplayOiLinePoint[];
  /** Δ физ Short */
  fizShort: ReplayOiLinePoint[];
  /** Δ юр Long */
  yurLong: ReplayOiLinePoint[];
  /** Δ юр Short */
  yurShort: ReplayOiLinePoint[];
}

/**
 * Дельта между соседними снимками абсолютного OI (как OiChart Column).
 */
export function buildReplayOiDeltaSeries(
  points: readonly ReplayOiLinePoint[],
): ReplayOiLinePoint[] {
  if (points.length < 2) return [];
  const out: ReplayOiLinePoint[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const delta = curr.value - prev.value;
    if (!Number.isFinite(delta)) continue;
    out.push({ time: curr.time, value: delta });
  }
  return out;
}

/**
 * Четыре серии ΔOI для раздельных гистограмм на графике реплея.
 */
export function buildReplayOiDeltaHistograms(
  series: ReplayOiChartSeries | null | undefined,
): ReplayOiDeltaHistograms {
  if (!series) {
    return { fizLong: [], fizShort: [], yurLong: [], yurShort: [] };
  }
  const fizLongAbs = series.fizLong.length ? series.fizLong : series.fiz;
  const yurLongAbs = series.yurLong.length ? series.yurLong : series.yur;
  return {
    fizLong: buildReplayOiDeltaSeries(fizLongAbs),
    fizShort: buildReplayOiDeltaSeries(series.fizShort),
    yurLong: buildReplayOiDeltaSeries(yurLongAbs),
    yurShort: buildReplayOiDeltaSeries(series.yurShort),
  };
}
