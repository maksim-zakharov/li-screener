import {
  isFuturesTicker,
  isMoexCalendarSpreadTicker,
  isMoexPerpetualForOpenInterest,
} from './cluster-chart-tickers';
import type { ClusterChartTrade } from './cluster-chart-types';

/** Доступные ТФ столбика кластеров (подпись как у графика стакана + длительность бакета). */
export const CLUSTER_CHART_TF_OPTIONS = [
  { label: '0.2s', bucketMs: 200 },
  { label: '0.5s', bucketMs: 500 },
  { label: '1s', bucketMs: 1_000 },
  { label: '15s', bucketMs: 15_000 },
  { label: '1m', bucketMs: 60_000 },
  { label: '5m', bucketMs: 300_000 },
  { label: '15m', bucketMs: 900_000 },
  { label: '30m', bucketMs: 1_800_000 },
] as const;

/** Длительность бакета кластеров по умолчанию, мс (5 минут). */
export const CLUSTER_CHART_BUCKET_MS = 300_000;

/** Допустимые значения ТФ кластеров, мс. */
export const CLUSTER_CHART_BUCKET_MS_SET: ReadonlySet<number> = new Set(
  CLUSTER_CHART_TF_OPTIONS.map((option) => option.bucketMs),
);

/**
 * Нормализует ТФ кластеров к одному из {@link CLUSTER_CHART_TF_OPTIONS}.
 */
export function normalizeClusterChartBucketMs(
  value: unknown,
  fallback: number = CLUSTER_CHART_BUCKET_MS,
): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (CLUSTER_CHART_BUCKET_MS_SET.has(n)) return n;
  if (CLUSTER_CHART_BUCKET_MS_SET.has(fallback)) return fallback;
  return CLUSTER_CHART_BUCKET_MS;
}

/**
 * Подпись ТФ кластеров для меню.
 */
export function formatClusterChartTfLabel(bucketMs: number): string {
  const normalized = normalizeClusterChartBucketMs(bucketMs);
  const found = CLUSTER_CHART_TF_OPTIONS.find((option) => option.bucketMs === normalized);
  return found?.label ?? '5m';
}

/** Ширина одного столбика кластеров, px (~33% уже прежнего 52). */
export const CLUSTER_CHART_COL_WIDTH = 35;

/** Макс. число хранимых столбиков кластеров и ширина секции drag’ом (последние N свечей). */
export const CLUSTER_CHART_DEFAULT_COLUMNS = 10;

/** Нижняя граница maxColumns (крупный ТФ / короткий span). */
export const CLUSTER_CHART_MIN_MAX_COLUMNS = 2_000;

/** Потолок maxColumns (защита от 0.2s/0.5s × много дней). */
export const CLUSTER_CHART_HARD_MAX_COLUMNS = 200_000;

/** Длина окна, которое обязаны покрывать столбики (календарные сутки). */
export const CLUSTER_CHART_DAY_SPAN_MS = 24 * 60 * 60_000;

/**
 * Сколько столбиков держать, чтобы не отрезать начало дня на мелком ТФ.
 * Раньше фикс 2000: на 1m хватало (~33ч), на 15s/1s обрезало утро.
 */
export function resolveClusterChartMaxColumns(
  bucketMs: number,
  spanMs: number = CLUSTER_CHART_DAY_SPAN_MS,
): number {
  const bucket = Number.isFinite(bucketMs) && bucketMs > 0 ? bucketMs : 60_000;
  const span = Number.isFinite(spanMs) && spanMs > 0 ? spanMs : CLUSTER_CHART_DAY_SPAN_MS;
  const bySpan = Math.ceil(span / bucket) + 64;
  return Math.min(
    CLUSTER_CHART_HARD_MAX_COLUMNS,
    Math.max(CLUSTER_CHART_MIN_MAX_COLUMNS, bySpan),
  );
}

/**
 * Окно хранения сделок footprint под выбранный ТФ (N+1 бакет).
 */
export function resolveClusterChartTradeKeepMs(
  bucketMs: number = CLUSTER_CHART_BUCKET_MS,
): number {
  const normalized = normalizeClusterChartBucketMs(bucketMs);
  return normalized * (CLUSTER_CHART_DEFAULT_COLUMNS + 1);
}

/** Сколько столбиков видно по умолчанию (зона/зум стартует с этого). */
export const CLUSTER_CHART_DEFAULT_VISIBLE_COLUMNS = 2;

/** Мин. число видимых столбиков при горизонтальном зуме. */
export const CLUSTER_CHART_MIN_COLUMNS = 1;

/** Мин. ширина столбика при растягивании по секции, px. */
export const CLUSTER_CHART_MIN_COL_WIDTH = 24;

/** Высота панели объёма под кластерами по умолчанию, px. */
export const CLUSTER_CHART_VOLUME_H = 56;

/** Мин. высота панели объёма (ресайз), px. */
export const CLUSTER_CHART_VOLUME_H_MIN = 24;

/** Макс. высота панели объёма (ресайз), px. */
export const CLUSTER_CHART_VOLUME_H_MAX = 200;

/** Высота панели дельты OI по умолчанию, px. */
export const CLUSTER_CHART_OI_H = 48;

/** Мин. высота панели OI (ресайз), px. */
export const CLUSTER_CHART_OI_H_MIN = 24;

/** Макс. высота панели OI (ресайз), px. */
export const CLUSTER_CHART_OI_H_MAX = 200;

/**
 * Клампает высоту панели объёма.
 */
export function clampClusterChartVolumeH(heightPx: number): number {
  if (!Number.isFinite(heightPx)) return CLUSTER_CHART_VOLUME_H;
  return Math.min(
    CLUSTER_CHART_VOLUME_H_MAX,
    Math.max(CLUSTER_CHART_VOLUME_H_MIN, Math.round(heightPx)),
  );
}

/**
 * Клампает высоту панели OI.
 */
export function clampClusterChartOiH(heightPx: number): number {
  if (!Number.isFinite(heightPx)) return CLUSTER_CHART_OI_H;
  return Math.min(
    CLUSTER_CHART_OI_H_MAX,
    Math.max(CLUSTER_CHART_OI_H_MIN, Math.round(heightPx)),
  );
}

/** Высота одной дорожки Gantt TWAP, px. */
export const CLUSTER_CHART_TWAP_LANE_H = 19;

/** Мин. число дорожек TWAP. */
export const CLUSTER_CHART_TWAP_LANES_MIN = 1;

/** Число дорожек TWAP по умолчанию (вмещается 3 бара). */
export const CLUSTER_CHART_TWAP_LANES_DEFAULT = 3;

/** Макс. число дорожек TWAP (ресайз). */
export const CLUSTER_CHART_TWAP_LANES_MAX = 10;

/** Высота панели TWAP (Gantt) по умолчанию, px (= 3 дорожки). */
export const CLUSTER_CHART_TWAP_GANTT_H =
  CLUSTER_CHART_TWAP_LANE_H * CLUSTER_CHART_TWAP_LANES_DEFAULT;

/** Высота панели позиции (market-ice) под TWAP, px. */
export const CLUSTER_CHART_POSITION_H = 22;

/** Высота оси времени под позицией, px. */
export const CLUSTER_CHART_TIME_AXIS_H = 20;

/**
 * Высота панели TWAP по числу дорожек.
 */
export function resolveClusterChartTwapGanttH(lanes: number): number {
  const n = clampClusterChartTwapLanes(lanes);
  return n * CLUSTER_CHART_TWAP_LANE_H;
}

/**
 * Клампает число дорожек TWAP.
 */
export function clampClusterChartTwapLanes(lanes: number): number {
  if (!Number.isFinite(lanes)) return CLUSTER_CHART_TWAP_LANES_DEFAULT;
  return Math.min(
    CLUSTER_CHART_TWAP_LANES_MAX,
    Math.max(CLUSTER_CHART_TWAP_LANES_MIN, Math.round(lanes)),
  );
}

/**
 * Число дорожек по высоте панели (округление к ближайшему).
 */
export function resolveClusterChartTwapLanesFromHeight(heightPx: number): number {
  if (!(heightPx > 0)) return CLUSTER_CHART_TWAP_LANES_DEFAULT;
  return clampClusterChartTwapLanes(heightPx / CLUSTER_CHART_TWAP_LANE_H);
}

/** Стек панелей footer относительно низа лестницы (offsets от ladderHeight). */
export interface ClusterChartFooterStack {
  /** Высота объёма */
  volumeH: number;
  /** Высота панели OI delta */
  oiH: number;
  /** Высота TWAP */
  twapH: number;
  /** Высота позиции */
  positionH: number;
  /** Высота оси времени */
  timeH: number;
  /** Сумма всех панелей */
  footerH: number;
  /** Offset верха volume */
  volumeTopOffset: number;
  /** Offset верха OI */
  oiTopOffset: number;
  /** Offset верха TWAP */
  twapTopOffset: number;
  /** Offset верха позиции */
  positionTopOffset: number;
  /** Offset верха time */
  timeTopOffset: number;
}

/** Опции стека footer кластерного графика. */
export interface ClusterChartFooterStackOptions {
  /**
   * Панель ΔOI. По умолчанию true (для тестов / явного include).
   * Для спота передавайте false — см. {@link clusterChartSymbolShowsOiPanel}.
   */
  showOi?: boolean;
  /** Высота панели объёма, px (ресайз). */
  volumeH?: number;
  /** Высота панели OI, px (ресайз; игнор при showOi=false). */
  oiH?: number;
}

/**
 * Нужна ли панель OI для тикера: срочный / вечный фьючерс MOEX.
 */
export function clusterChartSymbolShowsOiPanel(symbol: string): boolean {
  const t = symbol.trim().replace(/^MOEX:/i, '');
  if (!t) return false;
  return (
    isFuturesTicker(t) ||
    isMoexCalendarSpreadTicker(t) ||
    isMoexPerpetualForOpenInterest(t)
  );
}

/**
 * Offsets footer: volume → [OI] → TWAP → time.
 * Позиция — в {@link ClusterChartPositionDock} (таймлайн + таблица), не canvas-гантт.
 */
export function resolveClusterChartFooterStack(
  twapH: number = CLUSTER_CHART_TWAP_GANTT_H,
  options?: ClusterChartFooterStackOptions,
): ClusterChartFooterStack {
  const twap =
    Number.isFinite(twapH) && twapH > 0 ? twapH : CLUSTER_CHART_TWAP_GANTT_H;
  const volumeH = clampClusterChartVolumeH(
    options?.volumeH != null ? options.volumeH : CLUSTER_CHART_VOLUME_H,
  );
  const showOi = options?.showOi !== false;
  const oiH = showOi
    ? clampClusterChartOiH(options?.oiH != null ? options.oiH : CLUSTER_CHART_OI_H)
    : 0;
  const positionH = 0;
  const timeH = CLUSTER_CHART_TIME_AXIS_H;
  return {
    volumeH,
    oiH,
    twapH: twap,
    positionH,
    timeH,
    footerH: volumeH + oiH + twap + positionH + timeH,
    volumeTopOffset: 0,
    oiTopOffset: volumeH,
    twapTopOffset: volumeH + oiH,
    positionTopOffset: volumeH + oiH + twap,
    timeTopOffset: volumeH + oiH + twap + positionH,
  };
}

/**
 * Суммарная высота нижней зоны (объём + опционально OI + TWAP + время).
 */
export function resolveClusterChartFooterH(
  twapH: number = CLUSTER_CHART_TWAP_GANTT_H,
  options?: ClusterChartFooterStackOptions,
): number {
  return resolveClusterChartFooterStack(twapH, options).footerH;
}

/**
 * Высота лестницы/ленты: только ось времени снизу резервируется.
 * Vol/OI/TWAP — оверлей поверх кластеров, ленту не ужимают.
 */
export function resolveClusterChartLadderHeight(
  canvasHeight: number,
  stack: Pick<ClusterChartFooterStack, 'timeH'>,
): number {
  return Math.max(1, Math.floor(canvasHeight) - stack.timeH);
}

/**
 * Верх панелей Vol/OI/TWAP как оверлей внизу лестницы + time под ней.
 */
export function resolveClusterChartIndicatorOverlayTops(
  ladderHeight: number,
  stack: Pick<ClusterChartFooterStack, 'volumeH' | 'oiH' | 'twapH' | 'timeH'>,
): {
  /** Верх Vol */
  volumeTop: number;
  /** Верх OI */
  oiTop: number;
  /** Верх TWAP */
  twapTop: number;
  /** Верх оси времени */
  timeTop: number;
  /** Высота оверлея Vol+OI+TWAP */
  overlayH: number;
} {
  const overlayH = stack.volumeH + stack.oiH + stack.twapH;
  const volumeTop = ladderHeight - overlayH;
  return {
    volumeTop,
    oiTop: volumeTop + stack.volumeH,
    twapTop: volumeTop + stack.volumeH + stack.oiH,
    timeTop: ladderHeight,
    overlayH,
  };
}

/**
 * Дельта OI столбика относительно предыдущего (lastOi − prev.lastOi).
 * null — нет данных для гистограммы.
 */
export function resolveClusterChartColumnOiDelta(
  columns: readonly ClusterChartColumn[],
  index: number,
): number | null {
  if (index < 1 || index >= columns.length) return null;
  const cur = columns[index]?.lastOi;
  const prev = columns[index - 1]?.lastOi;
  if (!(typeof cur === 'number' && Number.isFinite(cur) && cur > 0)) return null;
  if (!(typeof prev === 'number' && Number.isFinite(prev) && prev > 0)) return null;
  return cur - prev;
}

/**
 * Макс. |ΔOI| по колонкам — шкала гистограммы.
 */
export function resolveClusterChartMaxAbsOiDelta(columns: readonly ClusterChartColumn[]): number {
  let maxAbs = 0;
  for (let i = 1; i < columns.length; i += 1) {
    const delta = resolveClusterChartColumnOiDelta(columns, i);
    if (delta == null) continue;
    const abs = Math.abs(delta);
    if (abs > maxAbs) maxAbs = abs;
  }
  return maxAbs;
}

/** Значения для лейблов панелей Vol / OI Δ (текущая или hover-колонка). */
export interface ClusterChartPanelFocusValues {
  /** Суммарный объём колонки */
  volume: number;
  /** ΔOI; null — нет данных */
  oiDelta: number | null;
  /** close ≥ open */
  bull: boolean;
  /** Объём покупок колонки */
  buy: number;
  /** Объём продаж колонки */
  sell: number;
}

/**
 * Объём и ΔOI для панели: hover-бакет или последняя колонка.
 */
export function resolveClusterChartPanelFocusValues(
  columns: readonly ClusterChartColumn[],
  hoverBucketMs?: number | null,
): ClusterChartPanelFocusValues {
  if (!columns.length) {
    return { volume: 0, oiDelta: null, bull: true, buy: 0, sell: 0 };
  }
  let idx = columns.length - 1;
  if (hoverBucketMs != null && Number.isFinite(hoverBucketMs)) {
    const found = columns.findIndex((col) => col.bucketStartMs === hoverBucketMs);
    if (found >= 0) idx = found;
  }
  const col = columns[idx];
  if (!col) return { volume: 0, oiDelta: null, bull: true, buy: 0, sell: 0 };
  return {
    volume: Math.floor(col.totalBuy + col.totalSell),
    oiDelta: resolveClusterChartColumnOiDelta(columns, idx),
    bull: col.close >= col.open,
    buy: col.totalBuy,
    sell: col.totalSell,
  };
}

/** Суммарная высота нижней зоны по умолчанию, px. */
export const CLUSTER_CHART_FOOTER_H = resolveClusterChartFooterH(CLUSTER_CHART_TWAP_GANTT_H);

/** Hit-зона ресайза верхней границы TWAP, px. */
export const CLUSTER_CHART_TWAP_RESIZE_HIT_PX = 6;

/** Шаг горизонтальной сетки в пунктах (1 пункт = 1 tick). */
export const CLUSTER_CHART_H_GRID_POINTS = 50;

/** Ячейка кластера на уровне цены. */
export interface ClusterChartCell {
  /** Объём покупок (лоты) */
  buyQty: number;
  /** Объём продаж (лоты) */
  sellQty: number;
}

/** Столбик кластеров за один бакет ТФ. */
export interface ClusterChartColumn {
  /** Начало бакета, ms */
  bucketStartMs: number;
  /** tickKey → ячейка */
  cells: Map<number, ClusterChartCell>;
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
  /**
   * OI последней сделки бакета с `oi > 0`.
   * Дельта панели = lastOi − lastOi предыдущего бакета.
   */
  lastOi?: number;
}

/** Ширина полоски OHLC слева от ячеек, px. */
export const CLUSTER_CHART_CANDLE_STRIP_W = 4;

/**
 * Нормализует начало 5‑минутного бакета.
 */
export function clusterChartBucketStartMs(
  timeMs: number,
  bucketMs: number = CLUSTER_CHART_BUCKET_MS,
): number {
  if (!(Number.isFinite(timeMs) && timeMs > 0)) return 0;
  const window = Number.isFinite(bucketMs) && bucketMs > 0 ? bucketMs : CLUSTER_CHART_BUCKET_MS;
  return Math.floor(timeMs / window) * window;
}

/**
 * Собирает столбики кластеров (footprint) по сделкам: бакет 5 мин × цена (tick).
 * Возвращает не более maxColumns последних бакетов (справа — самые новые).
 */
export function buildClusterChartColumns(
  trades: readonly ClusterChartTrade[],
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
): ClusterChartColumn[] {
  const tick = options.tick;
  if (!(Number.isFinite(tick) && tick > 0)) return [];
  const bucketMs =
    options.bucketMs != null && Number.isFinite(options.bucketMs) && options.bucketMs > 0
      ? options.bucketMs
      : CLUSTER_CHART_BUCKET_MS;
  const maxColumns =
    options.maxColumns != null && Number.isFinite(options.maxColumns) && options.maxColumns > 0
      ? Math.floor(options.maxColumns)
      : 32;
  const untilMs =
    options.untilMs != null && Number.isFinite(options.untilMs) ? options.untilMs : Number.POSITIVE_INFINITY;

  const byBucket = new Map<number, ClusterChartColumn>();

  // Не сканируем древние сделки вне окна maxColumns (полный день на SI — сотни тысяч тиков).
  let startIdx = 0;
  if (trades.length && Number.isFinite(untilMs) && untilMs < Number.POSITIVE_INFINITY) {
    const lastMs = Math.min(untilMs, trades[trades.length - 1]?.timeMs ?? untilMs);
    const fromMs = lastMs - maxColumns * bucketMs;
    startIdx = findFirstClusterChartTradeIndexAtOrAfter(trades, fromMs);
  } else if (trades.length) {
    const lastMs = trades[trades.length - 1]?.timeMs ?? 0;
    if (lastMs > 0) {
      const fromMs = lastMs - maxColumns * bucketMs;
      startIdx = findFirstClusterChartTradeIndexAtOrAfter(trades, fromMs);
    }
  }

  for (let i = startIdx; i < trades.length; i++) {
    const trade = trades[i]!;
    if (!(trade.timeMs <= untilMs)) continue;
    applyTradeToClusterColumnMap(byBucket, trade, tick, bucketMs);
  }

  return [...byBucket.values()]
    .sort((a, b) => a.bucketStartMs - b.bucketStartMs)
    .slice(-maxColumns);
}

/**
 * Клонирует столбик (cells + объёмы) перед мутацией в инкрементальном apply.
 */
function cloneClusterChartColumn(column: ClusterChartColumn): ClusterChartColumn {
  const cells = new Map<number, { buyQty: number; sellQty: number }>();
  for (const [key, cell] of column.cells) {
    cells.set(key, { buyQty: cell.buyQty, sellQty: cell.sellQty });
  }
  const cloned: ClusterChartColumn = {
    bucketStartMs: column.bucketStartMs,
    cells,
    totalBuy: column.totalBuy,
    totalSell: column.totalSell,
    open: column.open,
    close: column.close,
    high: column.high,
    low: column.low,
  };
  if (column.lastOi != null) {
    cloned.lastOi = column.lastOi;
  }
  return cloned;
}

/**
 * Добавляет одну сделку в map столбиков (создаёт бакет при необходимости).
 */
function applyTradeToClusterColumnMap(
  byBucket: Map<number, ClusterChartColumn>,
  trade: ClusterChartTrade,
  tick: number,
  bucketMs: number,
  cloneOnTouch?: Set<number>,
): void {
  if (!(Number.isFinite(trade.price) && trade.price > 0)) return;
  if (!(Number.isFinite(trade.qty) && trade.qty > 0)) return;
  const bucketStartMs = clusterChartBucketStartMs(trade.timeMs, bucketMs);
  if (!(bucketStartMs > 0)) return;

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
    cloneOnTouch?.add(bucketStartMs);
  } else if (cloneOnTouch && !cloneOnTouch.has(bucketStartMs)) {
    column = cloneClusterChartColumn(column);
    byBucket.set(bucketStartMs, column);
    cloneOnTouch.add(bucketStartMs);
  }

  column.close = trade.price;
  if (trade.price > column.high) column.high = trade.price;
  if (trade.price < column.low) column.low = trade.price;
  if (typeof trade.oi === 'number' && Number.isFinite(trade.oi) && trade.oi > 0) {
    column.lastOi = trade.oi;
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

/**
 * Инкрементально дописывает сделки в уже собранные столбики (live WS).
 * Непересечённые бакеты сохраняют прежние object-ref.
 */
export function applyClusterChartTradesToColumns(
  columns: readonly ClusterChartColumn[],
  trades: readonly ClusterChartTrade[],
  options: {
    /** Шаг цены */
    tick: number;
    /** Ширина бакета, ms */
    bucketMs?: number;
    /** Макс. число столбиков */
    maxColumns?: number;
  },
): ClusterChartColumn[] {
  if (!trades.length) return columns as ClusterChartColumn[];
  const tick = options.tick;
  if (!(Number.isFinite(tick) && tick > 0)) return columns as ClusterChartColumn[];
  const bucketMs =
    options.bucketMs != null && Number.isFinite(options.bucketMs) && options.bucketMs > 0
      ? options.bucketMs
      : CLUSTER_CHART_BUCKET_MS;
  const maxColumns =
    options.maxColumns != null && Number.isFinite(options.maxColumns) && options.maxColumns > 0
      ? Math.floor(options.maxColumns)
      : 32;

  const byBucket = new Map<number, ClusterChartColumn>();
  for (const col of columns) {
    byBucket.set(col.bucketStartMs, col);
  }
  const touched = new Set<number>();
  for (const trade of trades) {
    applyTradeToClusterColumnMap(byBucket, trade, tick, bucketMs, touched);
  }
  if (!touched.size) return columns as ClusterChartColumn[];

  return [...byBucket.values()]
    .sort((a, b) => a.bucketStartMs - b.bucketStartMs)
    .slice(-maxColumns);
}

/**
 * Индекс последней сделки с timeMs ≤ untilMs (−1 если нет).
 */
export function findLastClusterChartTradeIndexAtOrBefore(
  trades: readonly ClusterChartTrade[],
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
export function findFirstClusterChartTradeIndexAtOrAfter(
  trades: readonly ClusterChartTrade[],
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
export function resolveClusterChartColumnCount(availableWidth: number): number {
  if (!(availableWidth >= CLUSTER_CHART_COL_WIDTH)) return 0;
  return Math.floor(availableWidth / CLUSTER_CHART_COL_WIDTH);
}

/**
 * Нормализует число видимых столбиков (зум 1…DEFAULT_COLUMNS).
 */
export function normalizeClusterChartVisibleColumns(value: number): number {
  if (!Number.isFinite(value)) {
    return CLUSTER_CHART_DEFAULT_VISIBLE_COLUMNS;
  }
  return Math.min(
    CLUSTER_CHART_DEFAULT_COLUMNS,
    Math.max(CLUSTER_CHART_MIN_COLUMNS, Math.floor(value)),
  );
}

/**
 * Шаг горизонтального зума кластеров.
 * @param delta −1 зум+ (меньше колонок), +1 зум− (больше колонок)
 */
export function stepClusterChartVisibleColumns(
  current: number,
  delta: number,
): number {
  const step = Number.isFinite(delta) ? Math.sign(delta) : 0;
  if (step === 0) return normalizeClusterChartVisibleColumns(current);
  return normalizeClusterChartVisibleColumns(
    normalizeClusterChartVisibleColumns(current) + step,
  );
}

/**
 * Сколько колонок реально показать в секции при текущем зуме.
 * Колёсико меняет число свечей внутри; ширина секции задаётся drag’ом отдельно.
 */
export function resolveClusterChartVisibleColumns(
  availableWidth: number,
  zoomColumns: number = CLUSTER_CHART_DEFAULT_VISIBLE_COLUMNS,
): number {
  const want = normalizeClusterChartVisibleColumns(zoomColumns);
  if (!(availableWidth >= CLUSTER_CHART_MIN_COL_WIDTH)) return 0;
  return want;
}

/**
 * Ширина секции кластеров по числу колонок секции (поколоночно, drag).
 * Колёсико на ширину не влияет — только на зум свечей внутри.
 */
export function resolveClusterChartSectionWidth(
  columnCount: number = CLUSTER_CHART_DEFAULT_VISIBLE_COLUMNS,
): number {
  return (
    normalizeClusterChartVisibleColumns(columnCount) *
    CLUSTER_CHART_COL_WIDTH
  );
}

/**
 * Число колонок секции по целевой ширине (snap при drag).
 */
export function resolveClusterChartSectionColumnsFromWidth(
  widthPx: number,
): number {
  if (!(Number.isFinite(widthPx) && widthPx > 0)) {
    return CLUSTER_CHART_MIN_COLUMNS;
  }
  return normalizeClusterChartVisibleColumns(
    Math.round(widthPx / CLUSTER_CHART_COL_WIDTH),
  );
}

/**
 * Сколько истории сделок держать для footprint при дефолтном ТФ (N+1 бакет).
 * Для другого ТФ — {@link resolveClusterChartTradeKeepMs}.
 */
export const CLUSTER_CHART_TRADE_KEEP_MS = resolveClusterChartTradeKeepMs(
  CLUSTER_CHART_BUCKET_MS,
);

/** Жёсткий потолок буфера сделок (защита от спама на ликвидных рынках). */
export const CLUSTER_CHART_TRADE_MAX_COUNT = 20_000;

/**
 * Дописывает сделки в буфер footprint и обрезает по времени / размеру.
 * Порядок по `timeMs` ascending (нужен для бинарного поиска playhead).
 */
export function appendClusterChartTrades(
  prev: readonly ClusterChartTrade[],
  batch: readonly ClusterChartTrade[],
  options?: {
    /** Окно хранения, ms */
    keepMs?: number;
    /** «Сейчас» для cutoff */
    nowMs?: number;
    /** Макс. число сделок */
    maxCount?: number;
  },
): ClusterChartTrade[] {
  if (!prev.length && !batch.length) return [];
  const keepMs =
    options?.keepMs != null && Number.isFinite(options.keepMs) && options.keepMs > 0
      ? options.keepMs
      : CLUSTER_CHART_TRADE_KEEP_MS;
  const nowMs =
    options?.nowMs != null && Number.isFinite(options.nowMs) && options.nowMs > 0
      ? options.nowMs
      : Date.now();
  const maxCount =
    options?.maxCount != null && Number.isFinite(options.maxCount) && options.maxCount > 0
      ? Math.floor(options.maxCount)
      : CLUSTER_CHART_TRADE_MAX_COUNT;
  const cutoff = nowMs - keepMs;
  const out: ClusterChartTrade[] = [];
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
