/**
 * Общий ценовой диапазон канвас-графика: pad, stable (без скачка на last), sticky expand.
 * Используется screener candles и cluster footprint.
 */

/** Ценовой диапазон [min, max]. */
export interface CanvasChartPriceRange {
  /** Низ шкалы */
  min: number;
  /** Верх шкалы */
  max: number;
}

/** OHLC-бар для stable-диапазона (свеча / колонка кластеров). */
export interface CanvasChartOhlcBar {
  /** Open */
  open: number;
  /** High */
  high: number;
  /** Low */
  low: number;
  /** Close */
  close: number;
}

/** Доля pad от span по умолчанию (как у screener canvas). */
export const CANVAS_CHART_PRICE_RANGE_PAD_RATIO = 0.04;

/**
 * Мин/макс по high/low с pad. При min===max — симметричный запас.
 */
export function computeCanvasChartPriceRange(
  bars: readonly { high: number; low: number }[],
  padRatio: number = CANVAS_CHART_PRICE_RANGE_PAD_RATIO,
): CanvasChartPriceRange | null {
  if (bars.length === 0) return null;
  let min = bars[0]!.low;
  let max = bars[0]!.high;
  for (let i = 1; i < bars.length; i += 1) {
    const b = bars[i]!;
    if (b.low < min) min = b.low;
    if (b.high > max) max = b.high;
  }
  if (!(Number.isFinite(min) && Number.isFinite(max))) return null;
  if (min === max) {
    const pad = Math.abs(min) * 0.001 || 1;
    return { min: min - pad, max: max + pad };
  }
  const span = max - min;
  const pad = span * (padRatio >= 0 && Number.isFinite(padRatio) ? padRatio : CANVAS_CHART_PRICE_RANGE_PAD_RATIO);
  return { min: min - pad, max: max + pad };
}

/**
 * Диапазон: закрытые бары (с pad) + body текущего только как expand.
 * Фитили last не двигают шкалу на каждом тике.
 */
export function computeCanvasChartPriceRangeStable(
  bars: readonly CanvasChartOhlcBar[],
  padRatio: number = CANVAS_CHART_PRICE_RANGE_PAD_RATIO,
): CanvasChartPriceRange | null {
  if (bars.length === 0) return null;
  if (bars.length === 1) {
    const b = bars[0]!;
    const lo = Math.min(b.open, b.close, b.low);
    const hi = Math.max(b.open, b.close, b.high);
    return computeCanvasChartPriceRange([{ low: lo, high: hi }], padRatio);
  }
  const closedRange = computeCanvasChartPriceRange(bars.slice(0, -1), padRatio);
  if (!closedRange) return null;
  const last = bars[bars.length - 1]!;
  const bodyLow = Math.min(last.open, last.close);
  const bodyHigh = Math.max(last.open, last.close);
  return {
    min: Math.min(closedRange.min, bodyLow),
    max: Math.max(closedRange.max, bodyHigh),
  };
}

/**
 * Липкий авто-диапазон: при том же ключе окна только расширяем, не сужаем.
 */
export function expandCanvasChartPriceRangeSticky(
  previous: CanvasChartPriceRange | null,
  next: CanvasChartPriceRange | null,
): CanvasChartPriceRange | null {
  if (!next) return previous;
  if (!previous) return next;
  return {
    min: Math.min(previous.min, next.min),
    max: Math.max(previous.max, next.max),
  };
}

/**
 * Объединяет два ценовых диапазона.
 */
export function mergeCanvasChartPriceRanges(
  a: CanvasChartPriceRange | null,
  b: CanvasChartPriceRange | null,
): CanvasChartPriceRange | null {
  if (!a) return b;
  if (!b) return a;
  return { min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) };
}

/**
 * Sticky-состояние: при смене ключа окна — полный reset на raw, иначе только expand.
 */
export function resolveCanvasChartStickyPriceRange(opts: {
  /** Предыдущий липкий диапазон */
  sticky: CanvasChartPriceRange | null;
  /** Ключ предыдущего окна */
  stickyKey: string;
  /** Ключ текущего окна (pan / visible count / scale / границы) */
  nextKey: string;
  /** Сырой stable-диапазон текущего среза */
  raw: CanvasChartPriceRange | null;
}): { range: CanvasChartPriceRange | null; key: string } {
  const { sticky, stickyKey, nextKey, raw } = opts;
  if (!raw) {
    return { range: null, key: '' };
  }
  if (sticky == null || stickyKey !== nextKey) {
    return { range: raw, key: nextKey };
  }
  return { range: expandCanvasChartPriceRangeSticky(sticky, raw), key: stickyKey };
}

/**
 * Середина ценового диапазона.
 */
export function canvasChartPriceRangeMid(range: CanvasChartPriceRange): number {
  return (range.min + range.max) / 2;
}

/**
 * Сколько единиц цены покрывает панель при заданном px на единицу цены.
 * `pxPerPriceUnit` = высота_строки / шаг_цены (например priceRowH / baseTick).
 */
export function resolveCanvasChartPriceCoverage(opts: {
  /** Высота панели, px */
  panelHeightPx: number;
  /** Пикселей на 1.0 единицы цены */
  pxPerPriceUnit: number;
}): number {
  const h = opts.panelHeightPx > 0 && Number.isFinite(opts.panelHeightPx) ? opts.panelHeightPx : 0;
  const px = opts.pxPerPriceUnit > 0 && Number.isFinite(opts.pxPerPriceUnit) ? opts.pxPerPriceUnit : 0;
  if (!(h > 0) || !(px > 0)) return 0;
  return h / px;
}

/**
 * Сдвигает центр шкалы, если цена вышла за видимое окно.
 * Нужен кластерам: при min-зуме весь диапазон может не влезть, mid оставляет last за краем.
 */
export function resolveCanvasChartCenterKeepingPriceVisible(opts: {
  /** Текущий центр шкалы */
  center: number;
  /** Цена, которую нужно удержать в окне */
  lastPrice: number;
  /** Сколько единиц цены покрывает панель */
  coverage: number;
  /** Доля coverage как внутренний отступ от края (дефолт 0.08) */
  marginRatio?: number;
}): number {
  const { center, lastPrice, coverage } = opts;
  if (!(coverage > 0) || !Number.isFinite(center) || !Number.isFinite(lastPrice)) {
    return center;
  }
  const marginRatio =
    opts.marginRatio != null && opts.marginRatio >= 0 && opts.marginRatio < 0.5
      ? opts.marginRatio
      : 0.08;
  const half = coverage / 2;
  const margin = coverage * marginRatio;
  const top = center + half - margin;
  const bottom = center - half + margin;
  if (lastPrice > top) return lastPrice - half + margin;
  if (lastPrice < bottom) return lastPrice + half - margin;
  return center;
}

/**
 * Логический зум (px на единицу цены), чтобы span уместился в панель.
 * При follow: обычно только zoom-out относительно current (не сужаем чужой зум).
 */
export function resolveCanvasChartFitPricePxPerUnit(opts: {
  /** Высота панели, px */
  panelHeightPx: number;
  /** Диапазон цены, который нужно показать */
  priceSpan: number;
  /** Текущий зум, px / unit */
  currentPxPerUnit: number;
  /** Мин. зум */
  minPxPerUnit: number;
  /** Макс. зум */
  maxPxPerUnit: number;
  /**
   * Доля панели под данные (остальное — поля).
   * Дефолт 0.92 — как pad у screener при scale=1.
   */
  fillRatio?: number;
  /**
   * true — только уменьшать px (zoom out), не увеличивать относительно current.
   * false — подогнать ровно под span (double-click / смена окна).
   */
  zoomOutOnly?: boolean;
}): number {
  const h = opts.panelHeightPx > 0 && Number.isFinite(opts.panelHeightPx) ? opts.panelHeightPx : 0;
  const span = opts.priceSpan > 0 && Number.isFinite(opts.priceSpan) ? opts.priceSpan : 0;
  const minPx = opts.minPxPerUnit > 0 ? opts.minPxPerUnit : 1;
  const maxPx = opts.maxPxPerUnit > minPx ? opts.maxPxPerUnit : minPx;
  const cur = Number.isFinite(opts.currentPxPerUnit) ? opts.currentPxPerUnit : minPx;
  const fill =
    opts.fillRatio != null && opts.fillRatio > 0 && opts.fillRatio <= 1 ? opts.fillRatio : 0.92;

  let next = cur;
  if (h > 0 && span > 0) {
    const fitted = (h * fill) / span;
    next = opts.zoomOutOnly === false ? fitted : Math.min(cur, fitted);
  }
  return Math.max(minPx, Math.min(maxPx, next));
}
