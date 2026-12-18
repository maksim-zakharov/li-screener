/**
 * Детектор «вставки» на кластерном графике (рядом с market-ice).
 *
 * Фильтр-вход: суммарный объём (buy+sell) в окне 200 мс ≥ порога тикера.
 * Сторона прострела — по POC ответа в диапазоне (не max(buy,sell)):
 * ответ у низа → sell-then-buy; у верха → buy-then-sell.
 *
 * Пример CNYRUB_TOM 11.12.2026 ~19:45:51 UTC+5:
 * SELL 33k 12.4185→12.405 → BUY 11k упёрся в 12.41.
 * Пример SI-12.26 11.12.2026 ~17:34:52 UTC+5:
 * SELL ~890 83237→83200 → BUY ~980 в 83200 (ответ > прострела).
 */

import { withAlpha } from '@/ClusterChart/deps/components/tw-chart-theme';
import { readCssVar } from '@/ClusterChart/deps/lib/css-color';
import type { ReplayAlgoChartMarker } from '@/ClusterChart/replay-algo-types';
import {
  isMoexSiFutureTapeSymbol,
  MoexTapeIceTracker,
  moexTapeIceMinVolume,
  usesMoexTapeIceDetection,
} from '@/ClusterChart/deps/ScalpingMoex/detection/moex-tape-ice-detection';
import type { ClusterChartIcebergLevel } from './use-cluster-chart-icebergs';
import type { ClusterChartTrade } from './cluster-chart-types';

/** Шаг «круглого» уровня CNYRUB (.00 / .05 / .005 / .41…). */
export const CLUSTER_CHART_INSERTION_CNY_ROUND_STEP = 0.005;

/** Шаг «круглого» уровня SI (50 пунктов). */
export const CLUSTER_CHART_INSERTION_SI_ROUND_STEP = 50;

/**
 * Окно вспышки объёма (buy+sell), ms — как агрегация ленты.
 * @see SCALPING_PRINT_AGGREGATE_MS
 */
export const CLUSTER_CHART_INSERTION_BURST_MS = 200;

/** Мин. суммарный объём (buy+sell) в окне 200 мс, лоты (CNY). */
export const CLUSTER_CHART_INSERTION_MIN_BURST_QTY = 8_000;

/** Мин. суммарный объём вспышки SI, лоты. */
export const CLUSTER_CHART_INSERTION_SI_MIN_BURST_QTY = 200;

/** @deprecated используйте {@link CLUSTER_CHART_INSERTION_MIN_BURST_QTY} */
export const CLUSTER_CHART_INSERTION_MIN_SWEEP_QTY = CLUSTER_CHART_INSERTION_MIN_BURST_QTY;

/** Мин. объём ответа (opposite), лоты (CNY). */
export const CLUSTER_CHART_INSERTION_MIN_RESPONSE_QTY = 3_000;

/** Мин. объём ответа SI, лоты. */
export const CLUSTER_CHART_INSERTION_SI_MIN_RESPONSE_QTY = 100;

/** Мин. ход вспышки в тиках (tick=0.0005 → 8 тиков = 0.004). */
export const CLUSTER_CHART_INSERTION_MIN_SWEEP_TICKS = 8;

/** Тик CNYRUB по умолчанию. */
export const CLUSTER_CHART_INSERTION_DEFAULT_TICK = 0.0005;

/** Тик SI по умолчанию. */
export const CLUSTER_CHART_INSERTION_SI_DEFAULT_TICK = 1;

/** Макс. пауза внутри одной ноги, ms (для диагностики / legacy legs). */
export const CLUSTER_CHART_INSERTION_LEG_GAP_MS = 300;

/** Добор ответа после конца вспышки, ms. */
export const CLUSTER_CHART_INSERTION_MAX_RESPONSE_GAP_MS = 800;

/** Мин. доля ответа на stop-цене. */
export const CLUSTER_CHART_INSERTION_MIN_CONCENTRATION = 0.35;

/** Опциональный порог tape-ice на stop (мягче 10k). 0 = не требовать. */
export const CLUSTER_CHART_INSERTION_SOFT_ICE_MIN = 5_000;

/** Мягкий порог tape-ice на stop для SI. */
export const CLUSTER_CHART_INSERTION_SI_SOFT_ICE_MIN = 200;

/**
 * Stop считается «круглым», если POC в пределах N тиков от *.00/*.05/*.005.
 * 5 тиков × 0.0005 = 0.0025 → 12.3975 ≈ 12.40.
 */
export const CLUSTER_CHART_INSERTION_ROUND_NEAR_TICKS = 5;

/** Нога агрессии (склейка принтов одной стороны). */
export interface ClusterChartInsertionLeg {
  /** Сторона агрессора */
  side: 'buy' | 'sell';
  /** Суммарный объём */
  qty: number;
  /** Мин. цена */
  minPrice: number;
  /** Макс. цена */
  maxPrice: number;
  /** Старт, ms */
  startMs: number;
  /** Конец, ms */
  endMs: number;
  /** Число принтов */
  count: number;
  /** Объём по цене (ключ = price.toFixed(10)) */
  qtyByPrice: Map<string, number>;
}

/** Вспышка объёма в окне 200 мс (buy+sell). */
export interface ClusterChartInsertionBurst {
  /** Начало бакета, ms */
  bucketStartMs: number;
  /** Первая сделка, ms */
  startMs: number;
  /** Последняя сделка, ms */
  endMs: number;
  /** Buy лоты */
  buyQty: number;
  /** Sell лоты */
  sellQty: number;
  /** buy+sell */
  totalQty: number;
  /** Мин. цена */
  minPrice: number;
  /** Макс. цена */
  maxPrice: number;
  /** Объём buy по цене */
  buyByPrice: Map<string, number>;
  /** Объём sell по цене */
  sellByPrice: Map<string, number>;
}

/** Эпизод вставки. */
export interface ClusterChartInsertionLevel {
  /** Направление: шорт→лонг в ask / лонг→шорт в bid */
  kind: 'sell-then-buy' | 'buy-then-sell';
  /** Resting-сторона айса после вставки */
  iceSide: 'ask' | 'bid';
  /** Цена стопа (концентрация ответа) */
  stopPrice: number;
  /** Stop на круглом шаге */
  isRound: boolean;
  /** Суммарный объём вспышки 200 мс (buy+sell) */
  burstVolume: number;
  /** Объём доминирующей стороны (прострел) */
  sweepVolume: number;
  /** Объём ответа */
  responseVolume: number;
  /** Объём ответа именно на stop */
  stopVolume: number;
  /** stopVolume / responseVolume */
  concentration: number;
  /** Мин/макс прострела */
  sweepMinPrice: number;
  sweepMaxPrice: number;
  /** Якорь вспышки, ms */
  fromMs: number;
  /** Конец ответа, ms */
  toMs: number;
  /** Конец доминирующей ноги / вспышки, ms */
  sweepEndMs: number;
  /** Пик tape-ice на stop к моменту ответа (если есть) */
  iceVolume: number;
}

/**
 * Круглая цена CNYRUB (кратна step, обычно 0.005).
 */
export function isClusterChartCnyRoundPrice(
  price: number,
  step: number = CLUSTER_CHART_INSERTION_CNY_ROUND_STEP,
): boolean {
  if (!(price > 0) || !(step > 0)) return false;
  const n = Math.round(price / step);
  return Math.abs(n * step - price) <= step * 1e-6 + 1e-9;
}

/**
 * Ближайший круглый уровень к цене.
 */
export function nearestClusterChartCnyRoundPrice(
  price: number,
  step: number = CLUSTER_CHART_INSERTION_CNY_ROUND_STEP,
): number {
  if (!(price > 0) || !(step > 0)) return price;
  return Math.round(price / step) * step;
}

/**
 * Ключ цены для Map.
 */
function priceKey(price: number): string {
  return price.toFixed(10);
}

/**
 * Склеивает принты одной стороны в ноги (gap ≤ legGapMs).
 */
export function buildClusterChartInsertionLegs(
  trades: readonly ClusterChartTrade[],
  legGapMs: number = CLUSTER_CHART_INSERTION_LEG_GAP_MS,
): ClusterChartInsertionLeg[] {
  if (!trades.length) return [];
  // Только по времени (stable): в одном ms порядок ленты важен для sell→buy вставки.
  const ordered = trades
    .slice()
    .filter((t) => t.timeMs > 0 && t.price > 0 && t.qty > 0 && (t.side === 'buy' || t.side === 'sell'))
    .sort((a, b) => a.timeMs - b.timeMs);
  if (!ordered.length) return [];

  const legs: ClusterChartInsertionLeg[] = [];
  let cur: ClusterChartInsertionLeg | null = null;

  const flush = () => {
    if (cur) legs.push(cur);
    cur = null;
  };

  for (const trade of ordered) {
    if (!cur || cur.side !== trade.side || trade.timeMs - cur.endMs > legGapMs) {
      flush();
      cur = {
        side: trade.side,
        qty: trade.qty,
        minPrice: trade.price,
        maxPrice: trade.price,
        startMs: trade.timeMs,
        endMs: trade.timeMs,
        count: 1,
        qtyByPrice: new Map([[priceKey(trade.price), trade.qty]]),
      };
      continue;
    }
    cur.qty += trade.qty;
    cur.minPrice = Math.min(cur.minPrice, trade.price);
    cur.maxPrice = Math.max(cur.maxPrice, trade.price);
    cur.endMs = Math.max(cur.endMs, trade.timeMs);
    cur.count += 1;
    const key = priceKey(trade.price);
    cur.qtyByPrice.set(key, (cur.qtyByPrice.get(key) ?? 0) + trade.qty);
  }
  flush();
  return legs;
}

/**
 * Лучшая stop-цена ответа внутри диапазона прострела.
 * Точный круглый, либо POC в пределах {@link CLUSTER_CHART_INSERTION_ROUND_NEAR_TICKS} тиков
 * от круглого (stop = POC, isRound=true).
 */
export function pickClusterChartInsertionStopPrice(
  response: Pick<ClusterChartInsertionLeg, 'qtyByPrice'>,
  sweepMin: number,
  sweepMax: number,
  opts?: {
    roundStep?: number;
    requireRound?: boolean;
    priceEps?: number;
    tick?: number;
    roundNearTicks?: number;
  },
): { price: number; volume: number; isRound: boolean } | null {
  const roundStep = opts?.roundStep ?? CLUSTER_CHART_INSERTION_CNY_ROUND_STEP;
  const requireRound = opts?.requireRound !== false;
  const priceEps = opts?.priceEps != null && opts.priceEps > 0 ? opts.priceEps : 1e-9;
  const tick = opts?.tick ?? CLUSTER_CHART_INSERTION_DEFAULT_TICK;
  const nearTicks =
    opts?.roundNearTicks != null && opts.roundNearTicks >= 0
      ? opts.roundNearTicks
      : CLUSTER_CHART_INSERTION_ROUND_NEAR_TICKS;
  const nearDist = nearTicks * tick;

  const levels: Array<{ price: number; volume: number }> = [];
  for (const [key, volume] of response.qtyByPrice) {
    if (!(volume > 0)) continue;
    const price = Number(key);
    if (!(price > 0)) continue;
    if (price < sweepMin - priceEps || price > sweepMax + priceEps) continue;
    levels.push({ price, volume });
  }
  if (!levels.length) return null;

  let bestExact: { price: number; volume: number } | null = null;
  let bestAny: { price: number; volume: number } | null = null;
  for (const level of levels) {
    if (!bestAny || level.volume > bestAny.volume) bestAny = level;
    if (isClusterChartCnyRoundPrice(level.price, roundStep)) {
      if (!bestExact || level.volume > bestExact.volume) bestExact = level;
    }
  }
  if (bestExact) return { ...bestExact, isRound: true };

  // Мягкий круглый: POC рядом с *.00/*.05 — stop = фактический POC (не snap к круглому),
  // иначе заливка/тултип уезжают на цену без ответа (12.3975 → ложный 12.4000).
  if (bestAny && nearDist > 0) {
    const round = nearestClusterChartCnyRoundPrice(bestAny.price, roundStep);
    if (Math.abs(bestAny.price - round) <= nearDist + priceEps) {
      return { price: bestAny.price, volume: bestAny.volume, isRound: true };
    }
  }

  if (requireRound) return null;
  if (bestAny) return { ...bestAny, isRound: false };
  return null;
}

/**
 * Первый индекс сделки с timeMs >= fromMs. Массив должен быть отсортирован по времени.
 */
function firstClusterChartTradeIndexAtOrAfter(
  trades: readonly ClusterChartTrade[],
  fromMs: number,
): number {
  let lo = 0;
  let hi = trades.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (trades[mid]!.timeMs < fromMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Собирает ответ противоположной стороны в окне после якоря прострела
 * (не требует цельной ноги — переживает чередование buy/sell в одном ms).
 */
export function collectClusterChartInsertionResponseWindow(
  trades: readonly ClusterChartTrade[],
  sweep: Pick<ClusterChartInsertionLeg, 'side' | 'startMs' | 'endMs' | 'minPrice' | 'maxPrice'>,
  maxResponseGapMs: number,
  priceEps: number = 1e-9,
  /** Допуск цены за край прострела (ответ чуть ниже/выше), обычно nearTicks×tick */
  bandPad: number = 0,
): ClusterChartInsertionLeg | null {
  const opp: 'buy' | 'sell' = sweep.side === 'sell' ? 'buy' : 'sell';
  const from = sweep.startMs;
  const to = sweep.endMs + maxResponseGapMs;
  const pad = bandPad > 0 ? bandPad : 0;
  // После шорта ответ-лонг часто чуть ниже хвоста прострела; после лонга — чуть выше.
  const bandLo = sweep.minPrice - (sweep.side === 'sell' ? pad : 0) - priceEps;
  const bandHi = sweep.maxPrice + (sweep.side === 'buy' ? pad : 0) + priceEps;
  let qty = 0;
  let minPrice = Number.POSITIVE_INFINITY;
  let maxPrice = 0;
  let startMs = 0;
  let endMs = 0;
  let count = 0;
  const qtyByPrice = new Map<string, number>();
  const fromIdx = firstClusterChartTradeIndexAtOrAfter(trades, from - priceEps);

  for (let i = fromIdx; i < trades.length; i += 1) {
    const trade = trades[i]!;
    if (trade.side !== opp) continue;
    if (trade.timeMs + priceEps < from) continue;
    if (trade.timeMs > to) break;
    if (!(trade.price > 0) || !(trade.qty > 0)) continue;
    if (trade.price < bandLo) continue;
    if (trade.price > bandHi) continue;
    qty += trade.qty;
    minPrice = Math.min(minPrice, trade.price);
    maxPrice = Math.max(maxPrice, trade.price);
    if (!startMs || trade.timeMs < startMs) startMs = trade.timeMs;
    if (trade.timeMs > endMs) endMs = trade.timeMs;
    count += 1;
    const key = priceKey(trade.price);
    qtyByPrice.set(key, (qtyByPrice.get(key) ?? 0) + trade.qty);
  }

  if (!(qty > 0) || !(count > 0) || !(startMs > 0)) return null;
  return {
    side: opp,
    qty,
    minPrice,
    maxPrice,
    startMs,
    endMs,
    count,
    qtyByPrice,
  };
}

/**
 * Бакетит сделки в окна 200 мс и считает buy/sell объём.
 */
export function buildClusterChartInsertionBursts(
  trades: readonly ClusterChartTrade[],
  burstMs: number = CLUSTER_CHART_INSERTION_BURST_MS,
): ClusterChartInsertionBurst[] {
  if (!(burstMs > 0) || !trades.length) return [];
  const ordered = trades
    .slice()
    .filter((t) => t.timeMs > 0 && t.price > 0 && t.qty > 0 && (t.side === 'buy' || t.side === 'sell'))
    .sort((a, b) => a.timeMs - b.timeMs);
  if (!ordered.length) return [];

  const byBucket = new Map<number, ClusterChartInsertionBurst>();
  for (const trade of ordered) {
    const bucketStartMs = Math.floor(trade.timeMs / burstMs) * burstMs;
    let burst = byBucket.get(bucketStartMs);
    if (!burst) {
      burst = {
        bucketStartMs,
        startMs: trade.timeMs,
        endMs: trade.timeMs,
        buyQty: 0,
        sellQty: 0,
        totalQty: 0,
        minPrice: trade.price,
        maxPrice: trade.price,
        buyByPrice: new Map(),
        sellByPrice: new Map(),
      };
      byBucket.set(bucketStartMs, burst);
    }
    burst.endMs = Math.max(burst.endMs, trade.timeMs);
    burst.startMs = Math.min(burst.startMs, trade.timeMs);
    burst.minPrice = Math.min(burst.minPrice, trade.price);
    burst.maxPrice = Math.max(burst.maxPrice, trade.price);
    burst.totalQty += trade.qty;
    const key = priceKey(trade.price);
    if (trade.side === 'buy') {
      burst.buyQty += trade.qty;
      burst.buyByPrice.set(key, (burst.buyByPrice.get(key) ?? 0) + trade.qty);
    } else {
      burst.sellQty += trade.qty;
      burst.sellByPrice.set(key, (burst.sellByPrice.get(key) ?? 0) + trade.qty);
    }
  }

  return [...byBucket.values()].sort((a, b) => a.bucketStartMs - b.bucketStartMs);
}

/**
 * Склеивает соседние горячие бакеты (total ≥ minBurst) в эпизоды.
 */
export function mergeClusterChartInsertionHotBursts(
  bursts: readonly ClusterChartInsertionBurst[],
  minBurstQty: number,
  burstMs: number = CLUSTER_CHART_INSERTION_BURST_MS,
): ClusterChartInsertionBurst[] {
  const hot = bursts.filter((b) => b.totalQty >= minBurstQty);
  if (!hot.length) return [];

  const merged: ClusterChartInsertionBurst[] = [];
  let cur: ClusterChartInsertionBurst | null = null;
  let lastBucketStart = 0;

  const cloneMaps = (src: ClusterChartInsertionBurst): ClusterChartInsertionBurst => ({
    ...src,
    buyByPrice: new Map(src.buyByPrice),
    sellByPrice: new Map(src.sellByPrice),
  });

  const absorb = (into: ClusterChartInsertionBurst, next: ClusterChartInsertionBurst) => {
    into.endMs = Math.max(into.endMs, next.endMs);
    into.startMs = Math.min(into.startMs, next.startMs);
    into.minPrice = Math.min(into.minPrice, next.minPrice);
    into.maxPrice = Math.max(into.maxPrice, next.maxPrice);
    into.buyQty += next.buyQty;
    into.sellQty += next.sellQty;
    into.totalQty += next.totalQty;
    for (const [k, v] of next.buyByPrice) {
      into.buyByPrice.set(k, (into.buyByPrice.get(k) ?? 0) + v);
    }
    for (const [k, v] of next.sellByPrice) {
      into.sellByPrice.set(k, (into.sellByPrice.get(k) ?? 0) + v);
    }
  };

  for (const burst of hot) {
    // Склеиваем подряд идущие горячие 200 мс-бакеты.
    if (cur && burst.bucketStartMs - lastBucketStart <= burstMs + 1e-9) {
      absorb(cur, burst);
      lastBucketStart = burst.bucketStartMs;
      continue;
    }
    if (cur) merged.push(cur);
    cur = cloneMaps(burst);
    lastBucketStart = burst.bucketStartMs;
  }
  if (cur) merged.push(cur);
  return merged;
}

/**
 * Мин/макс цены по карте объёмов стороны.
 */
function priceRangeFromMap(qtyByPrice: Map<string, number>): { min: number; max: number } | null {
  let min = Number.POSITIVE_INFINITY;
  let max = 0;
  for (const [key, volume] of qtyByPrice) {
    if (!(volume > 0)) continue;
    const price = Number(key);
    if (!(price > 0)) continue;
    min = Math.min(min, price);
    max = Math.max(max, price);
  }
  if (!(min < Number.POSITIVE_INFINITY) || !(max > 0)) return null;
  return { min, max };
}

/**
 * POC (цена макс. объёма) по карте стороны.
 */
function pocFromQtyMap(qtyByPrice: Map<string, number>): number | null {
  let bestPrice = 0;
  let bestVolume = 0;
  for (const [key, volume] of qtyByPrice) {
    if (!(volume > bestVolume)) continue;
    const price = Number(key);
    if (!(price > 0)) continue;
    bestVolume = volume;
    bestPrice = price;
  }
  return bestVolume > 0 && bestPrice > 0 ? bestPrice : null;
}

/**
 * Сторона прострела по положению POC ответа в диапазоне вспышки.
 * Ответ-buy у низа → sell (вставка в ask); ответ-sell у верха → buy (вставка в bid).
 * Если обе стороны есть и ответ больше прострела — всё равно берём сторону по цене, не по max объёму.
 */
export function resolveClusterChartInsertionSweepSide(
  episode: Pick<
    ClusterChartInsertionBurst,
    'buyQty' | 'sellQty' | 'buyByPrice' | 'sellByPrice' | 'minPrice' | 'maxPrice'
  >,
): 'buy' | 'sell' {
  const span = episode.maxPrice - episode.minPrice;
  if (!(span > 0) || !(episode.buyQty > 0) || !(episode.sellQty > 0)) {
    return episode.sellQty >= episode.buyQty ? 'sell' : 'buy';
  }
  const buyPoc = pocFromQtyMap(episode.buyByPrice);
  const sellPoc = pocFromQtyMap(episode.sellByPrice);
  if (buyPoc == null || sellPoc == null) {
    return episode.sellQty >= episode.buyQty ? 'sell' : 'buy';
  }
  const lowBand = episode.minPrice + span * 0.4;
  const highBand = episode.maxPrice - span * 0.4;
  // Buy упёрся в низ диапазона — прострел был сверху вниз.
  if (buyPoc <= lowBand && sellPoc >= buyPoc) {
    return 'sell';
  }
  // Sell упёрся в верх — прострел снизу вверх.
  if (sellPoc >= highBand && buyPoc <= sellPoc) {
    return 'buy';
  }
  return episode.sellQty >= episode.buyQty ? 'sell' : 'buy';
}

/**
 * Собирает эпизоды «вставки» из сделок дня.
 * Вход: суммарный объём (buy+sell) в 200 мс ≥ minBurstQty.
 */
export function collectClusterChartInsertionLevels(
  symbol: string,
  trades: readonly ClusterChartTrade[],
  opts?: {
    /** Мин. суммарный объём вспышки 200 мс (buy+sell) */
    minBurstQty?: number;
    /** @deprecated алиас {@link minBurstQty} */
    minSweepQty?: number;
    /** Окно вспышки, ms */
    burstMs?: number;
    /** Мин. объём ответа */
    minResponseQty?: number;
    /** Мин. ход доминирующей стороны, тики */
    minSweepTicks?: number;
    /** Тик инструмента */
    tick?: number;
    /** Пауза внутри ноги (legacy) */
    legGapMs?: number;
    /** Добор ответа после вспышки */
    maxResponseGapMs?: number;
    /** Мин. концентрация на stop */
    minConcentration?: number;
    /** Шаг круглого */
    roundStep?: number;
    /** Только круглый stop */
    requireRound?: boolean;
    /** Мягкий порог tape-ice на stop (0 = не фильтровать) */
    softIceMin?: number;
    /** Допуск цены */
    priceEps?: number;
    /** POC в пределах N тиков от круглого */
    roundNearTicks?: number;
  },
): ClusterChartInsertionLevel[] {
  if (!usesMoexTapeIceDetection(symbol) || trades.length === 0) return [];

  const si = isMoexSiFutureTapeSymbol(symbol);
  const minBurstQty =
    opts?.minBurstQty ??
    opts?.minSweepQty ??
    (si ? CLUSTER_CHART_INSERTION_SI_MIN_BURST_QTY : CLUSTER_CHART_INSERTION_MIN_BURST_QTY);
  const burstMs = opts?.burstMs ?? CLUSTER_CHART_INSERTION_BURST_MS;
  const minResponseQty =
    opts?.minResponseQty ??
    (si ? CLUSTER_CHART_INSERTION_SI_MIN_RESPONSE_QTY : CLUSTER_CHART_INSERTION_MIN_RESPONSE_QTY);
  const minSweepTicks = opts?.minSweepTicks ?? CLUSTER_CHART_INSERTION_MIN_SWEEP_TICKS;
  const tick =
    opts?.tick ??
    (si ? CLUSTER_CHART_INSERTION_SI_DEFAULT_TICK : CLUSTER_CHART_INSERTION_DEFAULT_TICK);
  const maxResponseGapMs = opts?.maxResponseGapMs ?? CLUSTER_CHART_INSERTION_MAX_RESPONSE_GAP_MS;
  const minConcentration = opts?.minConcentration ?? CLUSTER_CHART_INSERTION_MIN_CONCENTRATION;
  const roundStep =
    opts?.roundStep ??
    (si ? CLUSTER_CHART_INSERTION_SI_ROUND_STEP : CLUSTER_CHART_INSERTION_CNY_ROUND_STEP);
  const requireRound = opts?.requireRound !== false;
  const softIceMin =
    opts?.softIceMin != null && opts.softIceMin >= 0
      ? opts.softIceMin
      : si
        ? CLUSTER_CHART_INSERTION_SI_SOFT_ICE_MIN
        : CLUSTER_CHART_INSERTION_SOFT_ICE_MIN;
  const priceEps = opts?.priceEps != null && opts.priceEps > 0 ? opts.priceEps : 1e-9;
  const roundNearTicks =
    opts?.roundNearTicks != null && opts.roundNearTicks >= 0
      ? opts.roundNearTicks
      : CLUSTER_CHART_INSERTION_ROUND_NEAR_TICKS;
  const minSpan = minSweepTicks * tick;

  const ordered = trades.slice().sort((a, b) => a.timeMs - b.timeMs);
  const bursts = buildClusterChartInsertionBursts(ordered, burstMs);
  const episodes = mergeClusterChartInsertionHotBursts(bursts, minBurstQty, burstMs);
  if (!episodes.length) return [];

  // Tape-ice online: для soft-confirm на stop.
  const iceTracker = new MoexTapeIceTracker(
    softIceMin > 0 ? softIceMin : moexTapeIceMinVolume(symbol),
  );
  let tradeIdx = 0;

  const advanceIceTo = (untilMs: number) => {
    while (tradeIdx < ordered.length) {
      const t = ordered[tradeIdx]!;
      if (t.timeMs > untilMs) break;
      if (t.price > 0 && t.qty > 0 && (t.side === 'buy' || t.side === 'sell')) {
        iceTracker.onTrade({
          time: t.timeMs,
          price: t.price,
          volume: t.qty,
          side: t.side,
        });
      }
      tradeIdx += 1;
    }
  };

  const iceVolumeAt = (side: 'bid' | 'ask', price: number): number => {
    for (const level of iceTracker.getActiveLevels()) {
      if (level.side === side && Math.abs(level.price - price) <= priceEps) {
        return level.volume;
      }
    }
    let best = 0;
    for (const level of iceTracker.getDayLevels()) {
      if (level.side !== side) continue;
      if (Math.abs(level.price - price) > priceEps) continue;
      if (level.volume > best) best = level.volume;
    }
    return best;
  };

  const out: ClusterChartInsertionLevel[] = [];
  const usedBucketStarts = new Set<number>();

  for (const episode of episodes) {
    if (usedBucketStarts.has(episode.bucketStartMs)) continue;

    const preferred = resolveClusterChartInsertionSweepSide(episode);
    const sideOrder: Array<'buy' | 'sell'> =
      preferred === 'sell' ? ['sell', 'buy'] : ['buy', 'sell'];
    const bandPad = roundNearTicks * tick;

    let best: ClusterChartInsertionLevel | null = null;
    let bestScore = -1;
    for (const dominantSide of sideOrder) {
      const sweepVolume = dominantSide === 'sell' ? episode.sellQty : episode.buyQty;
      if (!(sweepVolume > 0)) continue;
      const dominantMap = dominantSide === 'sell' ? episode.sellByPrice : episode.buyByPrice;
      const sweepRange = priceRangeFromMap(dominantMap);
      if (!sweepRange) continue;
      // Ход: max(доминирующая сторона, весь бакет) — вход уже по суммарному объёму.
      const spanLo = Math.min(sweepRange.min, episode.minPrice);
      const spanHi = Math.max(sweepRange.max, episode.maxPrice);
      if (!(spanHi - spanLo >= minSpan - priceEps)) continue;

      const response = collectClusterChartInsertionResponseWindow(
        ordered,
        {
          side: dominantSide,
          startMs: episode.startMs,
          endMs: episode.endMs,
          minPrice: spanLo,
          maxPrice: spanHi,
        },
        maxResponseGapMs,
        priceEps,
        bandPad,
      );
      if (!response || !(response.qty >= minResponseQty)) continue;

      const stop = pickClusterChartInsertionStopPrice(
        response,
        Math.min(spanLo, response.minPrice),
        Math.max(spanHi, response.maxPrice),
        {
          roundStep,
          requireRound,
          priceEps,
          tick,
          roundNearTicks,
        },
      );
      if (!stop) continue;
      const concentration = stop.volume / response.qty;
      if (!(concentration >= minConcentration - 1e-12)) continue;

      // Предпочтительная сторона + концентрация × объём stop.
      const prefBonus = dominantSide === preferred ? 1_000_000 : 0;
      const score = prefBonus + concentration * stop.volume;
      if (!(score > bestScore)) continue;
      bestScore = score;
      const iceSide: 'ask' | 'bid' = dominantSide === 'sell' ? 'ask' : 'bid';
      best = {
        kind: dominantSide === 'sell' ? 'sell-then-buy' : 'buy-then-sell',
        iceSide,
        stopPrice: stop.price,
        isRound: stop.isRound,
        burstVolume: episode.totalQty,
        sweepVolume,
        responseVolume: response.qty,
        stopVolume: stop.volume,
        concentration,
        sweepMinPrice: spanLo,
        sweepMaxPrice: spanHi,
        fromMs: episode.startMs,
        toMs: response.endMs,
        sweepEndMs: episode.endMs,
        iceVolume: 0,
      };
    }
    if (!best) continue;

    advanceIceTo(best.toMs);
    best.iceVolume = iceVolumeAt(best.iceSide, best.stopPrice);
    usedBucketStarts.add(episode.bucketStartMs);
    out.push(best);
  }

  return out;
}

/** Цвет маркера вставки (круг / обводка). */
const INSERTION_MARKER_COLOR = readCssVar('--tmp-f59e0b', '#f59e0b');
/** Буква I на золотом круге. */
const INSERTION_MARKER_LETTER_COLOR = '#111827';

/**
 * Айс (tape/market/book) перекрыт вставкой: та же сторона, цена ≈ stop, окна пересекаются.
 */
export function clusterChartIcebergOverlapsInsertion(
  ice: Pick<ClusterChartIcebergLevel, 'price' | 'side' | 'fromMs' | 'toMs'>,
  insertion: Pick<ClusterChartInsertionLevel, 'stopPrice' | 'iceSide' | 'fromMs' | 'toMs'>,
  opts?: {
    /** Допуск цены */
    priceEps?: number;
    /** Пад по времени, ms */
    padMs?: number;
  },
): boolean {
  const priceEps = opts?.priceEps != null && opts.priceEps > 0 ? opts.priceEps : 1e-9;
  const padMs = opts?.padMs != null && opts.padMs >= 0 ? opts.padMs : 1_000;
  if (ice.side && ice.side !== insertion.iceSide) return false;
  if (Math.abs(ice.price - insertion.stopPrice) > priceEps) return false;
  const iFrom = insertion.fromMs;
  const iTo = insertion.toMs;
  if (!(iFrom > 0) || !(iTo > 0)) return true;
  const iceFrom = ice.fromMs != null && ice.fromMs > 0 ? ice.fromMs : 0;
  const iceTo = ice.toMs != null && ice.toMs > 0 ? ice.toMs : 0;
  if (!(iceFrom > 0) || !(iceTo > 0)) return true;
  return iceFrom <= iTo + padMs && iceTo >= iFrom - padMs;
}

/**
 * Убирает tape/market/book-айс, перекрытый вставкой (на графике остаётся только I).
 */
export function filterIcebergLevelsOutsideInsertions(
  levels: readonly ClusterChartIcebergLevel[],
  insertions: readonly Pick<
    ClusterChartInsertionLevel,
    'stopPrice' | 'iceSide' | 'fromMs' | 'toMs'
  >[],
  opts?: {
    /** Допуск цены */
    priceEps?: number;
    /** Пад по времени, ms */
    padMs?: number;
  },
): ClusterChartIcebergLevel[] {
  if (!levels.length) return [];
  if (!insertions.length) return levels.slice();
  return levels.filter((level) => {
    if (level.source === 'insertion') return true;
    return !insertions.some((ins) => clusterChartIcebergOverlapsInsertion(level, ins, opts));
  });
}

/**
 * Вставки → уровни подсветки footprint (как market-ice).
 */
export function mapClusterChartInsertionToIcebergLevels(
  levels: readonly ClusterChartInsertionLevel[],
): ClusterChartIcebergLevel[] {
  return levels.map((level) => ({
    price: level.stopPrice,
    volume: level.burstVolume > 0 ? level.burstVolume : level.sweepVolume + level.responseVolume,
    side: level.iceSide,
    source: 'insertion' as const,
    sweepVolume: level.sweepVolume,
    sweepMinPrice: level.sweepMinPrice,
    sweepMaxPrice: level.sweepMaxPrice,
    fromMs: level.fromMs,
    toMs: level.toMs,
  }));
}

/**
 * Маркеры I по эпизодам вставки.
 */
export function buildClusterChartInsertionMarkers(
  levels: readonly ClusterChartInsertionLevel[],
): ReplayAlgoChartMarker[] {
  if (!levels.length) return [];
  const fill = withAlpha(INSERTION_MARKER_COLOR, 0.82);
  return levels.map((level) => {
    const isAsk = level.iceSide === 'ask';
    const side: 'buy' | 'sell' = isAsk ? 'sell' : 'buy';
    // Σ для тултипа = прострел + ответ (не 200мс-burst): иначе «Ответ» ломается.
    const total = level.sweepVolume + level.responseVolume;
    return {
      time: level.fromMs / 1000,
      price: level.stopPrice,
      position: isAsk ? ('aboveBar' as const) : ('belowBar' as const),
      letter: 'I' as const,
      fillColor: fill,
      textColor: INSERTION_MARKER_LETTER_COLOR,
      source: 'largeTrade' as const,
      shape: 'circle' as const,
      iceTotalVolume: total > 0 ? total : level.burstVolume,
      iceSweepVolume: level.sweepVolume,
      episodeToMs: level.toMs > 0 ? level.toMs : level.fromMs,
      hits: [
        {
          timeMs: level.fromMs,
          volume: level.sweepVolume,
          side,
          minPrice: level.sweepMinPrice,
          maxPrice: level.sweepMaxPrice,
        },
      ],
    };
  });
}
