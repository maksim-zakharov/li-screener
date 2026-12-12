// @ts-nocheck
import type { AlorServerDensityZone } from '../../api/private-ws/alor-moex.ws-client';
import {
  CHART_DENSITY_ZONE_BACKEND_SYMBOL,
  DEFAULT_CHART_DENSITY_ZONE_MIN_VOLUME,
  SERVER_DENSITY_ZONE_MIN_VOLUME,
  chartTickerSupportsDensityZones,
  densityZoneMergeGapPrice,
  densityZonePointSize,
  serverDensityZoneMinVolume,
  type ChartDensityZoneSetting,
} from '../../components/TWChart/modules/chart-density-zone-settings/chart-density-zone-settings';
import {
  buildChartDensityZonePaintModels,
  type ChartDensityZonePaintModel,
} from '../../components/TWChart/modules/chart-density-zone-canvas/chart-density-zone-canvas';
import {
  MAX_DENSITY_ZONE_OVERLAYS,
  filterDensityZonesForChart,
  formatDensityZoneVolumeLabel,
  isChartDensityZoneEligible,
  mergeAdjacentDensityZones,
  takeLargestDensityZones,
  type DensityZoneStairBar,
} from '../../components/TWChart/modules/chart-density-zone-overlays/chart-density-zone-overlays';
import { resolveChartIceBareSymbol } from '../../components/TWChart/modules/chart-ice-constants/chart-ice-constants';
import { normalizeChartIceBarSec } from '../../components/TWChart/modules/chart-ice-overlays/chart-ice-overlays';
import type { ReplayTimelineEvent } from './replay-api';
import { mapReplayOrderbookToScalping, replayEventTimeMs } from './replay-map';
import {
  buildDensityZoneSegmentLevels,
  resolveDensityZoneSegmentLabelBackground,
  type DensityZoneSegment,
} from '../../lwc-plugins/density-zone-segments';
import {
  collectReplayIceV2BookFrames,
  normalizeReplayIceV2Side,
  type ReplayIceV2BookFrame,
  type ReplayIceV2BookLevel,
} from './replay-ice-v2';
import type { ReplayTradeCandle } from './replay-trades-candles';

/** Ширина группы в пунктах SI (как Go `densityzone.RangePoints`). */
export const REPLAY_DENSITY_ZONE_RANGE_POINTS = 30;

/** Порог суммы группы / стены, лоты (как Go `MinGroupVolume` / `MaxLevelVolume`). */
export const REPLAY_DENSITY_ZONE_MIN_VOLUME = SERVER_DENSITY_ZONE_MIN_VOLUME;

/** Шаг пункта SI. */
export const REPLAY_DENSITY_ZONE_POINT_SIZE = 1;

/** Макс. ширина группы в цене. */
export const REPLAY_DENSITY_ZONE_RANGE_PRICE =
  REPLAY_DENSITY_ZONE_RANGE_POINTS * REPLAY_DENSITY_ZONE_POINT_SIZE;

/** Уровень стакана для кластеризации. */
export interface ReplayDensityZoneBookLevel {
  /** Сторона */
  side: 'bid' | 'ask';
  /** Цена */
  price: number;
  /** Объём */
  volume: number;
}

/** Кластер / группа. */
export interface ReplayDensityZoneCluster {
  /** Сторона */
  side: 'bid' | 'ask';
  /** Нижняя цена */
  minPrice: number;
  /** Верхняя цена */
  maxPrice: number;
  /** Сумма объёмов */
  volume: number;
  /** Уровни внутри */
  levels: ReplayDensityZoneBookLevel[];
}

/** Зона дня (паритет `AlorServerDensityZone`). */
export interface ReplayDensityZone {
  /** Тикер */
  symbol: string;
  /** Сторона */
  side: 'bid' | 'ask';
  /** Нижняя цена */
  minPrice: number;
  /** Верхняя цена */
  maxPrice: number;
  /** Пиковый объём */
  volume: number;
  /** Уровни */
  levels: ReplayDensityZoneBookLevel[];
  /** Появление, ms */
  appearedAtMs: number;
  /** Обновление, ms */
  updatedAtMs: number;
  /** Активна */
  active: boolean;
  /** Снята, ms */
  finishedAtMs?: number | null;
}

/**
 * Порог фильтра на реплее: TV-дефолт SI 2000 не поднимаем — показываем от серверного,
 * пока пользователь явно не задал другой minVolume в настройках тикера.
 */
export function resolveReplayDensityZoneMinVolume(
  setting: ChartDensityZoneSetting,
  hasTickerOverride: boolean,
  ticker: string | null | undefined = CHART_DENSITY_ZONE_BACKEND_SYMBOL,
): number {
  const serverFloor = serverDensityZoneMinVolume(ticker);
  if (hasTickerOverride) {
    return Math.max(serverFloor, Math.floor(setting.minVolume));
  }
  if (
    resolveChartIceBareSymbol(ticker) === 'SI-12.26' &&
    setting.minVolume === DEFAULT_CHART_DENSITY_ZONE_MIN_VOLUME
  ) {
    return serverFloor;
  }
  return Math.max(serverFloor, Math.floor(setting.minVolume));
}

/**
 * Тикер поддерживает группы плотностей на реплее.
 */
export function replayTickerSupportsDensityZones(ticker: string | null | undefined): boolean {
  return chartTickerSupportsDensityZones(ticker);
}

/**
 * RangePrice / порог для локального трекера реплея.
 */
export function resolveReplayDensityZoneTrackerParams(symbol: string): {
  rangePrice: number;
  minVolume: number;
} {
  const bare = resolveChartIceBareSymbol(symbol) ?? symbol;
  return {
    rangePrice: REPLAY_DENSITY_ZONE_RANGE_POINTS * densityZonePointSize(bare),
    minVolume: serverDensityZoneMinVolume(bare),
  };
}

function zoneKey(side: 'bid' | 'ask', minPrice: number, maxPrice: number): string {
  return `${side}|${minPrice}|${maxPrice}`;
}

function zonesFingerprint(items: readonly ReplayDensityZone[]): string {
  if (items.length === 0) return '';
  return items
    .map(
      (item) =>
        `${item.side}|${item.minPrice}|${item.maxPrice}|${item.volume}|${item.appearedAtMs}`,
    )
    .sort()
    .join(';');
}

function zoneLevelsFromCluster(cluster: ReplayDensityZoneCluster): ReplayDensityZoneBookLevel[] {
  return cluster.levels
    .filter((level) => level.price > 0 && level.volume > 0)
    .map((level) => ({ side: level.side, price: level.price, volume: level.volume }));
}

/**
 * Кластеризация уровней — порт `densityzone.ClusterLevelsWithCaps`.
 */
export function clusterReplayDensityZoneLevels(
  levels: readonly ReplayDensityZoneBookLevel[],
  rangePrice: number = REPLAY_DENSITY_ZONE_RANGE_PRICE,
  minVolume: number = REPLAY_DENSITY_ZONE_MIN_VOLUME,
  maxLevelVolume: number = REPLAY_DENSITY_ZONE_MIN_VOLUME,
): ReplayDensityZoneCluster[] {
  if (!(rangePrice > 0) || !(minVolume > 0) || !(maxLevelVolume > 0)) return [];
  const bySide: Record<'bid' | 'ask', ReplayDensityZoneBookLevel[]> = { bid: [], ask: [] };
  for (const level of levels) {
    const side = normalizeReplayIceV2Side(level.side);
    if (!side || !(level.price > 0) || !(level.volume > 0)) continue;
    bySide[side].push({ side, price: level.price, volume: level.volume });
  }
  return [
    ...clusterReplayDensityZoneSide(bySide.bid, rangePrice, minVolume, maxLevelVolume),
    ...clusterReplayDensityZoneSide(bySide.ask, rangePrice, minVolume, maxLevelVolume),
  ];
}

function clusterReplayDensityZoneSide(
  levels: readonly ReplayDensityZoneBookLevel[],
  rangePrice: number,
  minVolume: number,
  maxLevelVolume: number,
): ReplayDensityZoneCluster[] {
  if (levels.length === 0) return [];
  const sorted = [...levels].sort((a, b) => {
    if (a.price === b.price) return b.volume - a.volume;
    return a.price - b.price;
  });
  const merged: ReplayDensityZoneBookLevel[] = [];
  for (const level of sorted) {
    const last = merged[merged.length - 1];
    if (last && last.price === level.price) {
      last.volume += level.volume;
      continue;
    }
    merged.push({ ...level });
  }

  const out: ReplayDensityZoneCluster[] = [];
  const small: ReplayDensityZoneBookLevel[] = [];
  for (const level of merged) {
    if (level.volume >= maxLevelVolume) {
      out.push({
        side: level.side,
        minPrice: level.price,
        maxPrice: level.price,
        volume: level.volume,
        levels: [{ ...level }],
      });
      continue;
    }
    small.push(level);
  }
  out.push(...clusterSmallReplayDensityZoneLevels(small, rangePrice, minVolume));
  out.sort((a, b) => {
    if (a.side !== b.side) return a.side < b.side ? -1 : 1;
    return a.minPrice - b.minPrice;
  });
  return out;
}

function clusterSmallReplayDensityZoneLevels(
  levels: readonly ReplayDensityZoneBookLevel[],
  rangePrice: number,
  minVolume: number,
): ReplayDensityZoneCluster[] {
  if (levels.length === 0) return [];
  const used = levels.map(() => false);
  const out: ReplayDensityZoneCluster[] = [];
  for (;;) {
    let bestLeft = -1;
    let bestRight = -1;
    let bestSum = 0;
    let bestWidth = 0;
    for (let left = 0; left < levels.length; left += 1) {
      if (used[left]) continue;
      let sum = 0;
      for (let right = left; right < levels.length; right += 1) {
        if (used[right]) break;
        const width = levels[right]!.price - levels[left]!.price;
        if (width > rangePrice) break;
        sum += levels[right]!.volume;
        if (sum <= minVolume) continue;
        const better =
          bestLeft < 0 ||
          sum > bestSum ||
          (sum === bestSum && width < bestWidth) ||
          (sum === bestSum && width === bestWidth && left < bestLeft);
        if (better) {
          bestLeft = left;
          bestRight = right;
          bestSum = sum;
          bestWidth = width;
        }
      }
    }
    if (bestLeft < 0) break;
    const clusterLevels: ReplayDensityZoneBookLevel[] = [];
    for (let i = bestLeft; i <= bestRight; i += 1) {
      clusterLevels.push(levels[i]!);
      used[i] = true;
    }
    out.push({
      side: levels[bestLeft]!.side,
      minPrice: levels[bestLeft]!.price,
      maxPrice: levels[bestRight]!.price,
      volume: bestSum,
      levels: clusterLevels,
    });
  }
  return out;
}

/**
 * Трекер групп — порт `densityzone.Tracker`.
 */
export class ReplayDensityZoneTracker {
  private readonly _symbol: string;
  private readonly _rangePrice: number;
  private readonly _minVolume: number;
  private _zones = new Map<string, ReplayDensityZone>();

  constructor(
    symbol: string = CHART_DENSITY_ZONE_BACKEND_SYMBOL,
    rangePrice?: number,
    minVolume?: number,
  ) {
    const bare = (symbol.trim() || CHART_DENSITY_ZONE_BACKEND_SYMBOL).toUpperCase();
    const defaults = resolveReplayDensityZoneTrackerParams(bare);
    this._symbol = bare;
    this._rangePrice =
      rangePrice != null && rangePrice > 0 ? rangePrice : defaults.rangePrice;
    this._minVolume =
      minVolume != null && minVolume > 0 ? minVolume : defaults.minVolume;
  }

  /** Сброс. */
  reset(): void {
    this._zones = new Map();
  }

  /**
   * Обновляет группы по полному снимку стакана.
   */
  onBook(
    levels: readonly ReplayDensityZoneBookLevel[],
    nowMs: number,
  ): { items: ReplayDensityZone[]; changed: boolean } {
    const before = zonesFingerprint(this.snapshotActive());
    const clusters = clusterReplayDensityZoneLevels(
      levels,
      this._rangePrice,
      this._minVolume,
      this._minVolume,
    );
    const present = new Map<string, ReplayDensityZoneCluster>();
    for (const cluster of clusters) {
      present.set(zoneKey(cluster.side, cluster.minPrice, cluster.maxPrice), cluster);
    }

    for (const [key, cluster] of present) {
      const existing = this._zones.get(key);
      if (!existing) {
        this._zones.set(key, this.newActiveZone(cluster, nowMs));
        continue;
      }
      if (existing.active) {
        if (cluster.volume > existing.volume) {
          existing.volume = cluster.volume;
        }
        existing.levels = zoneLevelsFromCluster(cluster);
        existing.updatedAtMs = nowMs;
        continue;
      }
      this.archiveFinished(key, existing);
      this._zones.set(key, this.newActiveZone(cluster, nowMs));
    }

    for (const [key, existing] of [...this._zones.entries()]) {
      if (!existing.active) continue;
      if (present.has(key)) continue;
      this.finishActive(key, existing, nowMs);
    }

    const items = this.dayZones();
    return { items, changed: zonesFingerprint(this.snapshotActive()) !== before };
  }

  /** Активные + finished за день. */
  dayZones(): ReplayDensityZone[] {
    return [...this._zones.values()].map((zone) => ({ ...zone, levels: [...zone.levels] }));
  }

  private snapshotActive(): ReplayDensityZone[] {
    return [...this._zones.values()].filter((zone) => zone.active);
  }

  private newActiveZone(cluster: ReplayDensityZoneCluster, nowMs: number): ReplayDensityZone {
    return {
      symbol: this._symbol,
      side: cluster.side,
      minPrice: cluster.minPrice,
      maxPrice: cluster.maxPrice,
      volume: cluster.volume,
      levels: zoneLevelsFromCluster(cluster),
      appearedAtMs: nowMs,
      updatedAtMs: nowMs,
      active: true,
      finishedAtMs: null,
    };
  }

  private finishActive(key: string, existing: ReplayDensityZone, nowMs: number): void {
    if (!existing.active) return;
    existing.updatedAtMs = nowMs;
    existing.active = false;
    existing.finishedAtMs = nowMs;
    this.archiveFinished(key, existing);
    this._zones.delete(key);
  }

  private archiveFinished(activeKey: string, finished: ReplayDensityZone): void {
    const archiveKey = `${activeKey}|${finished.appearedAtMs}`;
    this._zones.set(archiveKey, {
      ...finished,
      active: false,
      levels: [...finished.levels],
    });
  }
}

/** Движок онлайн-детекции групп по playhead. */
export interface ReplayDensityZoneRealtimeEngine {
  /** Кадры стакана ASC */
  frames: ReplayIceV2BookFrame[];
  /** Индекс следующего кадра */
  nextIdx: number;
  /** Последний playhead, ms */
  lastPlayheadMs: number;
  /** Трекер */
  tracker: ReplayDensityZoneTracker;
}

/**
 * Создаёт движок групп плотностей по событиям дня.
 */
export function createReplayDensityZoneRealtimeEngine(
  events: readonly ReplayTimelineEvent[],
  symbol: string = CHART_DENSITY_ZONE_BACKEND_SYMBOL,
  minVolume?: number,
): ReplayDensityZoneRealtimeEngine {
  const defaults = resolveReplayDensityZoneTrackerParams(symbol);
  return {
    frames: collectReplayIceV2BookFrames(events),
    nextIdx: 0,
    lastPlayheadMs: Number.NEGATIVE_INFINITY,
    tracker: new ReplayDensityZoneTracker(
      symbol,
      defaults.rangePrice,
      minVolume != null && minVolume > 0 ? minVolume : defaults.minVolume,
    ),
  };
}

/**
 * Сброс при seek назад.
 */
export function resetReplayDensityZoneRealtimeEngine(engine: ReplayDensityZoneRealtimeEngine): void {
  engine.nextIdx = 0;
  engine.lastPlayheadMs = Number.NEGATIVE_INFINITY;
  engine.tracker.reset();
}

/**
 * Прогоняет стаканы до playhead.
 */
export function advanceReplayDensityZones(
  engine: ReplayDensityZoneRealtimeEngine,
  playheadMs: number,
): ReplayDensityZone[] {
  if (!(playheadMs > 0)) {
    resetReplayDensityZoneRealtimeEngine(engine);
    return [];
  }
  if (playheadMs < engine.lastPlayheadMs) {
    resetReplayDensityZoneRealtimeEngine(engine);
  }
  while (engine.nextIdx < engine.frames.length) {
    const frame = engine.frames[engine.nextIdx]!;
    if (frame.timeMs > playheadMs) break;
    const levels: ReplayDensityZoneBookLevel[] = frame.levels.map((level: ReplayIceV2BookLevel) => ({
      side: level.side,
      price: level.price,
      volume: level.volume,
    }));
    engine.tracker.onBook(levels, frame.timeMs);
    engine.nextIdx += 1;
  }
  engine.lastPlayheadMs = playheadMs;
  return projectReplayDensityZonesToPlayhead(engine.tracker.dayZones(), playheadMs);
}

/**
 * Проекция зон на playhead (finished после playhead → ещё active).
 */
export function projectReplayDensityZonesToPlayhead(
  zones: readonly ReplayDensityZone[],
  playheadMs: number,
): ReplayDensityZone[] {
  if (!(playheadMs > 0)) return [];
  const out: ReplayDensityZone[] = [];
  for (const zone of zones) {
    if (!(zone.appearedAtMs > 0) || zone.appearedAtMs > playheadMs) continue;
    const finished = zone.finishedAtMs;
    const stillActive = finished == null || !(finished > 0) || finished > playheadMs;
    out.push({
      ...zone,
      levels: [...zone.levels],
      active: stillActive,
      updatedAtMs: stillActive ? playheadMs : (finished as number),
      finishedAtMs: stillActive ? null : finished,
    });
  }
  return out;
}

/**
 * → wire-формат alor-server для переиспользования filter/merge helpers.
 */
export function toAlorServerDensityZone(zone: ReplayDensityZone): AlorServerDensityZone {
  return {
    symbol: zone.symbol,
    side: zone.side,
    minPrice: zone.minPrice,
    maxPrice: zone.maxPrice,
    volume: zone.volume,
    levels: zone.levels.map((level) => ({ price: level.price, volume: level.volume })),
    appearedAtMs: zone.appearedAtMs,
    updatedAtMs: zone.updatedAtMs,
    active: zone.active,
    finishedAtMs: zone.finishedAtMs ?? null,
  };
}

/**
 * Конец отрезка группы на реплее: не дальше бара playhead.
 */
export function resolveReplayDensityZoneEndSec(params: {
  /** Старт, sec */
  startSec: number;
  /** Конец события, ms */
  endMs: number;
  /** Playhead, ms */
  playheadMs: number;
  /** Длительность бара, сек */
  barSec: number;
}): number {
  const barSec = normalizeChartIceBarSec(params.barSec);
  const playheadBarSec =
    Math.floor(Math.floor(params.playheadMs / 1000) / barSec) * barSec;
  const endBarSec = Math.floor(Math.floor(params.endMs / 1000) / barSec) * barSec;
  const capped = Math.min(endBarSec, playheadBarSec);
  return Math.max(params.startSec, capped);
}

/**
 * Свечи реплея → бары stair-clip для canvas плотностей.
 */
export function mapReplayCandlesToDensityZoneStairBars(
  candles: readonly ReplayTradeCandle[],
): DensityZoneStairBar[] {
  const out: DensityZoneStairBar[] = [];
  for (const candle of candles) {
    if (!(candle.time > 0) || !(candle.high >= candle.low)) continue;
    out.push({ time: candle.time, high: candle.high, low: candle.low });
  }
  return out;
}

/**
 * Зоны → paint-модели canvas (паритет live TWChart, stair-clip).
 */
export function buildReplayDensityZonePaintModels(params: {
  /** Зоны на playhead */
  zones: readonly ReplayDensityZone[];
  /** Тикер ячейки */
  chartTicker: string;
  /** Playhead, ms */
  playheadMs: number;
  /** Шаг свечи, сек */
  barSec: number;
  /** Мин. объём фильтра */
  minVolume?: number;
  /** Обрезка по контуру свечей */
  stairClip?: boolean;
  /** Свечи реплея для stair */
  candles?: readonly ReplayTradeCandle[];
}): ChartDensityZonePaintModel[] {
  const {
    zones,
    chartTicker,
    playheadMs,
    barSec,
    minVolume = REPLAY_DENSITY_ZONE_MIN_VOLUME,
    stairClip = true,
    candles = [],
  } = params;
  if (!replayTickerSupportsDensityZones(chartTicker)) return [];
  const resolvedBarSec = normalizeChartIceBarSec(barSec);
  const bars =
    stairClip === true ? mapReplayCandlesToDensityZoneStairBars(candles) : undefined;
  return buildChartDensityZonePaintModels({
    items: zones.map(toAlorServerDensityZone),
    chartTicker,
    minVolume,
    nowMs: playheadMs,
    barSec: resolvedBarSec,
    stairClip: stairClip === true,
    bars,
  });
}

/**
 * Зоны → сегменты LWC (legacy прямоугольники; реплей использует canvas).
 */
export function buildReplayDensityZoneChartSegments(params: {
  /** Зоны на playhead */
  zones: readonly ReplayDensityZone[];
  /** Тикер ячейки */
  chartTicker: string;
  /** Playhead, ms */
  playheadMs: number;
  /** Шаг свечи, сек */
  barSec: number;
  /** Мин. объём фильтра */
  minVolume?: number;
}): DensityZoneSegment[] {
  const {
    zones,
    chartTicker,
    playheadMs,
    barSec,
    minVolume = REPLAY_DENSITY_ZONE_MIN_VOLUME,
  } = params;
  if (!replayTickerSupportsDensityZones(chartTicker)) return [];
  const resolvedBarSec = normalizeChartIceBarSec(barSec);
  const serverZones = zones.map(toAlorServerDensityZone);
  const filtered = takeLargestDensityZones(
    mergeAdjacentDensityZones(
      filterDensityZonesForChart(serverZones, chartTicker, minVolume, playheadMs),
      densityZoneMergeGapPrice(chartTicker),
      playheadMs,
      resolvedBarSec,
    ),
    MAX_DENSITY_ZONE_OVERLAYS,
  );
  const out: DensityZoneSegment[] = [];
  for (const zone of filtered) {
    if (!isChartDensityZoneEligible(zone)) continue;
    if (!(zone.appearedAtMs > 0) || zone.appearedAtMs > playheadMs) continue;
    const endMs =
      zone.active === true
        ? playheadMs
        : zone.finishedAtMs != null && zone.finishedAtMs > 0
          ? zone.finishedAtMs
          : zone.updatedAtMs > 0
            ? zone.updatedAtMs
            : playheadMs;
    if (!(endMs >= zone.appearedAtMs)) continue;
    const startSec =
      Math.floor(Math.floor(zone.appearedAtMs / 1000) / resolvedBarSec) * resolvedBarSec;
    const endSec = resolveReplayDensityZoneEndSec({
      startSec,
      endMs,
      playheadMs,
      barSec: resolvedBarSec,
    });
    const side = String(zone.side).toLowerCase() === 'ask' ? 'ask' : 'bid';
    out.push({
      timeFrom: startSec,
      timeTo: endSec,
      minPrice: zone.minPrice,
      maxPrice: zone.maxPrice,
      side,
      volume: zone.volume,
      label: formatDensityZoneVolumeLabel(zone.volume),
      labelBackgroundColor: resolveDensityZoneSegmentLabelBackground(zone.volume, minVolume),
      levels: buildDensityZoneSegmentLevels(zone.levels),
      appearedAtMs: zone.appearedAtMs,
      endMs,
      active: zone.active === true,
    });
  }
  out.sort((a, b) => Number(a.timeFrom) - Number(b.timeFrom) || a.minPrice - b.minPrice);
  return out;
}

/**
 * Собирает кадры стакана (алиас для тестов / отладки).
 */
export function collectReplayDensityZoneBookFrames(
  events: readonly ReplayTimelineEvent[],
): ReplayIceV2BookFrame[] {
  return collectReplayIceV2BookFrames(events);
}

/**
 * Маппинг одного orderbook-события → уровни (для unit-тестов).
 */
export function mapReplayOrderbookEventToDensityZoneLevels(
  event: ReplayTimelineEvent,
): ReplayDensityZoneBookLevel[] {
  if (!(event.kind === 'orderbook' || event.orderbook) || !event.orderbook) return [];
  if (!(replayEventTimeMs(event) > 0)) return [];
  const book = mapReplayOrderbookToScalping(event.orderbook);
  if (!book) return [];
  return [
    ...book.bids.map((row) => ({ side: 'bid' as const, price: row.price, volume: row.qty })),
    ...book.asks.map((row) => ({ side: 'ask' as const, price: row.price, volume: row.qty })),
  ];
}
