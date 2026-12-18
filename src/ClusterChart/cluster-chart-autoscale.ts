import {
  canvasChartPriceRangeMid,
  computeCanvasChartPriceRange,
  resolveCanvasChartCenterKeepingPriceVisible,
  resolveCanvasChartFitPricePxPerUnit,
  resolveCanvasChartPriceCoverage,
  resolveCanvasChartStickyPriceRange,
  type CanvasChartPriceRange,
} from '@/ClusterChart/deps/canvas-chart';
import { roundClusterChartPriceToTick } from './cluster-chart-draw';

/** Колонка кластеров для автошкалы: нужен полный high/low, не только body. */
export interface ClusterChartAutoFollowColumn {
  /** Начало бакета, ms */
  bucketStartMs: number;
  /** Open */
  open: number;
  /** High */
  high: number;
  /** Low */
  low: number;
  /** Close / last */
  close: number;
}

/** Результат авто-follow цены кластерного графика. */
export interface ClusterChartAutoFollowView {
  /** Липкий диапазон текущего окна */
  range: CanvasChartPriceRange | null;
  /** Ключ sticky-окна */
  key: string;
  /** Логический зум: px на базовый тик */
  rowH: number;
  /** Центр шкалы; null — не менять */
  center: number | null;
}

/**
 * Ключ sticky-окна: pan / число колонок / границы, без priceRowH.
 */
export function buildClusterChartAutoFollowKey(opts: {
  /** Первая видимая колонка, ms */
  firstMs: number;
  /** Последняя видимая колонка, ms */
  lastMs: number;
  /** Число видимых колонок данных */
  visibleCount: number;
  /** Скролл от правого края */
  scrollFromEnd: number;
  /** Ёмкость окна в колонках */
  visibleColumnCount: number;
}): string {
  return `${opts.firstMs}:${opts.lastMs}:${opts.visibleCount}:${Math.floor(opts.scrollFromEnd)}:${opts.visibleColumnCount}`;
}

/**
 * Автошкала кластеров: полный high/low видимых колонок, fit зума, last внутри окна.
 * Если диапазон не влезает в min-зум — центр едет за last, а не остаётся на mid.
 */
export function resolveClusterChartAutoFollowView(opts: {
  /** Видимые колонки */
  visibleCols: readonly ClusterChartAutoFollowColumn[];
  /** Предыдущий sticky-диапазон */
  sticky: CanvasChartPriceRange | null;
  /** Ключ предыдущего sticky */
  stickyKey: string;
  /** Высота панели цены, px */
  panelHeightPx: number;
  /** Базовый тик */
  baseTick: number;
  /** Текущий px на базовый тик */
  currentRowH: number;
  /** Мин. px на базовый тик */
  minRowH: number;
  /** Макс. px на базовый тик */
  maxRowH: number;
  /** Скролл от правого края */
  scrollFromEnd: number;
  /** Ёмкость окна в колонках */
  visibleColumnCount: number;
}): ClusterChartAutoFollowView {
  const {
    visibleCols,
    sticky,
    stickyKey,
    panelHeightPx,
    currentRowH,
    minRowH,
    maxRowH,
    scrollFromEnd,
    visibleColumnCount,
  } = opts;
  const baseTick = opts.baseTick > 0 && Number.isFinite(opts.baseTick) ? opts.baseTick : 1;
  if (!visibleCols.length) {
    return { range: sticky, key: stickyKey, rowH: currentRowH, center: null };
  }

  const raw = computeCanvasChartPriceRange(visibleCols);
  const firstMs = visibleCols[0]?.bucketStartMs ?? 0;
  const lastMs = visibleCols[visibleCols.length - 1]?.bucketStartMs ?? 0;
  const nextKey = buildClusterChartAutoFollowKey({
    firstMs,
    lastMs,
    visibleCount: visibleCols.length,
    scrollFromEnd,
    visibleColumnCount,
  });
  const keyChanged = sticky == null || stickyKey !== nextKey;
  const resolved = resolveCanvasChartStickyPriceRange({
    sticky,
    stickyKey,
    nextKey,
    raw,
  });
  if (!resolved.range) {
    return { range: null, key: resolved.key, rowH: currentRowH, center: null };
  }

  const span = Math.max(0, resolved.range.max - resolved.range.min);
  const fittedPxPerUnit = resolveCanvasChartFitPricePxPerUnit({
    panelHeightPx,
    priceSpan: span,
    currentPxPerUnit: currentRowH / baseTick,
    minPxPerUnit: minRowH / baseTick,
    maxPxPerUnit: maxRowH / baseTick,
    zoomOutOnly: !keyChanged,
  });
  const rowH = fittedPxPerUnit * baseTick;
  const coverage = resolveCanvasChartPriceCoverage({
    panelHeightPx,
    pxPerPriceUnit: rowH / baseTick,
  });
  const last = visibleCols[visibleCols.length - 1];
  const lastPrice =
    last != null && Number.isFinite(last.close) && last.close > 0
      ? last.close
      : last != null && Number.isFinite(last.high) && last.high > 0
        ? last.high
        : null;

  let center = canvasChartPriceRangeMid(resolved.range);
  if (lastPrice != null && coverage > 0) {
    center = resolveCanvasChartCenterKeepingPriceVisible({
      center,
      lastPrice,
      coverage,
    });
  }
  if (!(Number.isFinite(center) && center > 0)) {
    return { range: resolved.range, key: resolved.key, rowH, center: null };
  }
  return {
    range: resolved.range,
    key: resolved.key,
    rowH,
    center: roundClusterChartPriceToTick(center, baseTick),
  };
}
