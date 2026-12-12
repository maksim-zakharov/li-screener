import type { ReplayAlgoChartMarker } from '@/ClusterChart/replay-algo-types';
import { withAlpha } from '@/ClusterChart/deps/components/tw-chart-theme';
import { readCssVar } from '@/ClusterChart/deps/lib/css-color';
import {
  mergeScalpingOrderbookTradeClusters,
  SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS,
} from '@/ClusterChart/deps/Scalping/scalping-orderbook-draw';
import type { ScalpingOrderbookTradeCluster } from '@/ClusterChart/deps/Scalping/scalping-orderbook-types';
import {
  MoexTapeIceTracker,
  moexTapeIceMinVolume,
  usesMoexTapeIceDetection,
  type MoexTapeIceLevel,
} from '@/ClusterChart/deps/ScalpingMoex/detection/moex-tape-ice-detection';
import type { ClusterChartIcebergLevel } from './use-cluster-chart-icebergs';
import type { ClusterChartTrade } from './cluster-chart-types';

/** Окно агрегации сделок для «айса по рынку» (как лента). */
export const CLUSTER_CHART_MARKET_ICE_AGGREGATE_MS = SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS;

/**
 * Макс. зазор от агрессивной ноги до появления айса, мс.
 * Continuation/reload: sell→ask-ice / buy→bid-ice «сразу после».
 */
export const CLUSTER_CHART_MARKET_ICE_MAX_SWEEP_GAP_MS = 1_000;

/** Уровень «айс по рынку»: continuation — айс той же стороны после агрессивного прострела. */
export interface ClusterChartMarketIceLevel {
  /** Цена айса (не обязательно хвост прострела) */
  price: number;
  /**
   * Resting-сторона айса:
   * ask = перезаряд продавца после шорта (в него бьёт лонг);
   * bid = перезаряд покупателя после лонга.
   */
  side: 'bid' | 'ask';
  /** Пиковый объём айса на цене */
  iceVolume: number;
  /** Объём предшествующей агрегированной сделки */
  sweepVolume: number;
  /** Сумма для фильтра: sweep + ice */
  volume: number;
  /** Появление айса, ms */
  appearedAtMs: number;
  /** Начало эпизода на графике (якорь прострела), ms */
  fromMs: number;
  /** Конец эпизода (finished/updated айса), ms */
  toMs: number;
  /** Мин. цена агрегированной сделки */
  sweepMinPrice: number;
  /** Макс. цена агрегированной сделки */
  sweepMaxPrice: number;
}

/**
 * Нормализует цену для sticky-ключа.
 */
function icePriceKey(price: number): string {
  if (!(Number.isFinite(price) && price > 0)) return '';
  return price.toFixed(10);
}

/**
 * Время якоря прострела (первый принт или старт бакета).
 */
function sweepAnchorMs(cluster: ScalpingOrderbookTradeCluster): number {
  return cluster.firstTimeMs > 0 ? cluster.firstTimeMs : cluster.timeMs;
}

/**
 * Ищет агрессивный прострел перед continuation-айсом.
 *
 * ask-ice ← sell-кластер (шорт), цена айса ∈ [min, max] прострела.
 * bid-ice ← buy-кластер (лонг), цена айса ∈ [min, max] прострела.
 * Совпадение с хвостом прострела не требуется.
 */
export function findPrecedingMarketIceSweep(
  ice: Pick<MoexTapeIceLevel, 'side' | 'price' | 'appearedAtMs'>,
  sweeps: readonly ScalpingOrderbookTradeCluster[],
  opts?: {
    /** Допуск цены */
    priceEps?: number;
    /** Макс. зазор от якоря прострела до появления айса */
    maxSweepGapMs?: number;
    /** Длительность окна агрегации */
    aggregateMs?: number;
  },
): ScalpingOrderbookTradeCluster | null {
  const priceEps = opts?.priceEps != null && opts.priceEps > 0 ? opts.priceEps : 1e-9;
  const maxGap =
    opts?.maxSweepGapMs != null && opts.maxSweepGapMs > 0
      ? opts.maxSweepGapMs
      : CLUSTER_CHART_MARKET_ICE_MAX_SWEEP_GAP_MS;
  const aggregateMs =
    opts?.aggregateMs != null && opts.aggregateMs > 0
      ? opts.aggregateMs
      : CLUSTER_CHART_MARKET_ICE_AGGREGATE_MS;

  let best: ScalpingOrderbookTradeCluster | null = null;
  let bestAnchor = Number.NEGATIVE_INFINITY;

  for (const cluster of sweeps) {
    if (!(cluster.qty > 0)) continue;
    if (!(cluster.maxPrice > cluster.minPrice + priceEps)) continue;

    const anchor = sweepAnchorMs(cluster);
    // Айс после начала прострела (не раньше).
    if (ice.appearedAtMs + priceEps < anchor) continue;
    // Не позже чем конец окна бакета + maxGap.
    if (ice.appearedAtMs > cluster.timeMs + aggregateMs + maxGap) continue;

    // Цена айса внутри диапазона прострела (не обязательно на конце).
    if (ice.price < cluster.minPrice - priceEps) continue;
    if (ice.price > cluster.maxPrice + priceEps) continue;

    if (ice.side === 'ask') {
      // Continuation: шорт → ask-айс (перезаряд продавца).
      if (cluster.side !== 'sell') continue;
    } else {
      // Continuation: лонг → bid-айс (перезаряд покупателя).
      if (cluster.side !== 'buy') continue;
    }

    if (anchor >= bestAnchor) {
      bestAnchor = anchor;
      best = cluster;
    }
  }

  return best;
}

/**
 * Собирает «айсы по рынку» (continuation/reload) из сделок дня.
 * Только tape-ice тикеры; объём = объём агрегированной сделки + пик айса.
 */
export function collectClusterChartMarketIceLevels(
  symbol: string,
  trades: readonly ClusterChartTrade[],
  opts?: {
    /** Окно агрегации, мс */
    aggregateMs?: number;
    /** Макс. зазор после прострела */
    maxSweepGapMs?: number;
    /** Допуск цены (обычно tick/2) */
    priceEps?: number;
  },
): ClusterChartMarketIceLevel[] {
  if (!usesMoexTapeIceDetection(symbol) || trades.length === 0) return [];

  const aggregateMs =
    opts?.aggregateMs != null && opts.aggregateMs > 0
      ? opts.aggregateMs
      : CLUSTER_CHART_MARKET_ICE_AGGREGATE_MS;
  const priceEps = opts?.priceEps != null && opts.priceEps > 0 ? opts.priceEps : 1e-9;

  // Только по времени (stable) — сортировка по цене в одном ms ломает порядок свипа.
  const ordered = trades.slice().sort((a, b) => a.timeMs - b.timeMs);
  const clusters = mergeScalpingOrderbookTradeClusters(
    [],
    ordered.map((trade) => ({
      timeMs: trade.timeMs,
      price: trade.price,
      qty: trade.qty,
      quoteQty: trade.quoteQty,
      side: trade.side,
    })),
    aggregateMs,
    0, // без обрезки хвоста ленты — иначе дневные прострелы вытесняются
  );
  const sweeps = clusters.filter((cluster) => cluster.maxPrice > cluster.minPrice + priceEps);

  const tracker = new MoexTapeIceTracker(moexTapeIceMinVolume(symbol));
  for (const trade of ordered) {
    if (!(trade.timeMs > 0) || !(trade.price > 0) || !(trade.qty > 0)) continue;
    tracker.onTrade({
      time: trade.timeMs,
      price: trade.price,
      volume: trade.qty,
      side: trade.side === 'sell' ? 'sell' : 'buy',
    });
  }

  const sticky = new Map<string, ClusterChartMarketIceLevel>();
  for (const ice of tracker.getDayLevels()) {
    if (!(ice.price > 0) || !(ice.volume > 0) || !(ice.appearedAtMs > 0)) continue;
    const sweep = findPrecedingMarketIceSweep(ice, sweeps, {
      priceEps,
      maxSweepGapMs: opts?.maxSweepGapMs,
      aggregateMs,
    });
    if (!sweep) continue;

    const volume = ice.volume + sweep.qty;
    // Эпизод = сторона + цена + момент появления (не схлопывать день в один уровень на цене).
    const key = `${ice.side}|${icePriceKey(ice.price)}|${ice.appearedAtMs}`;
    const prev = sticky.get(key);
    if (prev && !(volume > prev.volume)) continue;

    const fromMs = sweepAnchorMs(sweep);
    const endRaw = ice.finishedAtMs ?? ice.updatedAtMs ?? ice.appearedAtMs;
    const toMs = Math.max(fromMs, endRaw, ice.appearedAtMs);

    sticky.set(key, {
      price: ice.price,
      side: ice.side,
      iceVolume: ice.volume,
      sweepVolume: sweep.qty,
      volume,
      appearedAtMs: ice.appearedAtMs,
      fromMs,
      toMs,
      sweepMinPrice: sweep.minPrice,
      sweepMaxPrice: sweep.maxPrice,
    });
  }

  return Array.from(sticky.values());
}

/**
 * Уровни «айс по рынку» → формат фильтра/подсветки ({ price, volume }).
 */
export function mapClusterChartMarketIceToIcebergLevels(
  levels: readonly ClusterChartMarketIceLevel[],
): ClusterChartIcebergLevel[] {
  return levels.map((level) => ({
    price: level.price,
    volume: level.volume,
    side: level.side,
    source: 'market' as const,
    ...(level.sweepVolume > 0 ? { sweepVolume: level.sweepVolume } : {}),
    ...(level.sweepMinPrice > 0 ? { sweepMinPrice: level.sweepMinPrice } : {}),
    ...(level.sweepMaxPrice > 0 ? { sweepMaxPrice: level.sweepMaxPrice } : {}),
    ...(level.fromMs > 0 ? { fromMs: level.fromMs } : {}),
    ...(level.toMs > 0 ? { toMs: level.toMs } : {}),
  }));
}

/**
 * Колонка пересекается с временны́м окном айс-эпизода.
 * Без from/to — эпизод на всю историю (обычный book-ice).
 */
export function clusterChartColumnOverlapsIceEpisode(
  bucketStartMs: number,
  bucketMs: number,
  mark: { fromMs?: number; toMs?: number },
): boolean {
  const from = mark.fromMs != null && mark.fromMs > 0 ? mark.fromMs : 0;
  const to = mark.toMs != null && mark.toMs > 0 ? mark.toMs : 0;
  if (!(from > 0) || !(to > 0)) return true;
  if (!(bucketStartMs > 0) || !(bucketMs > 0)) return true;
  const colEnd = bucketStartMs + bucketMs;
  return bucketStartMs < to && colEnd > from;
}

/** Голубой айс (как заливка кластера / тултип Айс). */
const MARKET_ICE_MARKER_COLOR = readCssVar('--tmp-0ea5e9', '#0ea5e9');

/** Сторона маркера: L/S по букве, A — по hit/position. */
function resolveClusterChartMarkerSide(marker: ReplayAlgoChartMarker): 'buy' | 'sell' {
  if (marker.letter === 'L') return 'buy';
  if (marker.letter === 'S') return 'sell';
  const hitSide = marker.hits[0]?.side;
  if (hitSide === 'buy' || hitSide === 'sell') return hitSide;
  return marker.position === 'belowBar' ? 'buy' : 'sell';
}

/**
 * Кружки A (голубые) по эпизодам market-ice.
 * Фильтр — Σ (прострел + айс) уже в levels; large-trades порог не используется.
 */
export function buildClusterChartMarketIceMarkers(
  levels: readonly ClusterChartIcebergLevel[],
): ReplayAlgoChartMarker[] {
  if (!levels.length) return [];
  const ice = MARKET_ICE_MARKER_COLOR;
  const iceFill = withAlpha(ice, 0.82);
  const markers: ReplayAlgoChartMarker[] = [];
  for (const level of levels) {
    if (!(level.price > 0) || !(level.volume > 0)) continue;
    const sweep =
      level.sweepVolume != null && level.sweepVolume > 0 ? level.sweepVolume : 0;
    if (!(sweep > 0)) continue;
    const fromMs = level.fromMs != null && level.fromMs > 0 ? level.fromMs : 0;
    if (!(fromMs > 0)) continue;
    const isAsk = level.side === 'ask';
    const side: 'buy' | 'sell' = isAsk ? 'sell' : 'buy';
    const sweepLo =
      level.sweepMinPrice != null && level.sweepMinPrice > 0
        ? level.sweepMinPrice
        : level.price;
    const sweepHi =
      level.sweepMaxPrice != null && level.sweepMaxPrice > 0
        ? level.sweepMaxPrice
        : level.price;
    markers.push({
      time: fromMs / 1000,
      price: level.price,
      position: isAsk ? 'aboveBar' : 'belowBar',
      letter: 'A',
      fillColor: iceFill,
      textColor: ice,
      source: 'largeTrade',
      shape: 'circle',
      iceTotalVolume: level.volume,
      iceSweepVolume: sweep,
      hits: [
        {
          timeMs: fromMs,
          volume: sweep,
          side,
          minPrice: sweepLo,
          maxPrice: sweepHi,
        },
      ],
    });
  }
  markers.sort(
    (a, b) => a.time - b.time || (resolveClusterChartMarkerSide(a) === 'buy' ? -1 : 1),
  );
  return markers;
}

/**
 * Склеивает маркеры крупных сделок и market-ice / вставок.
 * Вставка (I): любая L/S в [fromMs−pad … toMs+pad] поглощается.
 * Market-ice (A) в окне вставки на той же цене → только I (без дубля A).
 */
export function mergeClusterChartTradeAndIceMarkers(
  tradeMarkers: readonly ReplayAlgoChartMarker[],
  iceMarkers: readonly ReplayAlgoChartMarker[],
  nearMs = 1_000,
  priceEps = 1e-9,
): ReplayAlgoChartMarker[] {
  const insertions = iceMarkers.filter((m) => m.letter === 'I');
  const iceDeduped =
    insertions.length === 0
      ? iceMarkers
      : iceMarkers.filter((m) => {
          if (m.letter !== 'A') return true;
          const aMs = m.hits[0]?.timeMs ?? m.time * 1000;
          const aPrice = m.price;
          return !insertions.some((ins) => {
            if (Math.abs(ins.price - aPrice) > priceEps) return false;
            const from = ins.hits[0]?.timeMs ?? ins.time * 1000;
            const to =
              ins.episodeToMs != null && ins.episodeToMs > 0 ? ins.episodeToMs : from;
            return aMs >= from - nearMs && aMs <= to + nearMs;
          });
        });
  if (!iceDeduped.length) return tradeMarkers.slice();
  if (!tradeMarkers.length) return iceDeduped.slice();
  const out: ReplayAlgoChartMarker[] = iceDeduped.slice();
  for (const trade of tradeMarkers) {
    const tradeMs = trade.hits[0]?.timeMs ?? trade.time * 1000;
    const tradeSide = resolveClusterChartMarkerSide(trade);
    const covered = iceDeduped.some((ice) => {
      const iceMs = ice.hits[0]?.timeMs ?? ice.time * 1000;
      if (ice.letter === 'I') {
        const from = iceMs;
        const to =
          ice.episodeToMs != null && ice.episodeToMs > 0 ? ice.episodeToMs : iceMs;
        return tradeMs >= from - nearMs && tradeMs <= to + nearMs;
      }
      if (resolveClusterChartMarkerSide(ice) !== tradeSide) return false;
      return Math.abs(iceMs - tradeMs) <= nearMs;
    });
    if (!covered) out.push(trade);
  }
  out.sort(
    (a, b) => a.time - b.time || (resolveClusterChartMarkerSide(a) === 'buy' ? -1 : 1),
  );
  return out;
}
