import {
  canvasChartPriceRangeMid,
  computeCanvasChartPriceRange,
  resolveCanvasChartFitPricePxPerUnit,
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

/** Отступ last от края видимой зоны кластеров, px. */
const CLUSTER_CHART_AUTO_FOLLOW_MARGIN_PX = 10;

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
 * Y цены на лестнице: centerPrice рисуется в середине полной высоты панели.
 */
export function resolveClusterChartAutoFollowPriceY(opts: {
  /** Цена */
  price: number;
  /** Центр шкалы */
  center: number;
  /** Полная высота лестницы, px */
  panelHeightPx: number;
  /** Px на единицу цены */
  pxPerPrice: number;
}): number {
  return opts.panelHeightPx / 2 - (opts.price - opts.center) * opts.pxPerPrice;
}

/**
 * Центр шкалы, при котором price оказывается на заданном Y.
 */
function centerForPriceAtY(opts: {
  price: number;
  y: number;
  panelHeightPx: number;
  pxPerPrice: number;
}): number {
  return opts.price - (opts.panelHeightPx / 2 - opts.y) / opts.pxPerPrice;
}

/** Конечная положительная цена. */
function finitePrice(value: number | undefined): number | null {
  return value != null && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Держит last и low/high последней колонки в зоне кластеров над оверлеем Vol/OI/TWAP.
 */
function keepLastAboveIndicators(opts: {
  center: number;
  lastPrice: number;
  lastLow: number;
  lastHigh: number;
  panelHeightPx: number;
  overlayHeightPx: number;
  pxPerPrice: number;
}): number {
  const { lastPrice, lastLow, lastHigh, panelHeightPx, overlayHeightPx, pxPerPrice } = opts;
  if (!(pxPerPrice > 0) || !(panelHeightPx > 0)) return opts.center;
  const usableBottom = Math.max(
    CLUSTER_CHART_AUTO_FOLLOW_MARGIN_PX + 1,
    panelHeightPx - Math.max(0, overlayHeightPx),
  );
  const yMin = CLUSTER_CHART_AUTO_FOLLOW_MARGIN_PX;
  const yMax = Math.max(yMin, usableBottom - CLUSTER_CHART_AUTO_FOLLOW_MARGIN_PX);

  const yOf = (price: number, center: number) =>
    resolveClusterChartAutoFollowPriceY({
      price,
      center,
      panelHeightPx,
      pxPerPrice,
    });

  let center = opts.center;
  const yClose = yOf(lastPrice, center);
  if (yClose < yMin || yClose > yMax) {
    center = centerForPriceAtY({
      price: lastPrice,
      y: yClose < yMin ? yMin : yMax,
      panelHeightPx,
      pxPerPrice,
    });
  }

  const yLow = yOf(lastLow, center);
  if (yLow > yMax) {
    const next = centerForPriceAtY({
      price: lastLow,
      y: yMax,
      panelHeightPx,
      pxPerPrice,
    });
    if (yOf(lastPrice, next) >= yMin) center = next;
  }

  const yHigh = yOf(lastHigh, center);
  if (yHigh < yMin) {
    const next = centerForPriceAtY({
      price: lastHigh,
      y: yMin,
      panelHeightPx,
      pxPerPrice,
    });
    if (yOf(lastPrice, next) <= yMax) center = next;
  }

  return center;
}

/**
 * Автошкала кластеров: полный high/low видимых колонок, fit в зону над индикаторами,
 * last не уходит под Vol/OI/TWAP.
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
  /** Высота оверлея Vol+OI+TWAP, px */
  overlayHeightPx?: number;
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
  const overlayHeightPx =
    opts.overlayHeightPx != null && Number.isFinite(opts.overlayHeightPx)
      ? Math.max(0, opts.overlayHeightPx)
      : 0;
  const usableHeightPx = Math.max(1, panelHeightPx - overlayHeightPx);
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
    panelHeightPx: usableHeightPx,
    priceSpan: span,
    currentPxPerUnit: currentRowH / baseTick,
    minPxPerUnit: minRowH / baseTick,
    maxPxPerUnit: maxRowH / baseTick,
    zoomOutOnly: !keyChanged,
  });
  const rowH = fittedPxPerUnit * baseTick;
  const pxPerPrice = rowH / baseTick;
  const last = visibleCols[visibleCols.length - 1];
  const lastPrice =
    finitePrice(last?.close) ??
    finitePrice(last?.high) ??
    finitePrice(last?.open);
  const lastLow = finitePrice(last?.low) ?? lastPrice;
  const lastHigh = finitePrice(last?.high) ?? lastPrice;

  const mid = canvasChartPriceRangeMid(resolved.range);
  let center = centerForPriceAtY({
    price: mid,
    y: usableHeightPx / 2,
    panelHeightPx,
    pxPerPrice,
  });
  if (lastPrice != null && lastLow != null && lastHigh != null) {
    center = keepLastAboveIndicators({
      center,
      lastPrice,
      lastLow: Math.min(lastLow, lastPrice),
      lastHigh: Math.max(lastHigh, lastPrice),
      panelHeightPx,
      overlayHeightPx,
      pxPerPrice,
    });
  }
  if (!(Number.isFinite(center) && center > 0)) {
    return { range: resolved.range, key: resolved.key, rowH, center: null };
  }
  center = roundClusterChartPriceToTick(center, baseTick);
  if (lastPrice != null && lastLow != null && lastHigh != null) {
    center = keepLastAboveIndicators({
      center,
      lastPrice,
      lastLow: Math.min(lastLow, lastPrice),
      lastHigh: Math.max(lastHigh, lastPrice),
      panelHeightPx,
      overlayHeightPx,
      pxPerPrice,
    });
  }
  if (!(Number.isFinite(center) && center > 0)) {
    return { range: resolved.range, key: resolved.key, rowH, center: null };
  }
  return {
    range: resolved.range,
    key: resolved.key,
    rowH,
    center,
  };
}
