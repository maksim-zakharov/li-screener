// @ts-nocheck
import type {
  AlorServerDensityZone,
  AlorServerDensityZoneLevel,
} from '../../../../api/private-ws/alor-moex.ws-client';
import {
  CHART_ICE_ASK_COLOR,
  CHART_ICE_BID_COLOR,
  CHART_ICE_LABEL_FONT_SIZE,
  CHART_ICE_LABEL_TEXT_COLOR,
  CHART_ICE_ZONE_TRANSPARENCY,
  resolveChartIceLabelBackgroundColor,
} from '../chart-ice-overlays/chart-ice-overlays';
import type { TWChartTrendlineOverlay } from '../../types';
import { resolveChartIceBareSymbol } from '../chart-ice-constants/chart-ice-constants';
import {
  chartTickerSupportsDensityZones,
  densityZoneBarHalfTick,
  densityZoneMergeGapPrice,
  densityZoneStairTick,
  serverDensityZoneMinVolume,
} from '../chart-density-zone-settings/chart-density-zone-settings';

/** TV rectangle.transparency для контура группы (выше = прозрачнее). */
export const CHART_DENSITY_ZONE_TRANSPARENCY = CHART_ICE_ZONE_TRANSPARENCY;

/** Прозрачность горизонтальных баров гистограммы внутри группы. */
export const CHART_DENSITY_ZONE_BAR_TRANSPARENCY = 48;

/** Макс. баров гистограммы на одну группу (крупнейшие по объёму). */
export const MAX_DENSITY_ZONE_BARS_PER_ZONE = 24;

/**
 * Полувысота бара в пунктах SI (minstep = 1).
 * Чуть меньше 0.5, чтобы соседние цены не слипались.
 */
export const DENSITY_ZONE_BAR_HALF_TICK = 0.45;

/**
 * Текст лейбла объёма группы на графике (лоты).
 */
export function formatDensityZoneVolumeLabel(volume: number): string {
  if (!(Number.isFinite(volume) && volume > 0)) return '';
  const rounded = Math.round(volume);
  if (rounded >= 10_000) {
    return rounded.toLocaleString('ru-RU');
  }
  return String(rounded);
}

/**
 * Шаг времени правого края активной зоны (сек).
 * Без snap endSec меняется каждую секунду → fingerprint → recreate всех rectangle в TV.
 */
export const DENSITY_ZONE_ACTIVE_END_SNAP_SEC = 60;

/** Макс. число оверлеев на ячейку (крупнейшие по объёму). */
export const MAX_DENSITY_ZONE_OVERLAYS = 40;

/** Finished старше этого возраста не рисуем (мс). */
export const DENSITY_ZONE_FINISHED_MAX_AGE_MS = 4 * 60 * 60 * 1000;

/**
 * Макс. зазор по цене между соседними зонами одной стороны для склейки на графике
 * (как серверное окно группы = 30 пунктов SI).
 */
export const DENSITY_ZONE_MERGE_GAP_POINTS = 30;

/**
 * Порог стены / размазанной группы SI (лоты) — legacy-константа.
 * Для других тикеров используйте {@link serverDensityZoneMinVolume}.
 */
export const DENSITY_ZONE_DISTRIBUTED_VOLUME = 500;

/**
 * Порог стены/группы для зоны (по symbol зоны или явный).
 */
export function resolveDensityZoneWallVolume(
  zone: Pick<AlorServerDensityZone, 'symbol' | 'volume'> | { symbol?: string },
  wallVolume?: number,
): number {
  if (typeof wallVolume === 'number' && Number.isFinite(wallVolume) && wallVolume > 0) {
    return wallVolume;
  }
  const symbol = 'symbol' in zone ? zone.symbol : undefined;
  return serverDensityZoneMinVolume(symbol);
}

/**
 * Одиночная плотность ≥ порога на одной цене (не склеивать с группами).
 */
export function isDensityZoneWall(
  zone: Pick<AlorServerDensityZone, 'minPrice' | 'maxPrice' | 'volume'> & { symbol?: string },
  wallVolume?: number,
): boolean {
  const threshold = resolveDensityZoneWallVolume(zone, wallVolume);
  if (!(Number.isFinite(zone.volume) && zone.volume >= threshold)) {
    return false;
  }
  if (!(Number.isFinite(zone.minPrice) && Number.isFinite(zone.maxPrice))) {
    return false;
  }
  return zone.maxPrice === zone.minPrice;
}

/**
 * Размазанная группа: сумма > порога и шире одного ценового уровня.
 */
export function isDistributedDensityZoneGroup(
  zone: Pick<AlorServerDensityZone, 'minPrice' | 'maxPrice' | 'volume'> & { symbol?: string },
  wallVolume?: number,
): boolean {
  const threshold = resolveDensityZoneWallVolume(zone, wallVolume);
  if (!(Number.isFinite(zone.volume) && zone.volume > threshold)) {
    return false;
  }
  if (!(Number.isFinite(zone.minPrice) && Number.isFinite(zone.maxPrice))) {
    return false;
  }
  return zone.maxPrice > zone.minPrice;
}

/**
 * Зону рисуем: стена ≥ порога или размазанная группа.
 */
export function isChartDensityZoneEligible(
  zone: Pick<AlorServerDensityZone, 'minPrice' | 'maxPrice' | 'volume'> & { symbol?: string },
  wallVolume?: number,
): boolean {
  return isDensityZoneWall(zone, wallVolume) || isDistributedDensityZoneGroup(zone, wallVolume);
}

/** Зона после фронтовой склейки соседних (для тултипа). */
export interface ChartDensityZoneMerged extends AlorServerDensityZone {
  /** Сколько исходных зон склеили (≥1). */
  mergedCount: number;
}

/**
 * Цвет группы по стороне стакана.
 */
export function resolveDensityZoneSideColor(side: 'bid' | 'ask' | string): string {
  return String(side).toLowerCase() === 'ask' ? CHART_ICE_ASK_COLOR : CHART_ICE_BID_COLOR;
}

/**
 * Тултип по клику на группу.
 */
export function formatDensityZoneTooltip(zone: ChartDensityZoneMerged | AlorServerDensityZone): string {
  const sideLabel = String(zone.side).toLowerCase() === 'ask' ? 'Ask' : 'Bid';
  const status = zone.active ? 'активна' : 'снята';
  const vol =
    zone.volume >= 10_000
      ? Math.round(zone.volume).toLocaleString('ru-RU')
      : String(Math.round(zone.volume));
  const mergedCount = 'mergedCount' in zone && zone.mergedCount > 1 ? zone.mergedCount : 0;
  const volumeLabel = mergedCount > 1 ? `Объём ср.: ${vol}` : `Объём: ${vol}`;
  const title = isDensityZoneWall(zone) ? 'Плотность' : 'Группа плотностей';
  const priceLine =
    zone.minPrice === zone.maxPrice
      ? `Цена ${formatPrice(zone.minPrice)}`
      : `Цена ${formatPrice(zone.minPrice)} – ${formatPrice(zone.maxPrice)}`;
  const lines = [title, `${sideLabel} · ${status}`, priceLine, volumeLabel];
  if (mergedCount > 1) {
    lines.push(`Склеено зон: ${mergedCount}`);
  }
  return lines.join('\n');
}

function formatPrice(value: number): string {
  if (!(value > 0)) return '—';
  if (value >= 1000) return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  return String(value);
}

/**
 * Правый край активной зоны: ceil(now / snap) * snap, чтобы fingerprint
 * не дёргался каждую секунду.
 */
export function resolveDensityZoneActiveEndSec(
  nowMs: number,
  startSec: number,
  snapSec: number = DENSITY_ZONE_ACTIVE_END_SNAP_SEC,
): number {
  const snap = snapSec > 0 ? snapSec : DENSITY_ZONE_ACTIVE_END_SNAP_SEC;
  const nowSec = Math.floor(nowMs / 1000);
  const endSec = Math.ceil(nowSec / snap) * snap;
  return endSec > startSec ? endSec : startSec + 1;
}

/**
 * Фильтр зон для ячейки графика (SI / CNY / CNYRUBF / CNYRUB_TOM / USDRUBF).
 * @param minVolume — мин. сумма объёма на фронте (лоты); 0 = без порога объёма.
 */
export function filterDensityZonesForChart(
  items: readonly AlorServerDensityZone[],
  chartTicker: string,
  minVolume = 0,
  nowMs: number = Date.now(),
): AlorServerDensityZone[] {
  const bare = resolveChartIceBareSymbol(chartTicker);
  if (!bare || !chartTickerSupportsDensityZones(bare)) return [];
  const volumeFloor = Number.isFinite(minVolume) && minVolume > 0 ? minVolume : 0;
  const wallVolume = serverDensityZoneMinVolume(bare);
  return items.filter((item) => {
    if (String(item.symbol).toUpperCase() !== bare) return false;
    if (!(Number.isFinite(item.minPrice) && Number.isFinite(item.maxPrice))) return false;
    if (!(item.maxPrice >= item.minPrice)) return false;
    if (!(item.appearedAtMs > 0) || !(item.volume > 0)) return false;
    if (item.volume < volumeFloor) return false;
    if (!isChartDensityZoneEligible(item, wallVolume)) return false;
    if (!item.active) {
      const finishedAt =
        item.finishedAtMs != null && item.finishedAtMs > 0 ? item.finishedAtMs : item.updatedAtMs;
      if (!(finishedAt > 0) || nowMs - finishedAt > DENSITY_ZONE_FINISHED_MAX_AGE_MS) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Оставляет не больше maxCount зон с наибольшим объёмом.
 */
export function takeLargestDensityZones<T extends AlorServerDensityZone>(
  items: readonly T[],
  maxCount: number = MAX_DENSITY_ZONE_OVERLAYS,
): T[] {
  if (!(maxCount > 0) || items.length <= maxCount) {
    return [...items];
  }
  return [...items]
    .sort((a, b) => b.volume - a.volume || b.appearedAtMs - a.appearedAtMs)
    .slice(0, maxCount);
}

/**
 * Интервал жизни зоны на графике, sec: [start, end].
 * Active → до now; finished → до finishedAt/updatedAt.
 */
export function resolveDensityZoneTimeRangeSec(
  zone: Pick<AlorServerDensityZone, 'appearedAtMs' | 'updatedAtMs' | 'finishedAtMs' | 'active'>,
  nowMs: number,
): { startSec: number; endSec: number } {
  const startSec = Math.floor(zone.appearedAtMs / 1000);
  let endSec: number;
  if (zone.active === true) {
    endSec = Math.floor(nowMs / 1000);
  } else if (zone.finishedAtMs != null && zone.finishedAtMs > 0) {
    endSec = Math.floor(zone.finishedAtMs / 1000);
  } else {
    endSec = Math.floor((zone.updatedAtMs > 0 ? zone.updatedAtMs : zone.appearedAtMs) / 1000);
  }
  if (!(endSec > startSec)) {
    endSec = startSec + 1;
  }
  return { startSec, endSec };
}

/**
 * Зоны на соседних свечах / с пересечением по времени:
 * зазор между интервалами ≤ длительности одной свечи (barSec).
 */
export function areDensityZonesOnNeighborCandles(
  a: Pick<AlorServerDensityZone, 'appearedAtMs' | 'updatedAtMs' | 'finishedAtMs' | 'active'>,
  b: Pick<AlorServerDensityZone, 'appearedAtMs' | 'updatedAtMs' | 'finishedAtMs' | 'active'>,
  nowMs: number,
  barSec: number,
): boolean {
  const bar = barSec > 0 && Number.isFinite(barSec) ? Math.floor(barSec) : 60;
  const ra = resolveDensityZoneTimeRangeSec(a, nowMs);
  const rb = resolveDensityZoneTimeRangeSec(b, nowMs);
  if (ra.endSec >= rb.startSec && rb.endSec >= ra.startSec) {
    return true;
  }
  const gapSec =
    ra.endSec < rb.startSec ? rb.startSec - ra.endSec : ra.startSec - rb.endSec;
  return gapSec <= bar;
}

/**
 * Соседние зоны одной стороны → одна зона, только если:
 * — зазор по цене ≤ gapPoints;
 * — по времени на соседних свечах / пересекаются (зазор ≤ barSec).
 * Union-find: склейка через цепочку соседей.
 */
export function mergeAdjacentDensityZones(
  items: readonly AlorServerDensityZone[],
  gapPoints: number = DENSITY_ZONE_MERGE_GAP_POINTS,
  nowMs: number = Date.now(),
  barSec: number = 60,
): ChartDensityZoneMerged[] {
  if (items.length === 0) return [];
  const gap = Number.isFinite(gapPoints) && gapPoints >= 0 ? gapPoints : DENSITY_ZONE_MERGE_GAP_POINTS;
  const out: ChartDensityZoneMerged[] = [];
  for (const side of ['bid', 'ask'] as const) {
    const sideItems = items
      .filter((item) => String(item.side).toLowerCase() === side)
      .map((item) => normalizeZoneForMerge(item));
    if (sideItems.length === 0) continue;
    out.push(...mergeSideZonesUnionFind(sideItems, gap, nowMs, barSec));
  }
  out.sort((a, b) => a.minPrice - b.minPrice || a.appearedAtMs - b.appearedAtMs);
  return out;
}

/**
 * Union-find склейка одной стороны.
 */
function mergeSideZonesUnionFind(
  sideItems: AlorServerDensityZone[],
  gapPoints: number,
  nowMs: number,
  barSec: number,
): ChartDensityZoneMerged[] {
  const n = sideItems.length;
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
  const unite = (i: number, j: number) => {
    const ri = find(i);
    const rj = find(j);
    if (ri !== rj) parent[rj] = ri;
  };

  for (let i = 0; i < n; i += 1) {
    const a = sideItems[i]!;
    // Стены ≥500 не склеиваем ни с кем — рисуем отдельно.
    if (isDensityZoneWall(a)) continue;
    for (let j = i + 1; j < n; j += 1) {
      const b = sideItems[j]!;
      if (isDensityZoneWall(b)) continue;
      const priceGap = Math.max(0, Math.max(a.minPrice, b.minPrice) - Math.min(a.maxPrice, b.maxPrice));
      // overlapping ranges → priceGap 0; иначе расстояние между отрезками
      if (priceGap > gapPoints) continue;
      if (!areDensityZonesOnNeighborCandles(a, b, nowMs, barSec)) continue;
      unite(i, j);
    }
  }

  const clusters = new Map<number, ChartDensityZoneMerged>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    const item = sideItems[i]!;
    const existing = clusters.get(root);
    if (!existing) {
      clusters.set(root, { ...item, mergedCount: 1 });
      continue;
    }
    clusters.set(root, mergeTwoZones(existing, item));
  }
  return [...clusters.values()];
}

function normalizeZoneForMerge(item: AlorServerDensityZone): AlorServerDensityZone {
  const minPrice = Math.min(item.minPrice, item.maxPrice);
  const maxPrice = Math.max(item.minPrice, item.maxPrice);
  const side = String(item.side).toLowerCase() === 'ask' ? 'ask' : 'bid';
  return { ...item, side, minPrice, maxPrice };
}

function mergeTwoZones(
  a: ChartDensityZoneMerged,
  b: AlorServerDensityZone,
): ChartDensityZoneMerged {
  const appearedAtMs = Math.min(a.appearedAtMs, b.appearedAtMs);
  const updatedAtMs = Math.max(a.updatedAtMs, b.updatedAtMs);
  const active = a.active === true || b.active === true;
  let finishedAtMs: number | null | undefined;
  if (!active) {
    const aFin = a.finishedAtMs != null && a.finishedAtMs > 0 ? a.finishedAtMs : a.updatedAtMs;
    const bFin = b.finishedAtMs != null && b.finishedAtMs > 0 ? b.finishedAtMs : b.updatedAtMs;
    finishedAtMs = Math.max(aFin, bFin);
  } else {
    finishedAtMs = undefined;
  }
  const nextCount = a.mergedCount + 1;
  /** Среднее по исходным зонам (не сумма — иначе соседние свечи раздувают лейбл). */
  const volume = (a.volume * a.mergedCount + b.volume) / nextCount;
  return {
    symbol: a.symbol,
    side: a.side,
    minPrice: Math.min(a.minPrice, b.minPrice),
    maxPrice: Math.max(a.maxPrice, b.maxPrice),
    volume,
    levels: mergeDensityZoneLevels(a.levels, b.levels),
    appearedAtMs,
    updatedAtMs,
    active,
    finishedAtMs,
    mergedCount: nextCount,
  };
}

/**
 * Объединяет уровни гистограммы (сумма объёма на одной цене).
 */
export function mergeDensityZoneLevels(
  a: readonly AlorServerDensityZoneLevel[] | null | undefined,
  b: readonly AlorServerDensityZoneLevel[] | null | undefined,
): AlorServerDensityZoneLevel[] | undefined {
  const byPrice = new Map<number, number>();
  for (const list of [a, b]) {
    if (!list?.length) continue;
    for (const level of list) {
      if (!(Number.isFinite(level.price) && level.price > 0)) continue;
      if (!(Number.isFinite(level.volume) && level.volume > 0)) continue;
      byPrice.set(level.price, (byPrice.get(level.price) ?? 0) + level.volume);
    }
  }
  if (byPrice.size === 0) return undefined;
  return [...byPrice.entries()]
    .map(([price, volume]) => ({ price, volume }))
    .sort((left, right) => left.price - right.price);
}

/**
 * Уровни для баров: топ по объёму, затем по цене снизу вверх.
 */
export function pickDensityZoneHistogramLevels(
  levels: readonly AlorServerDensityZoneLevel[] | null | undefined,
  maxBars: number = MAX_DENSITY_ZONE_BARS_PER_ZONE,
): AlorServerDensityZoneLevel[] {
  if (!levels?.length) return [];
  const cleaned = levels.filter(
    (level) =>
      Number.isFinite(level.price) &&
      level.price > 0 &&
      Number.isFinite(level.volume) &&
      level.volume > 0,
  );
  if (cleaned.length === 0) return [];
  const limit = maxBars > 0 ? maxBars : MAX_DENSITY_ZONE_BARS_PER_ZONE;
  const top =
    cleaned.length <= limit
      ? cleaned
      : [...cleaned].sort((a, b) => b.volume - a.volume || a.price - b.price).slice(0, limit);
  return [...top].sort((a, b) => a.price - b.price);
}

/** Ценовой диапазон с объёмом (одна полоса на зону). */
export interface DensityZoneVolumeBand {
  /** Низ полосы */
  min: number;
  /** Верх полосы */
  max: number;
}

/**
 * Одна полоса по видимым levels гистограммы: [minPrice; maxPrice].
 * Не дробим на полоски — заливка единым блоком, без пустоты до свечи.
 */
export function resolveDensityZoneHistogramVolumeBand(
  levels: readonly AlorServerDensityZoneLevel[] | null | undefined,
): DensityZoneVolumeBand | null {
  const picked = pickDensityZoneHistogramLevels(levels);
  if (picked.length === 0) return null;
  let min = picked[0]!.price;
  let max = picked[0]!.price;
  for (let i = 1; i < picked.length; i += 1) {
    const price = picked[i]!.price;
    if (price < min) min = price;
    if (price > max) max = price;
  }
  return { min, max };
}

/**
 * @deprecated Используй resolveDensityZoneHistogramVolumeBand — одна полоса на зону.
 * Оставлено для совместимости тестов/вызовов: всегда 0 или 1 элемент.
 */
export function clusterDensityZoneVolumeBands(
  levels: readonly AlorServerDensityZoneLevel[] | null | undefined,
): DensityZoneVolumeBand[] {
  const band = resolveDensityZoneHistogramVolumeBand(levels);
  return band ? [band] : [];
}

/**
 * Клип сегментов к полосе объёма (+ pad под толщину бара).
 */
export function clipDensityZoneSegmentsToVolumeBounds(
  segments: readonly DensityZoneStairSegment[],
  bounds: DensityZoneVolumeBand,
  pad: number = DENSITY_ZONE_BAR_HALF_TICK,
): DensityZoneStairSegment[] {
  if (segments.length === 0) return [];
  if (!(Number.isFinite(bounds.min) && Number.isFinite(bounds.max))) return [];
  const padAbs = Number.isFinite(pad) && pad > 0 ? pad : 0;
  const volLow = Math.min(bounds.min, bounds.max) - padAbs;
  const volHigh = Math.max(bounds.min, bounds.max) + padAbs;
  const out: DensityZoneStairSegment[] = [];
  for (const seg of segments) {
    if (!(seg.endSec > seg.startSec)) continue;
    // Стена (minPrice === maxPrice): высота = полоса объёма + pad, иначе clip → 0.
    if (!(seg.high > seg.low + 1e-12)) {
      if (!(volHigh > volLow + 1e-12)) continue;
      out.push({
        startSec: seg.startSec,
        endSec: seg.endSec,
        low: volLow,
        high: volHigh,
      });
      continue;
    }
    const low = Math.max(seg.low, volLow);
    const high = Math.min(seg.high, volHigh);
    if (!(high > low + 1e-12)) continue;
    out.push({ startSec: seg.startSec, endSec: seg.endSec, low, high });
  }
  return out;
}

/**
 * Stair → клип к одной полосе видимого объёма (без дробления на полоски).
 * Без levels — исходные сегменты (стена без levels).
 * @param pad — полувысота полосы вокруг levels (SI 0.45; CNY ~0.00045).
 */
export function applyDensityZoneVolumeBandsToSegments(
  segments: readonly DensityZoneStairSegment[],
  levels: readonly AlorServerDensityZoneLevel[] | null | undefined,
  pad: number = DENSITY_ZONE_BAR_HALF_TICK,
): DensityZoneStairSegment[] {
  if (segments.length === 0) return [];
  const band = resolveDensityZoneHistogramVolumeBand(levels);
  if (!band) {
    return segments.map((seg) => ({ ...seg }));
  }
  return mergeDensityZoneStairSegments(
    clipDensityZoneSegmentsToVolumeBounds(segments, band, pad),
  );
}

/** OHLC-бар для stair-clip (как ChartIceTouchBar). */
export interface DensityZoneStairBar {
  /** Open time, unix sec */
  time: number;
  /** High */
  high: number;
  /** Low */
  low: number;
}

/** Сегмент ступеньки после обрезки по свечам. */
export interface DensityZoneStairSegment {
  /** Левый край, sec */
  startSec: number;
  /** Правый край, sec */
  endSec: number;
  /** Низ остатка зоны */
  low: number;
  /** Верх остатка зоны */
  high: number;
}

/** Шаг SI по умолчанию для отступа края от high/low свечи. */
export const DENSITY_ZONE_STAIR_TICK = 1;

/**
 * Остаток зоны после обновления edge по свече.
 * null — зона полностью проедена.
 */
function resolveDensityZoneStairRemainder(
  isAsk: boolean,
  minPrice: number,
  maxPrice: number,
  edge: number,
): { low: number; high: number } | null {
  if (minPrice === maxPrice) {
    if (isAsk) {
      return edge <= minPrice + 1e-9 ? { low: minPrice, high: maxPrice } : null;
    }
    return edge >= minPrice - 1e-9 ? { low: minPrice, high: maxPrice } : null;
  }
  if (isAsk) {
    if (!(edge < maxPrice - 1e-12)) return null;
    const low = Math.max(minPrice, Math.min(maxPrice, edge));
    if (!(maxPrice > low + 1e-12)) return null;
    return { low, high: maxPrice };
  }
  if (!(edge > minPrice + 1e-12)) return null;
  const high = Math.min(maxPrice, Math.max(minPrice, edge));
  if (!(high > minPrice + 1e-12)) return null;
  return { low: minPrice, high };
}

/**
 * Обрезка зоны по контуру свечей → ступеньки (прямоугольные сегменты).
 *
 * Ask: низ поднимается по runningMax(high) — остаток только над ценой.
 * Bid: верх опускается по runningMin(low) — остаток только под ценой.
 * Без баров / без касания → один полный прямоугольник.
 */
export function buildDensityZoneStairSegments(params: {
  /** bid | ask */
  side: 'bid' | 'ask' | string;
  /** Низ исходной зоны */
  minPrice: number;
  /** Верх исходной зоны */
  maxPrice: number;
  /** Старт зоны, sec */
  startSec: number;
  /** Конец зоны, sec */
  endSec: number;
  /** Свечи графика */
  bars: readonly DensityZoneStairBar[];
  /** Отступ от high/low, пункты */
  tick?: number;
  /** Длительность свечи, sec */
  barSec?: number;
}): DensityZoneStairSegment[] {
  const minPrice = Math.min(params.minPrice, params.maxPrice);
  const maxPrice = Math.max(params.minPrice, params.maxPrice);
  const startSec = params.startSec;
  const endSec = params.endSec;
  if (!(endSec > startSec) || !(maxPrice >= minPrice)) {
    return [];
  }
  const tick =
    typeof params.tick === 'number' && Number.isFinite(params.tick) && params.tick >= 0
      ? params.tick
      : DENSITY_ZONE_STAIR_TICK;
  const isAsk = String(params.side).toLowerCase() === 'ask';
  const barSec =
    typeof params.barSec === 'number' && params.barSec > 0 && Number.isFinite(params.barSec)
      ? Math.floor(params.barSec)
      : 60;

  const bars = [...params.bars]
    .filter(
      (bar) =>
        Number.isFinite(bar.time) &&
        Number.isFinite(bar.high) &&
        Number.isFinite(bar.low) &&
        bar.time < endSec &&
        bar.time + barSec > startSec,
    )
    .sort((a, b) => a.time - b.time);

  if (bars.length === 0) {
    return [{ startSec, endSec, low: minPrice, high: maxPrice }];
  }

  let edge = isAsk ? minPrice : maxPrice;
  const raw: DensityZoneStairSegment[] = [];

  const pushSpan = (from: number, to: number) => {
    const left = Math.max(startSec, from);
    const right = Math.min(endSec, to);
    if (!(right > left)) return;
    const remainder = resolveDensityZoneStairRemainder(isAsk, minPrice, maxPrice, edge);
    if (!remainder) return;
    raw.push({ startSec: left, endSec: right, low: remainder.low, high: remainder.high });
  };

  const firstBarStart = Math.max(startSec, bars[0]!.time);
  if (firstBarStart > startSec) {
    pushSpan(startSec, firstBarStart);
  }

  for (let i = 0; i < bars.length; i += 1) {
    const bar = bars[i]!;
    const nextTime = i + 1 < bars.length ? bars[i + 1]!.time : bar.time + barSec;
    const spanFrom = Math.max(startSec, bar.time);
    const spanTo = Math.min(endSec, Math.max(nextTime, bar.time + 1));

    if (isAsk) {
      if (bar.high + tick > edge) {
        edge = Math.max(edge, bar.high + tick);
      }
    } else if (bar.low - tick < edge) {
      edge = Math.min(edge, bar.low - tick);
    }
    pushSpan(spanFrom, spanTo);
  }

  const lastBar = bars[bars.length - 1]!;
  const tailFrom = Math.max(startSec, lastBar.time + barSec);
  if (tailFrom < endSec) {
    pushSpan(tailFrom, endSec);
  }

  return mergeDensityZoneStairSegments(raw);
}

/**
 * Склеивает соседние сегменты с одинаковым [low; high].
 */
export function mergeDensityZoneStairSegments(
  segments: readonly DensityZoneStairSegment[],
): DensityZoneStairSegment[] {
  if (segments.length === 0) return [];
  const sorted = [...segments].sort((a, b) => a.startSec - b.startSec || a.low - b.low);
  const out: DensityZoneStairSegment[] = [];
  for (const seg of sorted) {
    if (!(seg.endSec > seg.startSec)) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      Math.abs(prev.low - seg.low) < 1e-9 &&
      Math.abs(prev.high - seg.high) < 1e-9 &&
      seg.startSec <= prev.endSec + 1e-9
    ) {
      prev.endSec = Math.max(prev.endSec, seg.endSec);
      continue;
    }
    out.push({ ...seg });
  }
  return out;
}

/**
 * Зоны → trendline overlays (верхнее ребро + rectangle).
 */
export function buildChartDensityZoneOverlays(params: {
  /** Зоны с сервера */
  items: readonly AlorServerDensityZone[];
  /** Тикер ячейки */
  chartTicker: string;
  /** Мин. сумма объёма (лоты) */
  minVolume?: number;
  /** Сейчас, ms (для активных зон) */
  nowMs?: number;
  /** Лимит оверлеев */
  maxOverlays?: number;
  /** Зазор склейки соседних по цене, пункты */
  mergeGapPoints?: number;
  /** Длительность свечи графика, сек (склейка только на соседних свечах) */
  barSec?: number;
  /**
   * Обрезка по свечам (ступеньки). false / нет баров → классический прямоугольник.
   */
  stairClip?: boolean;
  /** OHLC для stair-clip */
  bars?: readonly DensityZoneStairBar[];
}): TWChartTrendlineOverlay[] {
  const { items, chartTicker } = params;
  const nowMs = params.nowMs ?? Date.now();
  const barSec = params.barSec ?? 60;
  const stairClip = params.stairClip === true;
  const bars = params.bars ?? [];
  const filtered = takeLargestDensityZones(
    mergeAdjacentDensityZones(
      filterDensityZonesForChart(items, chartTicker, params.minVolume ?? 0, nowMs),
      params.mergeGapPoints ?? densityZoneMergeGapPrice(chartTicker),
      nowMs,
      barSec,
    ),
    params.maxOverlays ?? MAX_DENSITY_ZONE_OVERLAYS,
  );
  if (filtered.length === 0 || !chartTicker.trim()) return [];

  const volumeFloor = params.minVolume ?? 0;
  const overlays: TWChartTrendlineOverlay[] = [];
  for (const zone of filtered) {
    const startSec = Math.floor(zone.appearedAtMs / 1000);
    const isActive = zone.active === true;
    let endSec: number;
    if (isActive || !(zone.finishedAtMs != null && zone.finishedAtMs > 0)) {
      endSec = resolveDensityZoneActiveEndSec(nowMs, startSec);
    } else {
      endSec = Math.floor(zone.finishedAtMs / 1000);
      if (!(endSec > startSec)) {
        endSec = startSec + 1;
      }
    }
    const low = Math.min(zone.minPrice, zone.maxPrice);
    const high = Math.max(zone.minPrice, zone.maxPrice);
    const color = resolveDensityZoneSideColor(zone.side);
    const isAsk = String(zone.side).toLowerCase() === 'ask';
    const sideKey = isAsk ? 'ask' : 'bid';
    const volumeLabel = formatDensityZoneVolumeLabel(zone.volume);
    const baseZoneId = `density-zone:${sideKey}:${zone.appearedAtMs}:${low}:${high}`;
    const tooltip = formatDensityZoneTooltip(zone);

    const stairTick = densityZoneStairTick(chartTicker);
    const barHalf = densityZoneBarHalfTick(chartTicker);
    const stairSegments: DensityZoneStairSegment[] =
      stairClip && bars.length > 0
        ? buildDensityZoneStairSegments({
            side: zone.side,
            minPrice: low,
            maxPrice: high,
            startSec,
            endSec,
            bars,
            barSec,
            tick: stairTick,
          })
        : [{ startSec, endSec, low, high }];
    const segments = applyDensityZoneVolumeBandsToSegments(
      stairSegments,
      zone.levels,
      barHalf,
    );
    if (segments.length === 0) continue;

    let labelPlaced = false;
    for (const segment of segments) {
      const segLow = segment.low;
      const segHigh = segment.high;
      const labelPrice = isAsk ? segHigh : segLow;
      const wallPad = Math.max(stairTick * 0.01, stairTick);
      const zoneEndPrice =
        segLow === segHigh
          ? isAsk
            ? segLow - wallPad
            : segHigh + wallPad
          : isAsk
            ? segLow
            : segHigh;
      const zoneId =
        segments.length === 1
          ? baseZoneId
          : `${baseZoneId}:stair:${segment.startSec}:${segment.endSec}:${segLow}:${segHigh}`;
      const showLabel = !labelPlaced;
      if (showLabel) labelPlaced = true;
      overlays.push({
        id: zoneId,
        points: [
          { time: segment.startSec, price: labelPrice },
          { time: segment.endSec, price: labelPrice },
        ],
        text: showLabel ? volumeLabel : '',
        lineColor: 'rgba(0,0,0,0)',
        labelBackgroundColor: showLabel
          ? resolveChartIceLabelBackgroundColor(zone.volume, volumeFloor)
          : undefined,
        labelBorderColor: showLabel ? color : undefined,
        labelTextColor: showLabel ? CHART_ICE_LABEL_TEXT_COLOR : undefined,
        labelFontSize: showLabel ? CHART_ICE_LABEL_FONT_SIZE : undefined,
        labelAt: 'start',
        lineWidth: 1,
        lineStyle: 0,
        extendRight: false,
        chartTicker,
        zone: {
          endPrice: zoneEndPrice,
          fillColor: color,
          transparency: CHART_DENSITY_ZONE_TRANSPARENCY,
          borderColor: color,
          borderWidth: 1,
        },
        clickTooltip: tooltip,
      });
      overlays.push(
        ...buildDensityZoneHistogramBarOverlays({
          zone,
          zoneId,
          chartTicker,
          startSec: segment.startSec,
          endSec: segment.endSec,
          color,
          clipLow: segLow,
          clipHigh: segHigh,
        }),
      );
    }
  }
  return overlays;
}

/**
 * Горизонтальные бары объёма по ценам внутри rectangle группы.
 * Длина бара ∝ volume / max(volume) вдоль оси времени зоны.
 */
export function buildDensityZoneHistogramBarOverlays(params: {
  /** Зона (желательно с levels) */
  zone: Pick<AlorServerDensityZone, 'side' | 'minPrice' | 'maxPrice' | 'levels'>;
  /** Id родительской зоны */
  zoneId: string;
  /** Тикер ячейки */
  chartTicker: string;
  /** Левый край, sec */
  startSec: number;
  /** Правый край, sec */
  endSec: number;
  /** Цвет стороны */
  color: string;
  /** Лимит баров */
  maxBars?: number;
  /** Низ клипа сегмента (stair) */
  clipLow?: number;
  /** Верх клипа сегмента (stair) */
  clipHigh?: number;
}): TWChartTrendlineOverlay[] {
  const { zone, zoneId, chartTicker, startSec, endSec, color } = params;
  const zoneLow = Math.min(zone.minPrice, zone.maxPrice);
  const zoneHigh = Math.max(zone.minPrice, zone.maxPrice);
  const low =
    typeof params.clipLow === 'number' && Number.isFinite(params.clipLow)
      ? Math.max(zoneLow, params.clipLow)
      : zoneLow;
  const high =
    typeof params.clipHigh === 'number' && Number.isFinite(params.clipHigh)
      ? Math.min(zoneHigh, params.clipHigh)
      : zoneHigh;
  /** Стена на одной цене — бар не нужен, rectangle уже показывает уровень. */
  if (!(high > low)) {
    return [];
  }
  const levels = pickDensityZoneHistogramLevels(zone.levels, params.maxBars);
  if (levels.length === 0) {
    return [];
  }
  let maxVolume = 0;
  for (const level of levels) {
    if (level.volume > maxVolume) maxVolume = level.volume;
  }
  if (!(maxVolume > 0)) {
    return [];
  }
  const spanSec = Math.max(1, endSec - startSec);
  const half = DENSITY_ZONE_BAR_HALF_TICK;
  const overlays: TWChartTrendlineOverlay[] = [];
  for (const level of levels) {
    if (level.price < low - 1e-9 || level.price > high + 1e-9) {
      continue;
    }
    const ratio = Math.min(1, level.volume / maxVolume);
    const barEndSec = startSec + Math.max(1, Math.round(spanSec * ratio));
    const top = level.price + half;
    const bottom = level.price - half;
    overlays.push({
      id: `${zoneId}:bar:${level.price}`,
      points: [
        { time: startSec, price: top },
        { time: barEndSec, price: top },
      ],
      text: '',
      lineColor: 'rgba(0,0,0,0)',
      lineWidth: 1,
      lineStyle: 0,
      extendRight: false,
      chartTicker,
      zone: {
        endPrice: bottom,
        fillColor: color,
        transparency: CHART_DENSITY_ZONE_BAR_TRANSPARENCY,
        borderWidth: 0,
      },
    });
  }
  return overlays;
}
