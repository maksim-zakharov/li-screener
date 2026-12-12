import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import {
  buildEventTimeLargeTradeChartMarkers,
  type ReplayAlgoChartMarker,
} from '@/ClusterChart/replay-algo-types';
import { usesStockNotionalRUB } from '@/ClusterChart/deps/components/chart-ice-constants';
import {
  CHART_LARGE_SIZE_ZONE_TRANSPARENCY,
  clusterLargestSizeZones,
  collectLargestSizeZonePoints,
  resolveLargestSizeZoneColor,
  type LargestSizeZone,
} from '@/ClusterChart/deps/components/chart-large-size-zones';
import {
  isChartOverlayQuickHidden,
  useChartOverlayQuickHideStore,
} from '@/ClusterChart/deps/components/chart-overlay-quick-hide';
import { chartTickerSupportsTwap, resolveTwapSymbolsForChart } from '@/ClusterChart/deps/components/chart-twap-match';
import {
  getChartTwapTickerSetting,
  useChartTwapSettingsStore,
  type ChartTwapTickerSetting,
} from '@/ClusterChart/deps/components/chart-twap-settings';
import { formatMarkVolume } from '@/ClusterChart/deps/components/chart-bar-marks';
import { resolveTwChartThemeColors, withAlpha } from '@/ClusterChart/deps/components/tw-chart-theme';
import { readCssVar } from '@/ClusterChart/deps/lib/css-color';
import { stockLotSize } from '@/ClusterChart/deps/ScalpingMoexTwaps/stock-lotsizes';
import { largeTradeColorBaseline } from '@/ClusterChart/deps/ScalpingMoexTwaps/twap-filters';
import { SCALPING_PRINT_AGGREGATE_MS } from '@/ClusterChart/deps/Scalping/scalping-print-aggregate-ms';
import type { ClusterChartColumn } from './cluster-chart-build';
import type { ClusterChartTrade } from './cluster-chart-types';


/** Радиус круга L/S на кластерном графике, px. */
export const CLUSTER_CHART_LARGE_TRADE_RADIUS_PX = 8;

/** Зазор круга от high/low колонки (над шортом / под лонгом), px. */
export const CLUSTER_CHART_LARGE_TRADE_COLUMN_GAP_PX = 10;

/** Межстрочный шаг подписи market-ice у кружка A. */
const MARKET_ICE_CAPTION_LINE_PX = 11;

/** Зазор первой строки подписи от края кружка. */
const MARKET_ICE_CAPTION_GAP_PX = 3;

/** Hit-target нарисованного L/S (для тултипа). */
export interface ClusterChartLargeTradePaintHit {
  /** Маркер */
  marker: ReplayAlgoChartMarker;
  /** Центр X, css px */
  x: number;
  /** Центр Y, css px */
  y: number;
  /** Радиус hit, px */
  r: number;
}

/**
 * Индекс колонки, в бакет которой попадает timeMs.
 */
function findClusterChartColumnIndex(
  columns: readonly ClusterChartColumn[],
  timeMs: number,
  bucketMs: number,
): number {
  if (!(timeMs > 0) || !(bucketMs > 0) || !columns.length) return -1;
  let lo = 0;
  let hi = columns.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const col = columns[mid]!;
    const end = col.bucketStartMs + bucketMs;
    if (timeMs < col.bucketStartMs) {
      hi = mid - 1;
      continue;
    }
    if (timeMs >= end) {
      lo = mid + 1;
      continue;
    }
    return mid;
  }
  return -1;
}

/**
 * Нужно ли показывать крупные сделки для тикера (настройки TV + quick-hide).
 */
export function resolveClusterChartLargeTradesEnabled(
  ticker: string,
  setting: ChartTwapTickerSetting | null | undefined = getChartTwapTickerSetting(
    useChartTwapSettingsStore.getState().byTicker,
    ticker,
  ),
  quickHideByTicker = useChartOverlayQuickHideStore.getState().byTicker,
): boolean {
  if (!ticker.trim()) return false;
  if (!chartTickerSupportsTwap(ticker)) return false;
  if (setting?.showLargeTrades !== true) return false;
  if (isChartOverlayQuickHidden(quickHideByTicker, ticker, 'largeTrades')) return false;
  return true;
}

/**
 * Символы для acquire serverTwapsStore.
 */
export function resolveClusterChartLargeTradeInterest(ticker: string): string[] {
  const symbols = resolveTwapSymbolsForChart(ticker);
  return symbols.length > 0 ? symbols : ticker.trim() ? [ticker.trim()] : [];
}

/**
 * Проходит ли сделка порог «крупной» (как largeTradeColorBaseline / TV).
 */
export function passesClusterChartLargeTradeVolume(
  trade: Pick<ClusterChartTrade, 'qty' | 'price'>,
  ticker: string,
  minVolume: number,
): boolean {
  if (!(trade.qty > 0) || !(trade.price > 0)) return false;
  const baseline = largeTradeColorBaseline(ticker, minVolume);
  if (!(baseline > 0)) {
    return minVolume > 0 && trade.qty >= minVolume;
  }
  if (usesStockNotionalRUB(ticker)) {
    const lot = stockLotSize(ticker);
    return trade.qty * lot * trade.price >= baseline;
  }
  return trade.qty >= baseline;
}

/**
 * Крупные сделки из загруженных принтов графика (история / сегодня).
 * Склейка как лента: бакет {@link SCALPING_PRINT_AGGREGATE_MS} × сторона, затем порог объёма.
 */
export function buildClusterChartSizeHitsFromTrades(
  ticker: string,
  trades: readonly ClusterChartTrade[],
  minVolume: number,
  aggregateMs: number = SCALPING_PRINT_AGGREGATE_MS,
): AlorServerSizeHit[] {
  if (!ticker.trim() || !trades.length) return [];
  const windowMs =
    Number.isFinite(aggregateMs) && aggregateMs > 0 ? aggregateMs : SCALPING_PRINT_AGGREGATE_MS;
  interface Bucket {
    timeMs: number;
    side: 'buy' | 'sell';
    qty: number;
    quoteQty: number;
    minPrice: number;
    maxPrice: number;
    count: number;
  }
  const buckets = new Map<string, Bucket>();
  for (const trade of trades) {
    if (!(trade.timeMs > 0) || !(trade.qty > 0) || !(trade.price > 0)) continue;
    if (trade.side !== 'buy' && trade.side !== 'sell') continue;
    const bucket = Math.floor(trade.timeMs / windowMs) * windowMs;
    const key = `${bucket}|${trade.side}`;
    const quoteQty =
      Number.isFinite(trade.quoteQty) && trade.quoteQty > 0
        ? trade.quoteQty
        : trade.qty * trade.price;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        timeMs: bucket,
        side: trade.side,
        qty: trade.qty,
        quoteQty,
        minPrice: trade.price,
        maxPrice: trade.price,
        count: 1,
      });
      continue;
    }
    existing.qty += trade.qty;
    existing.quoteQty += quoteQty;
    existing.count += 1;
    if (trade.price < existing.minPrice) existing.minPrice = trade.price;
    if (trade.price > existing.maxPrice) existing.maxPrice = trade.price;
  }
  const out: AlorServerSizeHit[] = [];
  for (const cluster of buckets.values()) {
    const avgPrice = cluster.qty > 0 ? cluster.quoteQty / cluster.qty : cluster.maxPrice;
    if (!passesClusterChartLargeTradeVolume({ qty: cluster.qty, price: avgPrice }, ticker, minVolume)) {
      continue;
    }
    out.push({
      symbol: ticker,
      timeMs: cluster.timeMs,
      side: cluster.side,
      qty: cluster.qty,
      minPrice: cluster.minPrice,
      maxPrice: cluster.maxPrice,
      count: cluster.count,
    });
  }
  return out.sort((a, b) => a.timeMs - b.timeMs || String(a.side).localeCompare(String(b.side)));
}

/**
 * Объединяет server sizes и локальные принты (без дублей по time|side|qty|price).
 */
export function mergeClusterChartSizeHits(
  serverSizes: readonly AlorServerSizeHit[],
  localSizes: readonly AlorServerSizeHit[],
): AlorServerSizeHit[] {
  if (!serverSizes.length) return localSizes.slice();
  if (!localSizes.length) return serverSizes.slice();
  const seen = new Set<string>();
  const out: AlorServerSizeHit[] = [];
  const push = (hit: AlorServerSizeHit) => {
    const side = String(hit.side).toLowerCase() === 'sell' ? 'sell' : 'buy';
    const key = `${hit.timeMs}|${side}|${hit.qty}|${hit.minPrice}|${hit.maxPrice}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(hit);
  };
  for (const hit of serverSizes) push(hit);
  for (const hit of localSizes) push(hit);
  return out;
}

/**
 * Строит маркеры L/S из уже отфильтрованных sizes.
 * @param bucketMs — ТФ колонки кластера: склейка L/S по этому шагу (0.2s → 200), не по целой секунде.
 */
export function buildClusterChartLargeTradeMarkers(
  ticker: string,
  sizes: readonly AlorServerSizeHit[],
  setting: ChartTwapTickerSetting,
  bucketMs: number = 1_000,
): ReplayAlgoChartMarker[] {
  if (!sizes.length) return [];
  const minVolume = setting.largeTradesMinVolume;
  const baseline = largeTradeColorBaseline(ticker, minVolume);
  const colors = resolveTwChartThemeColors();
  const timeSnapMs =
    Number.isFinite(bucketMs) && bucketMs > 0 ? Math.min(bucketMs, 1_000) : 1_000;
  // На canvas alpha 0.35 почти не видно поверх кластеров — плотнее, чем TV SVG.
  return buildEventTimeLargeTradeChartMarkers(
    sizes.map((hit) => ({
      timeMs: hit.timeMs,
      side: String(hit.side).toLowerCase() === 'sell' ? 'sell' : 'buy',
      qty: hit.qty,
      minPrice: hit.minPrice,
      maxPrice: hit.maxPrice,
      printCount: hit.count,
    })),
    {
      buy: colors.success,
      sell: colors.destructive,
      buyFill: withAlpha(colors.success, 0.82),
      sellFill: withAlpha(colors.destructive, 0.82),
    },
    {
      baselineVolume: baseline,
      colorByNotional: usesStockNotionalRUB(ticker),
      lotSize: stockLotSize(ticker),
      timeSnapMs,
    },
  );
}

/**
 * Зоны крупнейших sizes (≥2×), если включена группировка в настройках TV.
 */
export function buildClusterChartLargeTradeZones(
  ticker: string,
  sizes: readonly AlorServerSizeHit[],
  setting: ChartTwapTickerSetting,
): LargestSizeZone[] {
  if (setting.groupLargestSizes !== true) return [];
  if (sizes.length < 2) return [];
  const baseline = largeTradeColorBaseline(ticker, setting.largeTradesMinVolume);
  const points = collectLargestSizeZonePoints(
    sizes,
    baseline,
    usesStockNotionalRUB(ticker),
    stockLotSize(ticker),
  );
  return clusterLargestSizeZones(
    points,
    setting.largestSizeGroupWidthSec,
    setting.largestSizeGroupHeightPrice,
  );
}

/**
 * X координата по времени сделки внутри видимых колонок.
 */
export function resolveClusterChartTimeX(opts: {
  timeMs: number;
  columns: readonly ClusterChartColumn[];
  bucketMs: number;
  drawLeft: number;
  colW: number;
}): number | null {
  const { timeMs, columns, bucketMs, drawLeft, colW } = opts;
  if (!(timeMs > 0) || !columns.length || !(bucketMs > 0) || !(colW > 0)) return null;
  const first = columns[0];
  const last = columns[columns.length - 1];
  if (!first || !last) return null;
  if (timeMs < first.bucketStartMs || timeMs >= last.bucketStartMs + bucketMs) return null;

  let lo = 0;
  let hi = columns.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const col = columns[mid]!;
    const end = col.bucketStartMs + bucketMs;
    if (timeMs < col.bucketStartMs) {
      hi = mid - 1;
      continue;
    }
    if (timeMs >= end) {
      lo = mid + 1;
      continue;
    }
    const frac = Math.min(1, Math.max(0, (timeMs - col.bucketStartMs) / bucketMs));
    return drawLeft + mid * colW + frac * colW;
  }
  return null;
}

/**
 * Рисует зоны крупнейших sizes (полупрозрачные прямоугольники).
 */
export function drawClusterChartLargeTradeZones(
  ctx: CanvasRenderingContext2D,
  opts: {
    zones: readonly LargestSizeZone[];
    columns: readonly ClusterChartColumn[];
    bucketMs: number;
    drawLeft: number;
    colW: number;
    clusterW: number;
    ladderHeight: number;
    /** price → y (центр строки) или null вне диапазона */
    priceToY: (price: number) => number | null;
  },
): void {
  const { zones, columns, bucketMs, drawLeft, colW, clusterW, ladderHeight, priceToY } = opts;
  if (!zones.length || !columns.length || !(clusterW > 0)) return;

  const alpha = Math.max(0.05, Math.min(0.5, (100 - CHART_LARGE_SIZE_ZONE_TRANSPARENCY) / 100));
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, clusterW, ladderHeight);
  ctx.clip();

  for (const zone of zones) {
    const x1 = resolveClusterChartTimeX({
      timeMs: zone.startSec * 1000,
      columns,
      bucketMs,
      drawLeft,
      colW,
    });
    const x2 = resolveClusterChartTimeX({
      timeMs: zone.endSec * 1000,
      columns,
      bucketMs,
      drawLeft,
      colW,
    });
    if (x1 == null && x2 == null) continue;
    const left = Math.min(x1 ?? drawLeft, x2 ?? drawLeft + columns.length * colW);
    const right = Math.max(x1 ?? drawLeft, x2 ?? drawLeft + columns.length * colW);
    if (!(right > left)) continue;

    const yHigh = priceToY(zone.high);
    const yLow = priceToY(zone.low);
    if (yHigh == null && yLow == null) continue;
    const top = Math.min(yHigh ?? 0, yLow ?? ladderHeight);
    const bottom = Math.max(yHigh ?? 0, yLow ?? 0);
    if (!(bottom > top)) continue;

    const color = resolveLargestSizeZoneColor(zone.side);
    ctx.fillStyle = withAlpha(color, alpha);
    ctx.fillRect(left, top, right - left, bottom - top);
    ctx.strokeStyle = withAlpha(color, Math.min(1, alpha + 0.25));
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left + 0.5, top + 0.5, right - left - 1, bottom - top - 1);
  }
  ctx.restore();
}

/**
 * Координаты L/S: шорт над high колонки, лонг под low (как aboveBar / belowBar).
 */
export function resolveClusterChartLargeTradePaintHits(opts: {
  markers: readonly ReplayAlgoChartMarker[];
  columns: readonly ClusterChartColumn[];
  bucketMs: number;
  drawLeft: number;
  colW: number;
  clusterW: number;
  ladderHeight: number;
  priceToY: (price: number) => number | null;
}): ClusterChartLargeTradePaintHit[] {
  const { markers, columns, bucketMs, drawLeft, colW, clusterW, ladderHeight, priceToY } = opts;
  if (!markers.length || !columns.length || !(clusterW > 0)) return [];
  const radius = CLUSTER_CHART_LARGE_TRADE_RADIUS_PX;
  const gap = radius + CLUSTER_CHART_LARGE_TRADE_COLUMN_GAP_PX;
  const hits: ClusterChartLargeTradePaintHit[] = [];
  for (const marker of markers) {
    const timeMs = marker.hits[0]?.timeMs ?? marker.time * 1000;
    const colIdx = findClusterChartColumnIndex(columns, timeMs, bucketMs);
    if (colIdx < 0) continue;
    const col = columns[colIdx]!;
    const x = drawLeft + colIdx * colW + colW / 2;

    const isBuy = marker.letter === 'L' || marker.position === 'belowBar';
    // Лонг — под всеми кластерами колонки (ниже low); шорт — над high.
    const anchorPrice = isBuy
      ? col.low > 0
        ? col.low
        : marker.price
      : col.high > 0
        ? col.high
        : marker.price;
    if (!(anchorPrice > 0)) continue;

    const yBase = priceToY(anchorPrice);
    if (yBase == null) continue;
    // Ось Y: цена растёт вверх (меньший y).
    const y = isBuy ? yBase + gap : yBase - gap;
    if (y < -radius || y > ladderHeight + radius) continue;
    hits.push({ marker, x, y, r: radius + 2 });
  }
  return hits;
}

/**
 * Hit-test L/S по координате курсора.
 */
export function hitTestClusterChartLargeTrade(
  hits: readonly ClusterChartLargeTradePaintHit[],
  x: number,
  y: number,
): ClusterChartLargeTradePaintHit | null {
  let best: ClusterChartLargeTradePaintHit | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const hit of hits) {
    const dx = x - hit.x;
    const dy = y - hit.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= hit.r && dist < bestDist) {
      best = hit;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Подпись у кружка A/I: Всего / Дисконт|Прострел / Айс|Ответ.
 * Шорт — над кружком, лонг — под кружком.
 */
function drawClusterChartMarketIceCaption(
  ctx: CanvasRenderingContext2D,
  hit: ClusterChartLargeTradePaintHit,
  radius: number,
): void {
  const { marker, x, y } = hit;
  const total =
    marker.iceTotalVolume != null && marker.iceTotalVolume > 0 ? marker.iceTotalVolume : 0;
  if (!(total > 0)) return;
  const sweep =
    marker.iceSweepVolume != null && marker.iceSweepVolume > 0 ? marker.iceSweepVolume : 0;
  const iceFill = sweep > 0 ? Math.max(0, total - sweep) : 0;
  const theme = resolveTwChartThemeColors();
  const isBuy = marker.letter === 'L' || marker.position === 'belowBar';
  const isInsertion = marker.letter === 'I';
  const strikeColor = isBuy ? theme.success : theme.destructive;
  const iceColor = isInsertion
    ? readCssVar('--tmp-f59e0b', '#f59e0b')
    : readCssVar('--tmp-0ea5e9', '#0ea5e9');
  const muted = readCssVar('--tmp-888888', '#888888');
  const sweepLabel = isInsertion ? 'Прострел' : 'Дисконт';
  const fillLabel = isInsertion ? 'Ответ' : 'Айс';

  const lines: Array<{ text: string; color: string }> = [
    { text: `Всего ${formatMarkVolume(total)}`, color: muted },
  ];
  if (sweep > 0) {
    lines.push({ text: `– ${formatMarkVolume(sweep)} ${sweepLabel}`, color: strikeColor });
  }
  if (iceFill > 0) {
    lines.push({ text: `– ${formatMarkVolume(iceFill)} ${fillLabel}`, color: iceColor });
  }

  ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let maxW = 0;
  for (const line of lines) {
    maxW = Math.max(maxW, ctx.measureText(line.text).width);
  }
  /** Блок целиком над/под кружком по центру; строки внутри — влево. */
  const textX = Math.round(x - maxW / 2);
  const edge = radius + MARKET_ICE_CAPTION_GAP_PX;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    // Шорт: строки снизу вверх к кружку (Айс ближе); лонг — сверху вниз от кружка.
    const offset = isBuy
      ? edge + MARKET_ICE_CAPTION_LINE_PX * (i + 0.5)
      : -(edge + MARKET_ICE_CAPTION_LINE_PX * (lines.length - i - 0.5));
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, textX, y + offset);
  }
}

/**
 * Рисует круги L/S/A: лонг под колонкой, шорт над колонкой.
 * У A — подпись Всего/Дисконт/Айс над (шорт) или под (лонг) кружком.
 * @returns hit-targets для тултипа
 */
export function drawClusterChartLargeTradeMarkers(
  ctx: CanvasRenderingContext2D,
  opts: {
    markers: readonly ReplayAlgoChartMarker[];
    columns: readonly ClusterChartColumn[];
    bucketMs: number;
    drawLeft: number;
    colW: number;
    clusterW: number;
    ladderHeight: number;
    /** price → y (центр строки) или null вне диапазона */
    priceToY: (price: number) => number | null;
  },
): ClusterChartLargeTradePaintHit[] {
  const hits = resolveClusterChartLargeTradePaintHits(opts);
  if (!hits.length) return hits;

  const radius = CLUSTER_CHART_LARGE_TRADE_RADIUS_PX;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, opts.clusterW, opts.ladderHeight);
  ctx.clip();
  ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const hit of hits) {
    const { marker, x, y } = hit;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = marker.fillColor;
    ctx.fill();
    ctx.strokeStyle = marker.textColor;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = marker.textColor;
    ctx.fillText(marker.letter, x, y + 0.5);

    if (marker.letter === 'A' || marker.letter === 'I') {
      drawClusterChartMarketIceCaption(ctx, hit, radius);
    }
  }
  ctx.restore();
  return hits;
}
