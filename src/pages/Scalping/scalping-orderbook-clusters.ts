// @ts-nocheck
import type { ScalpingOrderbookTrade } from './scalping-orderbook-types';

/** Доступные ТФ столбика кластеров (подпись + длительность бакета). */
export const SCALPING_ORDERBOOK_CLUSTER_TF_OPTIONS = [
  { label: '15 сек', bucketMs: 15_000 },
  { label: '1м', bucketMs: 60_000 },
  { label: '5м', bucketMs: 300_000 },
  { label: '15м', bucketMs: 900_000 },
  { label: '30м', bucketMs: 1_800_000 },
] as const;

/** Длительность бакета кластеров по умолчанию, мс (5 минут). */
export const SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS = 300_000;

/** Допустимые значения ТФ кластеров, мс. */
export const SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS_SET: ReadonlySet<number> = new Set(
  SCALPING_ORDERBOOK_CLUSTER_TF_OPTIONS.map((option) => option.bucketMs),
);

/**
 * Нормализует ТФ кластеров к одному из {@link SCALPING_ORDERBOOK_CLUSTER_TF_OPTIONS}.
 */
export function normalizeScalpingOrderbookClusterBucketMs(
  value: unknown,
  fallback: number = SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS_SET.has(n)) return n;
  if (SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS_SET.has(fallback)) return fallback;
  return SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS;
}

/**
 * Подпись ТФ кластеров для меню.
 */
export function formatScalpingOrderbookClusterTfLabel(bucketMs: number): string {
  const normalized = normalizeScalpingOrderbookClusterBucketMs(bucketMs);
  const found = SCALPING_ORDERBOOK_CLUSTER_TF_OPTIONS.find((option) => option.bucketMs === normalized);
  return found?.label ?? '5м';
}

/** Ширина одного столбика кластеров, px (~33% уже прежнего 52). */
export const SCALPING_ORDERBOOK_CLUSTER_COL_WIDTH = 35;

/** Макс. число хранимых столбиков кластеров и ширина секции drag’ом (последние N свечей). */
export const SCALPING_ORDERBOOK_CLUSTER_DEFAULT_COLUMNS = 10;

/**
 * Окно хранения сделок footprint под выбранный ТФ (N+1 бакет).
 */
export function resolveScalpingOrderbookClusterTradeKeepMs(
  bucketMs: number = SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
): number {
  const normalized = normalizeScalpingOrderbookClusterBucketMs(bucketMs);
  return normalized * (SCALPING_ORDERBOOK_CLUSTER_DEFAULT_COLUMNS + 1);
}

/** Сколько столбиков видно по умолчанию (зона/зум стартует с этого). */
export const SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS = 2;

/** Мин. число видимых столбиков при горизонтальном зуме. */
export const SCALPING_ORDERBOOK_CLUSTER_MIN_COLUMNS = 1;

/** Мин. ширина столбика при растягивании по секции, px. */
export const SCALPING_ORDERBOOK_CLUSTER_MIN_COL_WIDTH = 24;

/** Высота футера столбика (итог / дельта / время), px. */
export const SCALPING_ORDERBOOK_CLUSTER_FOOTER_H = 36;

/** Ячейка кластера на уровне цены. */
export interface ScalpingOrderbookClusterCell {
  /** Объём покупок (лоты) */
  buyQty: number;
  /** Объём продаж (лоты) */
  sellQty: number;
}

/** Столбик кластеров за один бакет ТФ. */
export interface ScalpingOrderbookClusterColumn {
  /** Начало бакета, ms */
  bucketStartMs: number;
  /** tickKey → ячейка */
  cells: Map<number, ScalpingOrderbookClusterCell>;
  /** Сумма buy */
  totalBuy: number;
  /** Сумма sell */
  totalSell: number;
  /** Цена открытия (первая сделка) */
  open: number;
  /** Цена закрытия (последняя сделка) */
  close: number;
  /** Макс. цена */
  high: number;
  /** Мин. цена */
  low: number;
}

/** Ширина полоски OHLC слева от ячеек, px. */
export const SCALPING_ORDERBOOK_CLUSTER_CANDLE_STRIP_W = 4;

/**
 * Нормализует начало 5‑минутного бакета.
 */
export function scalpingOrderbookClusterBucketStartMs(
  timeMs: number,
  bucketMs: number = SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
): number {
  if (!(Number.isFinite(timeMs) && timeMs > 0)) return 0;
  const window = Number.isFinite(bucketMs) && bucketMs > 0 ? bucketMs : SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS;
  return Math.floor(timeMs / window) * window;
}

/**
 * Собирает столбики кластеров (footprint) по сделкам: бакет 5 мин × цена (tick).
 * Возвращает не более maxColumns последних бакетов (справа — самые новые).
 */
export function buildScalpingOrderbookClusterColumns(
  trades: readonly ScalpingOrderbookTrade[],
  options: {
    /** Шаг цены */
    tick: number;
    /** Ширина бакета, ms */
    bucketMs?: number;
    /** Макс. число столбиков */
    maxColumns?: number;
    /** Учитывать сделки только до этого времени (включительно) */
    untilMs?: number;
  },
): ScalpingOrderbookClusterColumn[] {
  const tick = options.tick;
  if (!(Number.isFinite(tick) && tick > 0)) return [];
  const bucketMs =
    options.bucketMs != null && Number.isFinite(options.bucketMs) && options.bucketMs > 0
      ? options.bucketMs
      : SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS;
  const maxColumns =
    options.maxColumns != null && Number.isFinite(options.maxColumns) && options.maxColumns > 0
      ? Math.floor(options.maxColumns)
      : 32;
  const untilMs =
    options.untilMs != null && Number.isFinite(options.untilMs) ? options.untilMs : Number.POSITIVE_INFINITY;

  const byBucket = new Map<number, ScalpingOrderbookClusterColumn>();

  for (const trade of trades) {
    if (!(trade.timeMs <= untilMs)) continue;
    if (!(Number.isFinite(trade.price) && trade.price > 0)) continue;
    if (!(Number.isFinite(trade.qty) && trade.qty > 0)) continue;
    const bucketStartMs = scalpingOrderbookClusterBucketStartMs(trade.timeMs, bucketMs);
    if (!(bucketStartMs > 0)) continue;
    let column = byBucket.get(bucketStartMs);
    if (!column) {
      column = {
        bucketStartMs,
        cells: new Map(),
        totalBuy: 0,
        totalSell: 0,
        open: trade.price,
        close: trade.price,
        high: trade.price,
        low: trade.price,
      };
      byBucket.set(bucketStartMs, column);
    } else {
      column.close = trade.price;
      if (trade.price > column.high) column.high = trade.price;
      if (trade.price < column.low) column.low = trade.price;
    }
    const tickKey = Math.round(trade.price / tick);
    let cell = column.cells.get(tickKey);
    if (!cell) {
      cell = { buyQty: 0, sellQty: 0 };
      column.cells.set(tickKey, cell);
    }
    const qty = trade.qty;
    if (trade.side === 'sell') {
      cell.sellQty += qty;
      column.totalSell += qty;
    } else {
      cell.buyQty += qty;
      column.totalBuy += qty;
    }
  }

  return [...byBucket.values()]
    .sort((a, b) => a.bucketStartMs - b.bucketStartMs)
    .slice(-maxColumns);
}

/**
 * Индекс последней сделки с timeMs ≤ untilMs (−1 если нет).
 */
export function findLastScalpingTradeIndexAtOrBefore(
  trades: readonly ScalpingOrderbookTrade[],
  untilMs: number,
): number {
  if (!trades.length || !(Number.isFinite(untilMs))) return -1;
  let lo = 0;
  let hi = trades.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (trades[mid].timeMs <= untilMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

/**
 * Индекс первой сделки с timeMs ≥ fromMs (length, если нет).
 */
export function findFirstScalpingTradeIndexAtOrAfter(
  trades: readonly ScalpingOrderbookTrade[],
  fromMs: number,
): number {
  if (!trades.length || !Number.isFinite(fromMs)) return 0;
  let lo = 0;
  let hi = trades.length - 1;
  let ans = trades.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (trades[mid]!.timeMs >= fromMs) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

/**
 * Сколько столбиков влезет в доступную ширину (базовая ширина колонки).
 */
export function resolveScalpingOrderbookClusterColumnCount(availableWidth: number): number {
  if (!(availableWidth >= SCALPING_ORDERBOOK_CLUSTER_COL_WIDTH)) return 0;
  return Math.floor(availableWidth / SCALPING_ORDERBOOK_CLUSTER_COL_WIDTH);
}

/**
 * Нормализует число видимых столбиков (зум 1…DEFAULT_COLUMNS).
 */
export function normalizeScalpingOrderbookClusterVisibleColumns(value: number): number {
  if (!Number.isFinite(value)) {
    return SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS;
  }
  return Math.min(
    SCALPING_ORDERBOOK_CLUSTER_DEFAULT_COLUMNS,
    Math.max(SCALPING_ORDERBOOK_CLUSTER_MIN_COLUMNS, Math.floor(value)),
  );
}

/**
 * Шаг горизонтального зума кластеров.
 * @param delta −1 зум+ (меньше колонок), +1 зум− (больше колонок)
 */
export function stepScalpingOrderbookClusterVisibleColumns(
  current: number,
  delta: number,
): number {
  const step = Number.isFinite(delta) ? Math.sign(delta) : 0;
  if (step === 0) return normalizeScalpingOrderbookClusterVisibleColumns(current);
  return normalizeScalpingOrderbookClusterVisibleColumns(
    normalizeScalpingOrderbookClusterVisibleColumns(current) + step,
  );
}

/**
 * Сколько колонок реально показать в секции при текущем зуме.
 * Колёсико меняет число свечей внутри; ширина секции задаётся drag’ом отдельно.
 */
export function resolveScalpingOrderbookClusterVisibleColumns(
  availableWidth: number,
  zoomColumns: number = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
): number {
  const want = normalizeScalpingOrderbookClusterVisibleColumns(zoomColumns);
  if (!(availableWidth >= SCALPING_ORDERBOOK_CLUSTER_MIN_COL_WIDTH)) return 0;
  return want;
}

/**
 * Ширина секции кластеров по числу колонок секции (поколоночно, drag).
 * Колёсико на ширину не влияет — только на зум свечей внутри.
 */
export function resolveScalpingOrderbookClusterSectionWidth(
  columnCount: number = SCALPING_ORDERBOOK_CLUSTER_DEFAULT_VISIBLE_COLUMNS,
): number {
  return (
    normalizeScalpingOrderbookClusterVisibleColumns(columnCount) *
    SCALPING_ORDERBOOK_CLUSTER_COL_WIDTH
  );
}

/**
 * Число колонок секции по целевой ширине (snap при drag).
 */
export function resolveScalpingOrderbookClusterSectionColumnsFromWidth(
  widthPx: number,
): number {
  if (!(Number.isFinite(widthPx) && widthPx > 0)) {
    return SCALPING_ORDERBOOK_CLUSTER_MIN_COLUMNS;
  }
  return normalizeScalpingOrderbookClusterVisibleColumns(
    Math.round(widthPx / SCALPING_ORDERBOOK_CLUSTER_COL_WIDTH),
  );
}

/**
 * Сколько истории сделок держать для footprint при дефолтном ТФ (N+1 бакет).
 * Для другого ТФ — {@link resolveScalpingOrderbookClusterTradeKeepMs}.
 */
export const SCALPING_ORDERBOOK_CLUSTER_TRADE_KEEP_MS = resolveScalpingOrderbookClusterTradeKeepMs(
  SCALPING_ORDERBOOK_CLUSTER_BUCKET_MS,
);

/** Жёсткий потолок буфера сделок (защита от спама на ликвидных рынках). */
export const SCALPING_ORDERBOOK_CLUSTER_TRADE_MAX_COUNT = 20_000;

/**
 * Дописывает сделки в буфер footprint и обрезает по времени / размеру.
 * Порядок по `timeMs` ascending (нужен для бинарного поиска playhead).
 */
export function appendScalpingOrderbookClusterTrades(
  prev: readonly ScalpingOrderbookTrade[],
  batch: readonly ScalpingOrderbookTrade[],
  options?: {
    /** Окно хранения, ms */
    keepMs?: number;
    /** «Сейчас» для cutoff */
    nowMs?: number;
    /** Макс. число сделок */
    maxCount?: number;
  },
): ScalpingOrderbookTrade[] {
  if (!prev.length && !batch.length) return [];
  const keepMs =
    options?.keepMs != null && Number.isFinite(options.keepMs) && options.keepMs > 0
      ? options.keepMs
      : SCALPING_ORDERBOOK_CLUSTER_TRADE_KEEP_MS;
  const nowMs =
    options?.nowMs != null && Number.isFinite(options.nowMs) && options.nowMs > 0
      ? options.nowMs
      : Date.now();
  const maxCount =
    options?.maxCount != null && Number.isFinite(options.maxCount) && options.maxCount > 0
      ? Math.floor(options.maxCount)
      : SCALPING_ORDERBOOK_CLUSTER_TRADE_MAX_COUNT;
  const cutoff = nowMs - keepMs;
  const out: ScalpingOrderbookTrade[] = [];
  for (const trade of prev) {
    if (trade.timeMs >= cutoff) out.push(trade);
  }
  for (const trade of batch) {
    if (trade.timeMs >= cutoff) out.push(trade);
  }
  for (let i = 1; i < out.length; i++) {
    if (out[i]!.timeMs < out[i - 1]!.timeMs) {
      out.sort((a, b) => a.timeMs - b.timeMs);
      break;
    }
  }
  if (out.length > maxCount) return out.slice(-maxCount);
  return out;
}
