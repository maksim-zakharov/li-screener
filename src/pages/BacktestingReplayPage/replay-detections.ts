// @ts-nocheck
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import {
  MoexDensityTracker,
  type MoexDensityChangeKind,
} from '../ScalpingMoex/detection/moex-density-detection';
import { MoexIcebergDetector } from '../ScalpingMoex/detection/moex-iceberg-detection';
import type { MoexDetectionTickerSettings } from '../ScalpingMoex/moex-detection-settings';
import { MOEX_DETECTION_DEFAULT_LARGE_TRADE_AGGREGATE_MS } from '../ScalpingMoex/moex-detection-settings';
import type { TwapTransferPeer } from '../ScalpingMoexTwaps/twap-transfers';
import { detectReplayAlgos, snapMsToCandleTimeSec } from './replay-algos';
import type { ReplayTimelineEvent } from './replay-api';
import type { ReplayIceV2Hit } from './replay-ice-v2';
import {
  mapReplayOrderbookToScalping,
  mapReplayTradeToScalping,
  replayEventTimeMs,
} from './replay-map';

export type { ReplayIceV2Hit } from './replay-ice-v2';

/** Айсберг, пойманный при прогоне timeline. */
export interface ReplayIcebergHit {
  /** Тип */
  kind: 'iceberg';
  /** Цена */
  price: number;
  /** Resting-сторона */
  side: 'bid' | 'ask';
  /** Когда впервые стал кандидатом, ms */
  detectedAtMs: number;
  /** Последняя сделка на цене, ms */
  lastTradeTime: number;
  /** Объём кластера */
  clusterVolume: number;
  /** Оценка полного объёма */
  estimatedFullVolume: number;
  /** % заполнения */
  percentFilled: number;
  /** Число refill */
  refillCount: number;
  /** Текущий visible */
  visibleVolume: number;
  /** Пик visible / tip */
  peakVisibleVolume: number;
}

/** Эпизод плотности на timeline. */
export interface ReplayDensityHit {
  /** Тип */
  kind: 'density';
  /** Цена */
  price: number;
  /** Сторона */
  side: 'bid' | 'ask';
  /** Старт эпизода, ms */
  startTime: number;
  /** Конец / последнее обновление, ms */
  lastTime: number;
  /** Пиковый объём */
  initialVolume: number;
  /** Последний объём */
  volume: number;
  /** % проели */
  eatenPercent: number;
  /** % сняли */
  removedPercent: number;
  /** Характер */
  changeKind: MoexDensityChangeKind;
}

/** Крупная агрегированная сделка (окно из настроек). */
export interface ReplayLargeTradeHit {
  /** Тип */
  kind: 'largeTrade';
  /** Время окна, ms */
  timeMs: number;
  /** Сторона агрессора */
  side: 'buy' | 'sell';
  /** Суммарный объём */
  qty: number;
  /** Мин. цена */
  minPrice: number;
  /** Макс. цена */
  maxPrice: number;
  /** Число принтов в кластере */
  count: number;
}

/** Алгос в списке детекций. */
export interface ReplayAlgoHit {
  /** Тип */
  kind: 'algo';
  /** Паттерн */
  pattern: MoexAlgoPattern;
}

/** Перелив TWAP (текущий тикер ↔ соседний юань). */
export interface ReplayTransferHit {
  /** Тип */
  kind: 'transfer';
  /** TWAP текущего тикера */
  pattern: MoexAlgoPattern;
  /** Парный TWAP */
  peer: TwapTransferPeer;
}

/** Элемент панели детекций реплея. */
export type ReplayDetectionHit =
  | ReplayIcebergHit
  | ReplayIceV2Hit
  | ReplayDensityHit
  | ReplayLargeTradeHit
  | ReplayAlgoHit
  | ReplayTransferHit;

/** Тип карточки детекции. */
export type ReplayDetectionKind = ReplayDetectionHit['kind'];

/** Какие виды показывать в списке / на графике. */
export type ReplayDetectionVisibility = Record<ReplayDetectionKind, boolean>;

/** Карта: тикер → видимость видов. */
export type ReplayDetectionVisibilityMap = Record<string, ReplayDetectionVisibility>;

/** Ключ localStorage видимости детекций реплея по тикерам. */
export const REPLAY_DETECTION_VISIBILITY_STORAGE_KEY = 'replay-detection-visibility-v1';

/** Все виды включены. */
export function defaultReplayDetectionVisibility(): ReplayDetectionVisibility {
  return {
    density: true,
    iceberg: true,
    iceV2: true,
    algo: true,
    transfer: true,
    largeTrade: true,
  };
}

/**
 * Нормализует флаги видимости.
 */
export function normalizeReplayDetectionVisibility(raw: unknown): ReplayDetectionVisibility {
  const base = defaultReplayDetectionVisibility();
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  return {
    density: typeof obj.density === 'boolean' ? obj.density : base.density,
    iceberg: typeof obj.iceberg === 'boolean' ? obj.iceberg : base.iceberg,
    iceV2: typeof obj.iceV2 === 'boolean' ? obj.iceV2 : base.iceV2,
    algo: typeof obj.algo === 'boolean' ? obj.algo : base.algo,
    transfer: typeof obj.transfer === 'boolean' ? obj.transfer : base.transfer,
    largeTrade: typeof obj.largeTrade === 'boolean' ? obj.largeTrade : base.largeTrade,
  };
}

/**
 * Читает карту видимости из localStorage.
 */
export function loadReplayDetectionVisibilityMap(): ReplayDetectionVisibilityMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(REPLAY_DETECTION_VISIBILITY_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ReplayDetectionVisibilityMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const ticker = key.trim();
      if (!ticker) continue;
      out[ticker] = normalizeReplayDetectionVisibility(value);
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Сохраняет карту видимости.
 */
export function saveReplayDetectionVisibilityMap(map: ReplayDetectionVisibilityMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(REPLAY_DETECTION_VISIBILITY_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // quota / private mode
  }
}

/**
 * Видимость для тикера или дефолт.
 */
export function getReplayDetectionVisibility(
  map: ReplayDetectionVisibilityMap,
  symbol: string,
): ReplayDetectionVisibility {
  const key = symbol.trim();
  if (!key) return defaultReplayDetectionVisibility();
  return map[key] ? normalizeReplayDetectionVisibility(map[key]) : defaultReplayDetectionVisibility();
}

/**
 * Обновляет видимость тикера и пишет в localStorage.
 */
export function upsertReplayDetectionVisibility(
  symbol: string,
  visibility: ReplayDetectionVisibility,
): ReplayDetectionVisibilityMap {
  const key = symbol.trim();
  const map = loadReplayDetectionVisibilityMap();
  if (!key) return map;
  map[key] = normalizeReplayDetectionVisibility(visibility);
  saveReplayDetectionVisibilityMap(map);
  return map;
}

/** Результат батч-детекции. */
export interface ReplayDetectionsResult {
  /** Все карточки (для списка) */
  items: ReplayDetectionHit[];
  /** Алгосы (для маркеров графика) */
  algos: MoexAlgoPattern[];
}

/**
 * Ключ айсберга / плотности.
 */
function levelKey(price: number, side: string): string {
  return `${Math.round(price * 1e8) / 1e8}_${side}`;
}

/**
 * Seek-время карточки детекции (клик → playhead).
 */
export function replayDetectionSeekMs(item: ReplayDetectionHit): number {
  switch (item.kind) {
    case 'algo':
    case 'transfer':
      return item.pattern.lastTime;
    case 'iceberg':
      return item.lastTradeTime > 0 ? item.lastTradeTime : item.detectedAtMs;
    case 'iceV2':
      return item.active
        ? item.appearedAtMs
        : (item.finishedAtMs ?? item.updatedAtMs ?? item.appearedAtMs);
    case 'density':
      return item.lastTime;
    case 'largeTrade':
      return item.timeMs;
    default:
      return 0;
  }
}

/**
 * Порядок в списке детекций: TWAP/перелив по старту серии, остальное — как seek.
 */
export function replayDetectionListSortMs(item: ReplayDetectionHit): number {
  if (item.kind === 'algo' || item.kind === 'transfer') return item.pattern.startTime;
  return replayDetectionSeekMs(item);
}

/**
 * Стабильный ключ выбора карточки.
 */
export function buildReplayDetectionSelectionKey(item: ReplayDetectionHit): string {
  switch (item.kind) {
    case 'algo':
      return `algo:${item.pattern.side}:${item.pattern.volume}:${item.pattern.startTime}:${item.pattern.intervalMs}:${item.pattern.count}`;
    case 'transfer':
      return `transfer:${item.pattern.side}:${item.pattern.volume}:${item.pattern.startTime}:${item.peer.symbol}:${item.peer.key}`;
    case 'iceberg':
      return `iceberg:${item.side}:${item.price}:${item.detectedAtMs}`;
    case 'iceV2':
      return `iceV2:${item.side}:${item.price}:${item.appearedAtMs}`;
    case 'density':
      return `density:${item.side}:${item.price}:${item.startTime}`;
    case 'largeTrade':
      return `large:${item.side}:${item.timeMs}:${item.qty}`;
    default:
      return 'unknown';
  }
}

/**
 * Крупные сделки: фиксированные бакеты aggregateMs × сторона
 * (дефолт = {@link SCALPING_PRINT_AGGREGATE_MS} / лента стакана).
 * Без MAX_CLUSTERS — иначе утренние крупные пропадают.
 * Стороны никогда не суммируются в один кластер.
 */
export function detectReplayLargeTrades(
  events: readonly ReplayTimelineEvent[],
  minLots: number,
  aggregateMs: number = MOEX_DETECTION_DEFAULT_LARGE_TRADE_AGGREGATE_MS,
): ReplayLargeTradeHit[] {
  if (!(Number.isFinite(minLots) && minLots > 0)) return [];
  const windowMs =
    Number.isFinite(aggregateMs) && aggregateMs > 0
      ? aggregateMs
      : MOEX_DETECTION_DEFAULT_LARGE_TRADE_AGGREGATE_MS;

  interface BucketCluster {
    /** Начало бакета, ms */
    timeMs: number;
    /** Сторона агрессора */
    side: 'buy' | 'sell';
    /** Объём */
    qty: number;
    /** Мин. цена */
    minPrice: number;
    /** Макс. цена */
    maxPrice: number;
    /** Число принтов */
    count: number;
  }

  const buckets = new Map<string, BucketCluster>();

  for (const event of events) {
    if (!event.trade) continue;
    const timeMs = replayEventTimeMs(event);
    if (!(timeMs > 0)) continue;
    const trade = mapReplayTradeToScalping(event.trade, timeMs);
    if (!(trade.qty > 0) || !(trade.price > 0)) continue;
    if (trade.side !== 'buy' && trade.side !== 'sell') continue;

    const bucket = Math.floor(trade.timeMs / windowMs) * windowMs;
    const key = `${bucket}|${trade.side}`;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        timeMs: bucket,
        side: trade.side,
        qty: trade.qty,
        minPrice: trade.price,
        maxPrice: trade.price,
        count: 1,
      });
      continue;
    }
    existing.qty += trade.qty;
    existing.count += 1;
    if (trade.price < existing.minPrice) existing.minPrice = trade.price;
    if (trade.price > existing.maxPrice) existing.maxPrice = trade.price;
  }

  return [...buckets.values()]
    .filter((cluster) => cluster.qty >= minLots)
    .sort((a, b) => a.timeMs - b.timeMs || a.side.localeCompare(b.side))
    .map((cluster) => ({
      kind: 'largeTrade' as const,
      timeMs: cluster.timeMs,
      side: cluster.side,
      qty: cluster.qty,
      minPrice: cluster.minPrice,
      maxPrice: cluster.maxPrice,
      count: cluster.count,
    }));
}

/**
 * Сегмент плотности на свечном графике (горизонталь на цене).
 */
export interface ReplayDensityChartSegment {
  /** Время начала свечи, sec */
  timeFrom: number;
  /** Время конца свечи, sec */
  timeTo: number;
  /** Цена уровня */
  price: number;
  /** Сторона */
  side: 'bid' | 'ask';
  /** Цвет линии */
  color: string;
  /** Пиковый объём */
  initialVolume: number;
  /** Последний объём */
  volume: number;
  /** Старт, ms */
  startTimeMs: number;
  /** Конец, ms */
  lastTimeMs: number;
  /** Характер */
  changeKind: MoexDensityChangeKind;
}

/**
 * Горизонтальные отрезки плотностей, привязка концов к ближайшим свечам.
 * Снятые (removed) — только на свече появления, без протяжки до lastTime.
 */
export function buildReplayDensityChartSegments(
  densities: readonly ReplayDensityHit[],
  candles: readonly { time: number }[],
  colors: { bid: string; ask: string },
): ReplayDensityChartSegment[] {
  if (densities.length === 0 || candles.length === 0) return [];
  const sortedTimes = candles.map((c) => c.time).sort((a, b) => a - b);
  const out: ReplayDensityChartSegment[] = [];
  for (const dens of densities) {
    if (!(dens.price > 0) || !(dens.startTime > 0)) continue;
    const fromSec = snapMsToCandleTimeSec(dens.startTime, sortedTimes);
    if (fromSec == null) continue;
    const endMs =
      dens.changeKind === 'removed'
        ? dens.startTime
        : dens.lastTime > dens.startTime
          ? dens.lastTime
          : dens.startTime;
    const toSec = snapMsToCandleTimeSec(endMs, sortedTimes);
    if (toSec == null) continue;
    const timeFrom = Math.min(fromSec, toSec);
    const timeTo = Math.max(fromSec, toSec);
    out.push({
      timeFrom,
      timeTo,
      price: dens.price,
      side: dens.side,
      color: dens.side === 'bid' ? colors.bid : colors.ask,
      initialVolume: dens.initialVolume,
      volume: dens.volume,
      startTimeMs: dens.startTime,
      lastTimeMs: dens.changeKind === 'removed' ? dens.startTime : dens.lastTime,
      changeKind: dens.changeKind,
    });
  }
  out.sort((a, b) => a.timeFrom - b.timeFrom || a.price - b.price);
  return out;
}

/**
 * Хронологический прогон айсбергов по trades+orderbook.
 */
export function detectReplayIcebergs(
  events: readonly ReplayTimelineEvent[],
  minVisibleVolume: number,
): ReplayIcebergHit[] {
  const detector = new MoexIcebergDetector({
    minVisibleVolume: Math.max(0, minVisibleVolume),
  });
  const byKey = new Map<string, ReplayIcebergHit>();
  const sorted = [...events].sort((a, b) => {
    const ta = replayEventTimeMs(a);
    const tb = replayEventTimeMs(b);
    if (ta !== tb) return ta - tb;
    if (a.kind === b.kind) return 0;
    return a.kind === 'orderbook' ? -1 : 1;
  });

  for (const event of sorted) {
    const nowMs = replayEventTimeMs(event);
    if (!(nowMs > 0)) continue;
    if (event.kind === 'trade' && event.trade) {
      const trade = mapReplayTradeToScalping(event.trade, nowMs);
      detector.onTrades(
        [{ time: trade.timeMs, price: trade.price, volume: trade.qty, side: trade.side }],
        nowMs,
      );
    } else if (event.kind === 'orderbook' && event.orderbook) {
      const book = mapReplayOrderbookToScalping(event.orderbook);
      if (!book) continue;
      const levels = [
        ...book.bids.map((level) => ({ price: level.price, volume: level.qty, side: 'bid' as const })),
        ...book.asks.map((level) => ({ price: level.price, volume: level.qty, side: 'ask' as const })),
      ];
      detector.onOrderbook(levels, nowMs);
    } else {
      continue;
    }

    for (const candidate of detector.getCandidates(nowMs)) {
      const key = levelKey(candidate.price, candidate.side);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          kind: 'iceberg',
          price: candidate.price,
          side: candidate.side,
          detectedAtMs: nowMs,
          lastTradeTime: candidate.lastTradeTime,
          clusterVolume: candidate.clusterVolume,
          estimatedFullVolume: candidate.estimatedFullVolume,
          percentFilled: candidate.percentFilled,
          refillCount: candidate.refillCount,
          visibleVolume: candidate.visibleVolume,
          peakVisibleVolume: candidate.peakVisibleVolume,
        });
        continue;
      }
      existing.lastTradeTime = Math.max(existing.lastTradeTime, candidate.lastTradeTime);
      existing.clusterVolume = candidate.clusterVolume;
      existing.estimatedFullVolume = candidate.estimatedFullVolume;
      existing.percentFilled = candidate.percentFilled;
      existing.refillCount = candidate.refillCount;
      existing.visibleVolume = candidate.visibleVolume;
      existing.peakVisibleVolume = candidate.peakVisibleVolume;
    }
  }

  return [...byKey.values()].sort((a, b) => a.detectedAtMs - b.detectedAtMs);
}

/**
 * Хронологический прогон плотностей (выкл. при minVolume ≤ 0).
 * Каждый уход уровня из кандидатов завершает эпизод; повторное появление — новый hit.
 * lastTime не тянется в keep-окне после проедания/снятия.
 */
export function detectReplayDensities(
  events: readonly ReplayTimelineEvent[],
  minVolume: number,
): ReplayDensityHit[] {
  if (!(Number.isFinite(minVolume) && minVolume > 0)) return [];
  const tracker = new MoexDensityTracker({ minVolume });
  const openByKey = new Map<string, ReplayDensityHit>();
  const finished: ReplayDensityHit[] = [];
  const sorted = [...events].sort((a, b) => {
    const ta = replayEventTimeMs(a);
    const tb = replayEventTimeMs(b);
    if (ta !== tb) return ta - tb;
    if (a.kind === b.kind) return 0;
    return a.kind === 'orderbook' ? -1 : 1;
  });

  for (const event of sorted) {
    const nowMs = replayEventTimeMs(event);
    if (!(nowMs > 0)) continue;
    if (event.kind === 'trade' && event.trade) {
      const trade = mapReplayTradeToScalping(event.trade, nowMs);
      tracker.onTrades([
        { time: trade.timeMs, price: trade.price, volume: trade.qty, side: trade.side },
      ]);
    } else if (event.kind === 'orderbook' && event.orderbook) {
      const book = mapReplayOrderbookToScalping(event.orderbook);
      if (!book) continue;
      const levels = [
        ...book.bids.map((level) => ({ price: level.price, volume: level.qty, side: 'bid' as const })),
        ...book.asks.map((level) => ({ price: level.price, volume: level.qty, side: 'ask' as const })),
      ];
      tracker.onOrderbook(levels, nowMs);
    } else {
      continue;
    }

    const seen = new Set<string>();
    for (const candidate of tracker.getCandidates(nowMs)) {
      const key = levelKey(candidate.price, candidate.side);
      seen.add(key);
      const aboveThreshold = candidate.volume >= minVolume;
      const existing = openByKey.get(key);

      if (!existing) {
        if (!aboveThreshold) continue;
        openByKey.set(key, {
          kind: 'density',
          price: candidate.price,
          side: candidate.side,
          startTime: nowMs,
          lastTime: nowMs,
          initialVolume: candidate.initialVolume,
          volume: candidate.volume,
          eatenPercent: candidate.eatenPercent,
          removedPercent: candidate.removedPercent,
          changeKind: candidate.changeKind,
        });
        continue;
      }

      const wasLive = existing.volume >= minVolume;
      existing.initialVolume = Math.max(existing.initialVolume, candidate.initialVolume);
      existing.volume = candidate.volume;
      existing.eatenPercent = candidate.eatenPercent;
      existing.removedPercent = candidate.removedPercent;
      existing.changeKind = candidate.changeKind;
      if (aboveThreshold || wasLive) {
        existing.lastTime = nowMs;
      }
    }

    for (const [key, hit] of [...openByKey.entries()]) {
      if (seen.has(key)) continue;
      finished.push(hit);
      openByKey.delete(key);
    }
  }

  for (const hit of openByKey.values()) {
    finished.push(hit);
  }

  return finished.sort((a, b) => a.startTime - b.startTime || a.price - b.price);
}

/**
 * Полный набор детекций реплея по загруженному дню и настройкам тикера.
 */
export function detectReplayDetections(
  events: readonly ReplayTimelineEvent[],
  settings: MoexDetectionTickerSettings,
): ReplayDetectionsResult {
  const algos = detectReplayAlgos(events, {
    settings: {
      algoMinVolume: Math.max(0, settings.algoMinVolume),
      algoMinDurationSec: Math.max(0, settings.algoMinDurationSec),
    },
  });
  const icebergs = detectReplayIcebergs(events, settings.icebergMinVisible);
  const densities = detectReplayDensities(events, settings.densityMinVolume);
  const largeTrades = detectReplayLargeTrades(
    events,
    settings.largeTradeMinLots,
    settings.largeTradeAggregateMs,
  );

  const items: ReplayDetectionHit[] = [
    ...densities,
    ...icebergs,
    ...algos.map((pattern): ReplayAlgoHit => ({ kind: 'algo', pattern })),
    ...largeTrades,
  ];

  items.sort((a, b) => replayDetectionListSortMs(a) - replayDetectionListSortMs(b));

  return { items, algos };
}

/**
 * Отдаёт кадр браузеру между тяжёлыми фазами детекции.
 */
function yieldDetectionSlice(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
      return;
    }
    setTimeout(resolve, 0);
  });
}

/**
 * Собирает частичный/полный результат детекций.
 */
function assembleReplayDetections(parts: {
  /** Алгосы */
  algos?: MoexAlgoPattern[];
  /** Плотности */
  densities?: ReplayDensityHit[];
  /** Айсберги */
  icebergs?: ReplayIcebergHit[];
  /** Крупные */
  largeTrades?: ReplayLargeTradeHit[];
}): ReplayDetectionsResult {
  const algos = parts.algos ?? [];
  const items: ReplayDetectionHit[] = [
    ...(parts.densities ?? []),
    ...(parts.icebergs ?? []),
    ...algos.map((pattern): ReplayAlgoHit => ({ kind: 'algo', pattern })),
    ...(parts.largeTrades ?? []),
  ];
  items.sort((a, b) => replayDetectionListSortMs(a) - replayDetectionListSortMs(b));
  return { items, algos };
}

/** Фаза фонового расчёта детекций (для UI-статуса). */
export type ReplayDetectionsComputePhase =
  | 'largeTrade'
  | 'algo'
  | 'density'
  | 'iceberg';

/**
 * Подпись фазы расчёта для плоского alert.
 */
export function formatReplayDetectionsComputePhase(
  phase: ReplayDetectionsComputePhase,
): string {
  switch (phase) {
    case 'largeTrade':
      return 'Считаем крупные заявки…';
    case 'algo':
      return 'Считаем TWAP…';
    case 'density':
      return 'Считаем плотности…';
    case 'iceberg':
      return 'Считаем айсберги…';
  }
}

/**
 * Детекции по фазам с yield между ними — UI реплея не фризится на всём дне.
 * Сначала быстрые (trades), затем плотности/айсберги; onPartial для раннего UI.
 */
export async function detectReplayDetectionsProgressive(
  events: readonly ReplayTimelineEvent[],
  settings: MoexDetectionTickerSettings,
  opts?: {
    /** Отмена */
    signal?: AbortSignal;
    /** Уже готовое + фаза, которая сейчас считается (для спиннера в панели) */
    onPartial?: (
      partial: ReplayDetectionsResult,
      phase: ReplayDetectionsComputePhase,
    ) => void;
  },
): Promise<ReplayDetectionsResult> {
  const throwIfAborted = () => {
    if (opts?.signal?.aborted) {
      throw new DOMException('AbortError', 'AbortError');
    }
  };

  // phase в onPartial = тип, который сейчас считается; partial — уже готовое.
  throwIfAborted();
  opts?.onPartial?.(assembleReplayDetections({}), 'largeTrade');
  const largeTrades = detectReplayLargeTrades(
    events,
    settings.largeTradeMinLots,
    settings.largeTradeAggregateMs,
  );

  await yieldDetectionSlice();
  throwIfAborted();
  opts?.onPartial?.(assembleReplayDetections({ largeTrades }), 'algo');
  const algos = detectReplayAlgos(events, {
    settings: {
      algoMinVolume: Math.max(0, settings.algoMinVolume),
      algoMinDurationSec: Math.max(0, settings.algoMinDurationSec),
    },
  });

  await yieldDetectionSlice();
  throwIfAborted();
  opts?.onPartial?.(assembleReplayDetections({ algos, largeTrades }), 'density');
  const densities = detectReplayDensities(events, settings.densityMinVolume);

  await yieldDetectionSlice();
  throwIfAborted();
  opts?.onPartial?.(
    assembleReplayDetections({ algos, largeTrades, densities }),
    'iceberg',
  );
  const icebergs = detectReplayIcebergs(events, settings.icebergMinVisible);
  return assembleReplayDetections({ algos, largeTrades, densities, icebergs });
}
