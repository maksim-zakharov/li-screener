import type { AlorMoexAlltrade } from '@/ClusterChart/alor-moex-types';
import type { ClusterChartColumn } from './cluster-chart-build';
import { sliceClusterChartVisibleColumns } from './cluster-chart-draw';
import type { ClusterChartTrade } from './cluster-chart-types';

/** Значение day в query/UI для live-режима Alor. */
export const CLUSTER_CHART_TODAY_DAY = 'today';

/** Мин. запас колонок слева от видимого окна. */
export const CLUSTER_CHART_TODAY_PREFETCH_COLUMNS = 8;

/**
 * Запас слева относительно видимой ширины: чуть больше одного экрана,
 * чтобы при drag в прошлое свечи уже были в памяти.
 */
export const CLUSTER_CHART_TODAY_PREFETCH_VISIBLE_RATIO = 1.25;

/**
 * Потолок длины одного REST-чанка (не всего дня): пагинация newest-first.
 * Общее окно «сегодня» — с начала дня MSK, без лимита.
 * Корректность при плотном SI — не здесь, а в truncated→coverage (догружаем хвост).
 */
export const CLUSTER_CHART_TODAY_FETCH_CHUNK_MAX_MS = 2 * 60 * 60_000;

/** @deprecated Используй CLUSTER_CHART_TODAY_FETCH_CHUNK_MAX_MS */
export const CLUSTER_CHART_TODAY_MAX_WINDOW_MS = CLUSTER_CHART_TODAY_FETCH_CHUNK_MAX_MS;

/** Базовый размер чанка REST при инкрементальной подгрузке «сегодня», ms. */
export const CLUSTER_CHART_TODAY_FETCH_CHUNK_MS = 5 * 60_000;

/** Минимум свечей (бакетов) в одном REST-чанке — не грузить по одной на крупном ТФ. */
export const CLUSTER_CHART_TODAY_FETCH_MIN_CANDLES = 48;

/**
 * Длина REST-чанка с учётом ТФ: на 5м и выше не по одной свече.
 */
export function resolveClusterChartFetchChunkMs(
  bucketMs: number,
  fallbackMs: number = CLUSTER_CHART_TODAY_FETCH_CHUNK_MS,
): number {
  const bucket = Number.isFinite(bucketMs) && bucketMs > 0 ? bucketMs : 60_000;
  const base = Number.isFinite(fallbackMs) && fallbackMs > 0 ? fallbackMs : CLUSTER_CHART_TODAY_FETCH_CHUNK_MS;
  const byCandles = bucket * CLUSTER_CHART_TODAY_FETCH_MIN_CANDLES;
  return Math.min(CLUSTER_CHART_TODAY_FETCH_CHUNK_MAX_MS, Math.max(base, byCandles));
}

/**
 * Режет интервал на чанки от новых к старым (чтобы сразу показать правый край графика).
 */
export function splitClusterChartCoverageNewestFirst(
  range: ClusterChartLoadedCoverage,
  chunkMs: number = CLUSTER_CHART_TODAY_FETCH_CHUNK_MS,
): ClusterChartLoadedCoverage[] {
  if (!(range.toMs > range.fromMs)) return [];
  const step =
    Number.isFinite(chunkMs) && chunkMs > 0 ? Math.floor(chunkMs) : CLUSTER_CHART_TODAY_FETCH_CHUNK_MS;
  const out: ClusterChartLoadedCoverage[] = [];
  let to = range.toMs;
  while (to > range.fromMs) {
    const from = Math.max(range.fromMs, to - step);
    out.push({ fromMs: from, toMs: to });
    if (!(from < to)) break;
    to = from;
  }
  return out;
}

/**
 * Проверяет, выбран ли режим «сегодня» (Alor alltrades).
 */
export function isClusterChartTodayDay(day: string | null | undefined): boolean {
  return (day ?? '').trim().toLowerCase() === CLUSTER_CHART_TODAY_DAY;
}

/**
 * Начало календарного дня Europe/Moscow (UTC+3 без DST), ms UTC.
 */
export function resolveMoscowDayStartMs(nowMs: number = Date.now()): number {
  const mskOffsetMs = 3 * 3600_000;
  const mskNow = nowMs + mskOffsetMs;
  const dayIndex = Math.floor(mskNow / 86_400_000);
  return dayIndex * 86_400_000 - mskOffsetMs;
}

/**
 * Макс. scrollFromEnd за сегодня по ТФ — pan не ждёт подгрузку колонок.
 */
export function resolveClusterChartDayMaxScroll(
  bucketMs: number,
  visibleCount: number,
  nowMs: number = Date.now(),
  dayStartMs?: number,
): number {
  const bucket = Number.isFinite(bucketMs) && bucketMs > 0 ? bucketMs : 60_000;
  const visible = Math.max(1, Math.floor(visibleCount));
  const dayStart = dayStartMs ?? resolveMoscowDayStartMs(nowMs);
  const spanMs = Math.max(0, nowMs - dayStart);
  const bucketsInDay = Math.max(1, Math.ceil(spanMs / bucket));
  return Math.max(0, bucketsInDay - visible);
}

/**
 * Маппинг Alor alltrade → сделка кластерного графика.
 */
export function mapAlorAlltradeToClusterChartTrade(
  trade: AlorMoexAlltrade,
): ClusterChartTrade | null {
  const timeMs = Number(trade.timestamp);
  const price = Number(trade.price);
  const qty = Number(trade.qty);
  if (!(Number.isFinite(timeMs) && timeMs > 0)) return null;
  if (!(Number.isFinite(price) && price > 0)) return null;
  if (!(Number.isFinite(qty) && qty > 0)) return null;
  const side = trade.side === 'sell' ? 'sell' : 'buy';
  const idRaw = trade.id;
  const id =
    typeof idRaw === 'string' && idRaw.trim() !== ''
      ? idRaw.trim()
      : typeof idRaw === 'number' && Number.isSafeInteger(idRaw)
        ? String(idRaw)
        : undefined;
  const out: ClusterChartTrade = {
    timeMs,
    price,
    qty,
    quoteQty: qty * price,
    side,
  };
  if (id != null) out.id = id;
  const oi = Number(trade.oi);
  if (Number.isFinite(oi) && oi > 0) {
    out.oi = oi;
  }
  return out;
}

/**
 * Непрерывный интервал уже загруженных сделок.
 */
export interface ClusterChartLoadedCoverage {
  /** Левая граница включительно, ms */
  fromMs: number;
  /** Правая граница включительно, ms */
  toMs: number;
}

/**
 * Сливает новый интервал в coverage (ожидаем стык/перекрытие).
 */
export function mergeClusterChartCoverage(
  prev: ClusterChartLoadedCoverage | null,
  next: ClusterChartLoadedCoverage,
): ClusterChartLoadedCoverage {
  if (!prev) return next;
  return {
    fromMs: Math.min(prev.fromMs, next.fromMs),
    toMs: Math.max(prev.toMs, next.toMs),
  };
}

/**
 * Вычисляет окно времени, которое нужно иметь в памяти под текущий viewport.
 */
export function resolveClusterChartTodayNeededWindow(options: {
  /** Столбики уже собранные из загруженных сделок */
  columns: readonly ClusterChartColumn[];
  /** Сдвиг окна в прошлое */
  scrollFromEnd: number;
  /** Сколько колонок влезает на экран */
  visibleColumnCount: number;
  /** ТФ бакета, ms */
  bucketMs: number;
  /** Сейчас, ms */
  nowMs?: number;
  /** Старт сегодняшнего дня MSK, ms */
  dayStartMs?: number;
}): { fromMs: number; toMs: number } {
  const nowMs = options.nowMs ?? Date.now();
  const dayStartMs = options.dayStartMs ?? resolveMoscowDayStartMs(nowMs);
  const bucketMs = options.bucketMs > 0 ? options.bucketMs : 60_000;
  const visible = Math.max(1, Math.floor(options.visibleColumnCount));
  const prefetch = Math.max(
    CLUSTER_CHART_TODAY_PREFETCH_COLUMNS,
    Math.ceil(visible * CLUSTER_CHART_TODAY_PREFETCH_VISIBLE_RATIO),
  );
  const padMs = prefetch * bucketMs;

  // Пустой график / первый seed: весь день MSK → now (чанки newest-first).
  if (!options.columns.length) {
    return {
      fromMs: dayStartMs,
      toMs: nowMs,
    };
  }

  const visibleCols = sliceClusterChartVisibleColumns(
    options.columns,
    visible,
    options.scrollFromEnd,
  );
  const firstVisible =
    visibleCols[0]?.bucketStartMs ?? options.columns[0]?.bucketStartMs ?? nowMs - padMs;
  const lastVisible =
    visibleCols[visibleCols.length - 1]?.bucketStartMs ??
    options.columns[options.columns.length - 1]?.bucketStartMs ??
    nowMs;

  // Всегда держим слева ≥1.25 экрана; у края / overscroll — ещё запас.
  // Без потолка по длине: догружаем до dayStart при пане влево.
  const histScroll = Math.max(0, Math.floor(options.scrollFromEnd));
  const dataCount = Math.max(1, visible - Math.max(0, -Math.floor(options.scrollFromEnd)));
  const loadedMaxScroll = Math.max(0, options.columns.length - dataCount);
  const overscrollCols = Math.max(0, histScroll - loadedMaxScroll);
  const nearLeftEdge = histScroll >= Math.max(0, loadedMaxScroll - Math.max(2, Math.ceil(visible * 0.25)));
  const leftPad =
    (nearLeftEdge || overscrollCols > 0 ? padMs * 1.5 : padMs) + overscrollCols * bucketMs;

  const fromMs = Math.max(dayStartMs, firstVisible - leftPad);
  const toMs = Math.min(nowMs, Math.max(lastVisible + bucketMs, nowMs));

  return { fromMs, toMs };
}

/**
 * Coverage после REST-чанка: при обрыве пагинации не помечаем весь интервал
 * (иначе дырка в плотном окне больше не догружается).
 */
export function resolveClusterChartChunkCoverageAfterFetch(options: {
  /** Запрошенный чанк */
  chunk: ClusterChartLoadedCoverage;
  /** Фактически полученные сделки */
  trades: readonly { timeMs: number }[];
  /** Упёрлись в лимит страниц Alor */
  truncated: boolean;
  /** Как в запросе Alor (`false` = старые→новые) */
  descending?: boolean;
}): ClusterChartLoadedCoverage {
  const { chunk, trades, truncated } = options;
  const descending = options.descending === true;
  if (!truncated || !trades.length) return chunk;
  let minMs = trades[0]!.timeMs;
  let maxMs = minMs;
  for (const trade of trades) {
    if (trade.timeMs < minMs) minMs = trade.timeMs;
    if (trade.timeMs > maxMs) maxMs = trade.timeMs;
  }
  if (!(maxMs >= minMs)) return chunk;
  if (descending) {
    // Получили хвост окна (новые) — дырка слева.
    return {
      fromMs: Math.max(chunk.fromMs, minMs),
      toMs: chunk.toMs,
    };
  }
  // Получили начало окна (старые) — дырка справа.
  return {
    fromMs: chunk.fromMs,
    toMs: Math.min(chunk.toMs, maxMs + 1),
  };
}

/**
 * Куски needed, которых ещё нет в coverage (обычно 0–1 интервал).
 */
export function resolveClusterChartCoverageGaps(
  needed: ClusterChartLoadedCoverage,
  coverage: ClusterChartLoadedCoverage | null,
): ClusterChartLoadedCoverage[] {
  if (!(needed.toMs > needed.fromMs)) return [];
  if (!coverage) return [needed];

  const gaps: ClusterChartLoadedCoverage[] = [];
  if (needed.fromMs < coverage.fromMs) {
    gaps.push({
      fromMs: needed.fromMs,
      toMs: Math.min(needed.toMs, coverage.fromMs),
    });
  }
  if (needed.toMs > coverage.toMs) {
    gaps.push({
      fromMs: Math.max(needed.fromMs, coverage.toMs),
      toMs: needed.toMs,
    });
  }
  return gaps.filter((gap) => gap.toMs > gap.fromMs);
}

/**
 * Ключ дедупа: id Alor, иначе time+price+qty+side.
 */
export function clusterChartTradeDedupeKey(trade: ClusterChartTrade): string {
  if (trade.id != null && trade.id !== '') return `id:${trade.id}`;
  return `t:${trade.timeMs}|${trade.price}|${trade.qty}|${trade.side}`;
}

/**
 * Результат merge с явным списком реально добавленных сделок (для инкремента колонок).
 */
export interface ClusterChartTradesMergeResult {
  /** Итоговый буфер (тот же ref, что `prev`, если ничего не добавили) */
  trades: readonly ClusterChartTrade[];
  /** Новые сделки в порядке incoming (уже после дедупа) */
  added: readonly ClusterChartTrade[];
}

/**
 * Мержит сделки (дедуп по id Alor или time+price+qty+side).
 * Без новых — возвращает тот же `prev` (referential equality → без лишнего rebuild).
 * Live-append: если все новые ≥ последней, не сортив весь массив.
 */
export function mergeClusterChartTradesDetailed(
  prev: readonly ClusterChartTrade[],
  incoming: readonly ClusterChartTrade[],
): ClusterChartTradesMergeResult {
  if (!incoming.length) {
    return { trades: prev, added: [] };
  }
  if (!prev.length) {
    const sorted = incoming.slice().sort((a, b) => a.timeMs - b.timeMs);
    return { trades: sorted, added: sorted };
  }
  const seen = new Set(prev.map(clusterChartTradeDedupeKey));
  const added: ClusterChartTrade[] = [];
  for (const trade of incoming) {
    const key = clusterChartTradeDedupeKey(trade);
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(trade);
  }
  if (!added.length) {
    return { trades: prev, added: [] };
  }

  const lastPrevMs = prev[prev.length - 1]?.timeMs ?? 0;
  let canAppend = true;
  for (let i = 0; i < added.length; i++) {
    const t = added[i]!;
    const prevMs = i === 0 ? lastPrevMs : added[i - 1]!.timeMs;
    if (t.timeMs < prevMs) {
      canAppend = false;
      break;
    }
  }
  if (canAppend) {
    return { trades: prev.concat(added), added };
  }
  const out = prev.concat(added);
  out.sort((a, b) => a.timeMs - b.timeMs);
  return { trades: out, added };
}

/**
 * Мержит сделки (дедуп по id Alor или time+price+qty+side).
 */
export function mergeClusterChartTrades(
  prev: readonly ClusterChartTrade[],
  incoming: readonly ClusterChartTrade[],
): ClusterChartTrade[] {
  return mergeClusterChartTradesDetailed(prev, incoming).trades as ClusterChartTrade[];
}
