// @ts-nocheck
import { CHART_LARGE_TRADE_DOUBLE_FILL } from '@/ClusterChart/replay-algo-types';
import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import { TW_CHART_THEME_COLORS } from './tw-chart-theme';
import type { TWChartTrendlineOverlay } from './TWChart/types';

/** Bid (buy) → зона поддержки. */
export const CHART_LARGE_SIZE_SUPPORT_COLOR = TW_CHART_THEME_COLORS.success;

/** Ask (sell) → зона сопротивления. */
export const CHART_LARGE_SIZE_RESISTANCE_COLOR = TW_CHART_THEME_COLORS.destructive;

/** TV rectangle.transparency для зон крупнейших sizes (выше = прозрачнее). */
export const CHART_LARGE_SIZE_ZONE_TRANSPARENCY = 78;

/** Ширина группировки по умолчанию, сек. */
export const DEFAULT_LARGEST_SIZE_GROUP_WIDTH_SEC = 300;

/** Высота группировки по умолчанию (абсолютная цена). */
export const DEFAULT_LARGEST_SIZE_GROUP_HEIGHT_PRICE = 50;

/** Мин. ширина, сек. */
export const MIN_LARGEST_SIZE_GROUP_WIDTH_SEC = 1;

/** Макс. ширина, сек (24ч). */
export const MAX_LARGEST_SIZE_GROUP_WIDTH_SEC = 86_400;

/** Мин. высота по цене. */
export const MIN_LARGEST_SIZE_GROUP_HEIGHT_PRICE = 0.00000001;

/** Точка «крупнейшего» size для кластеризации. */
export interface LargestSizeZonePoint {
  /** Время начала бакета, unix sec */
  timeSec: number;
  /**
   * Якорная цена для порога склейки (как маркер L/S):
   * buy → minPrice, sell → maxPrice.
   */
  price: number;
  /** Мин. цена принтов сайза (для отрисовки зоны) */
  minPrice: number;
  /** Макс. цена принтов сайза (для отрисовки зоны) */
  maxPrice: number;
  /** buy = bid/support, sell = ask/resistance */
  side: 'buy' | 'sell';
  /** Объём (лоты / USDT / ₽) */
  volume: number;
}

/** Кластер крупнейших sizes → прямоугольник на графике. */
export interface LargestSizeZone {
  /** buy = поддержка, sell = сопротивление */
  side: 'buy' | 'sell';
  /** Левый край, sec */
  startSec: number;
  /** Правый край, sec */
  endSec: number;
  /** Низ зоны */
  low: number;
  /** Верх зоны */
  high: number;
  /** Число сайзов в кластере */
  count: number;
  /** Суммарный объём */
  totalVolume: number;
}

/**
 * «Крупнейший» (фиолетовый) size: объём ≥ 2× порога «крупной».
 * При baseline ≤ 0 фиолетовых нет (как resolveLargeTradeFillColor).
 */
export function isLargestSizeVolume(volume: number, baselineVolume: number): boolean {
  return baselineVolume > 0 && Number.isFinite(volume) && volume >= baselineVolume * 2;
}

/**
 * Нормализует ширину группировки (сек).
 */
export function sanitizeLargestSizeGroupWidthSec(raw: unknown, fallback = DEFAULT_LARGEST_SIZE_GROUP_WIDTH_SEC): number {
  const n =
    typeof raw === 'number' && Number.isFinite(raw)
      ? raw
      : typeof raw === 'string' && raw.trim() !== ''
        ? Number(raw.replace(',', '.'))
        : fallback;
  if (!Number.isFinite(n) || n < MIN_LARGEST_SIZE_GROUP_WIDTH_SEC) {
    return fallback;
  }
  return Math.min(MAX_LARGEST_SIZE_GROUP_WIDTH_SEC, Math.floor(n));
}

/**
 * Нормализует высоту группировки (цена).
 */
export function sanitizeLargestSizeGroupHeightPrice(
  raw: unknown,
  fallback = DEFAULT_LARGEST_SIZE_GROUP_HEIGHT_PRICE,
): number {
  const n =
    typeof raw === 'number' && Number.isFinite(raw)
      ? raw
      : typeof raw === 'string' && raw.trim() !== ''
        ? Number(raw.replace(',', '.'))
        : fallback;
  if (!Number.isFinite(n) || n < MIN_LARGEST_SIZE_GROUP_HEIGHT_PRICE) {
    return fallback;
  }
  return n;
}

/**
 * Метрика объёма для цвета: лоты или номинал ₽.
 */
export function largestSizeColorMetric(
  hit: Pick<AlorServerSizeHit, 'qty' | 'minPrice' | 'maxPrice'>,
  colorByNotional: boolean,
  lotSize = 1,
): number {
  if (!colorByNotional) return hit.qty;
  if (!(hit.qty > 0)) return 0;
  const lo = Number.isFinite(hit.minPrice) && hit.minPrice > 0 ? hit.minPrice : 0;
  const hi = Number.isFinite(hit.maxPrice) && hit.maxPrice > 0 ? hit.maxPrice : 0;
  const price = lo > 0 && hi > 0 ? (lo + hi) / 2 : lo || hi;
  const lot = Number.isFinite(lotSize) && lotSize > 0 ? lotSize : 1;
  return price > 0 ? hit.qty * lot * price : 0;
}

/**
 * Якорная цена сайза (как у маркера L/S на графике).
 * buy → minPrice, sell → maxPrice.
 */
export function resolveSizeHitAnchorPrice(
  hit: Pick<AlorServerSizeHit, 'minPrice' | 'maxPrice'>,
  side: 'buy' | 'sell',
): number {
  const lo = Number.isFinite(hit.minPrice) && hit.minPrice > 0 ? hit.minPrice : 0;
  const hi = Number.isFinite(hit.maxPrice) && hit.maxPrice > 0 ? hit.maxPrice : 0;
  if (side === 'buy') return lo || hi;
  return hi || lo;
}

/**
 * Фильтрует фиолетовые sizes → точки для кластеризации.
 */
export function collectLargestSizeZonePoints(
  sizes: readonly AlorServerSizeHit[],
  baselineVolume: number,
  colorByNotional = false,
  lotSize = 1,
): LargestSizeZonePoint[] {
  if (sizes.length === 0 || !(baselineVolume > 0)) return [];
  const out: LargestSizeZonePoint[] = [];
  for (const hit of sizes) {
    const volume = largestSizeColorMetric(hit, colorByNotional, lotSize);
    if (!isLargestSizeVolume(volume, baselineVolume)) continue;
    if (!(hit.timeMs > 0)) continue;
    const side = String(hit.side).toLowerCase() === 'sell' ? 'sell' : 'buy';
    const price = resolveSizeHitAnchorPrice(hit, side);
    if (!(price > 0)) continue;
    const lo = Number.isFinite(hit.minPrice) && hit.minPrice > 0 ? hit.minPrice : price;
    const hi = Number.isFinite(hit.maxPrice) && hit.maxPrice > 0 ? hit.maxPrice : price;
    out.push({
      timeSec: Math.floor(hit.timeMs / 1000),
      price,
      minPrice: Math.min(lo, hi),
      maxPrice: Math.max(lo, hi),
      side,
      volume,
    });
  }
  return out;
}

/**
 * Соседи для склейки: в пределах widthSec по времени и heightPrice по якорной цене.
 */
export function areLargestSizesWithinGroupRange(
  a: LargestSizeZonePoint,
  b: LargestSizeZonePoint,
  widthSec: number,
  heightPrice: number,
): boolean {
  return Math.abs(a.timeSec - b.timeSec) <= widthSec && Math.abs(a.price - b.price) <= heightPrice;
}

/**
 * Bbox зоны по реальным сайзам кластера (время/цены принтов), без раздувания до окна.
 * TV rectangle требует endSec > startSec и high > low — при равенстве +1 сек / крошечный ε.
 */
export function buildZoneFromRealSizes(
  group: readonly LargestSizeZonePoint[],
  side: 'buy' | 'sell',
): LargestSizeZone | null {
  if (group.length < 2) return null;
  let startSec = group[0]!.timeSec;
  let endSec = group[0]!.timeSec;
  let low = group[0]!.minPrice;
  let high = group[0]!.maxPrice;
  let totalVolume = 0;
  for (const p of group) {
    if (p.timeSec < startSec) startSec = p.timeSec;
    if (p.timeSec > endSec) endSec = p.timeSec;
    if (p.minPrice < low) low = p.minPrice;
    if (p.maxPrice > high) high = p.maxPrice;
    totalVolume += p.volume;
  }
  if (!(endSec > startSec)) {
    endSec = startSec + 1;
  }
  if (!(high > low)) {
    const eps = Math.max(Math.abs(low) * 1e-8, 1e-8);
    high = low + eps;
  }
  return {
    side,
    startSec,
    endSec,
    low,
    high,
    count: group.length,
    totalVolume,
  };
}

/**
 * Кластеризует крупнейшие sizes: width/height — только порог объединения.
 * Зона рисуется по реальным времени и ценам сайзов (≥2 в кластере).
 */
export function clusterLargestSizeZones(
  points: readonly LargestSizeZonePoint[],
  widthSec: number,
  heightPrice: number,
): LargestSizeZone[] {
  const w = sanitizeLargestSizeGroupWidthSec(widthSec);
  const h = sanitizeLargestSizeGroupHeightPrice(heightPrice);
  if (points.length < 2) return [];

  const zones: LargestSizeZone[] = [];
  for (const side of ['buy', 'sell'] as const) {
    const sidePoints = points.filter((p) => p.side === side);
    if (sidePoints.length < 2) continue;
    zones.push(...clusterSameSideByGroupRange(sidePoints, side, w, h));
  }
  zones.sort((a, b) => a.startSec - b.startSec || a.low - b.low);
  return zones;
}

/**
 * Union-find по порогу width×height; зона = bbox реальных сайзов.
 */
function clusterSameSideByGroupRange(
  points: readonly LargestSizeZonePoint[],
  side: 'buy' | 'sell',
  widthSec: number,
  heightPrice: number,
): LargestSizeZone[] {
  const n = points.length;
  const parent = Array.from({ length: n }, (_, i) => i);

  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root]!;
    let cur = i;
    while (parent[cur] !== root) {
      const next = parent[cur]!;
      parent[cur] = root;
      cur = next;
    }
    return root;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (areLargestSizesWithinGroupRange(points[i]!, points[j]!, widthSec, heightPrice)) {
        unite(i, j);
      }
    }
  }

  const groups = new Map<number, LargestSizeZonePoint[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = groups.get(root);
    if (list) list.push(points[i]!);
    else groups.set(root, [points[i]!]);
  }

  const zones: LargestSizeZone[] = [];
  for (const group of groups.values()) {
    const zone = buildZoneFromRealSizes(group, side);
    if (zone) zones.push(zone);
  }
  return zones;
}

/**
 * Цвет зоны: buy → support (зелёный), sell → resistance (красный).
 */
export function resolveLargestSizeZoneColor(side: 'buy' | 'sell'): string {
  return side === 'buy' ? CHART_LARGE_SIZE_SUPPORT_COLOR : CHART_LARGE_SIZE_RESISTANCE_COLOR;
}

/** Заголовок тултипа зоны поддержки. */
export const LARGEST_SIZE_ZONE_SUPPORT_TITLE = 'Поддержка';

/** Заголовок тултипа зоны сопротивления. */
export const LARGEST_SIZE_ZONE_RESISTANCE_TITLE = 'Сопротивление';

/**
 * Тултип по клику на зону: первая строка — Поддержка / Сопротивление.
 */
export function formatLargestSizeZoneTooltip(zone: LargestSizeZone): string {
  const title =
    zone.side === 'buy' ? LARGEST_SIZE_ZONE_SUPPORT_TITLE : LARGEST_SIZE_ZONE_RESISTANCE_TITLE;
  return [
    title,
    `Сайзов: ${zone.count}`,
    `Объём Σ: ${formatZoneVolume(zone.totalVolume)}`,
    `Цена ${formatZonePrice(zone.low)} – ${formatZonePrice(zone.high)}`,
  ].join('\n');
}

function formatZoneVolume(value: number): string {
  if (!(value > 0)) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${Math.round(value).toLocaleString('ru-RU')}`;
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2);
}

function formatZonePrice(value: number): string {
  if (!(value > 0)) return '—';
  if (value >= 1000) return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  if (value >= 1) return value.toFixed(4).replace(/\.?0+$/, '');
  return value.toPrecision(4);
}

/**
 * Зоны → trendline overlays (верхнее ребро + rectangle zone с рамкой).
 */
export function buildLargestSizeZoneOverlays(params: {
  /** Кластеры */
  zones: readonly LargestSizeZone[];
  /** Тикер ячейки */
  chartTicker: string;
}): TWChartTrendlineOverlay[] {
  const { zones, chartTicker } = params;
  if (zones.length === 0 || !chartTicker.trim()) return [];

  return zones.map((zone, index) => {
    const color = resolveLargestSizeZoneColor(zone.side);
    const kind = zone.side === 'buy' ? 'support' : 'resistance';
    return {
      id: `size-zone:${kind}:${zone.startSec}:${zone.endSec}:${zone.low}:${zone.high}:${index}`,
      points: [
        { time: zone.startSec, price: zone.high },
        { time: zone.endSec, price: zone.high },
      ],
      lineColor: 'rgba(0,0,0,0)',
      lineWidth: 1,
      lineStyle: 0,
      extendRight: false,
      chartTicker,
      zone: {
        endPrice: zone.low,
        fillColor: color,
        transparency: CHART_LARGE_SIZE_ZONE_TRANSPARENCY,
        borderColor: color,
        borderWidth: 2,
      },
      clickTooltip: formatLargestSizeZoneTooltip(zone),
    };
  });
}

/**
 * Полный пайплайн: sizes → фиолетовые → кластеры → overlays.
 */
export function buildLargestSizeZoneOverlaysFromSizes(params: {
  /** Sizes тикера */
  sizes: readonly AlorServerSizeHit[];
  /** Порог «крупной» (фиолетовый при ≥2×) */
  baselineVolume: number;
  /** Ширина окна, сек */
  widthSec: number;
  /** Высота окна, цена */
  heightPrice: number;
  /** Тикер ячейки */
  chartTicker: string;
  /** Номинал ₽ для акций */
  colorByNotional?: boolean;
  /** Лотность */
  lotSize?: number;
}): TWChartTrendlineOverlay[] {
  const points = collectLargestSizeZonePoints(
    params.sizes,
    params.baselineVolume,
    params.colorByNotional === true,
    params.lotSize ?? 1,
  );
  const zones = clusterLargestSizeZones(points, params.widthSec, params.heightPrice);
  return buildLargestSizeZoneOverlays({ zones, chartTicker: params.chartTicker });
}

/** Реэкспорт константы фиолетового фона (для тестов / UI). */
export { CHART_LARGE_TRADE_DOUBLE_FILL };
