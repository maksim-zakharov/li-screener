/**
 * Детектор «вставки» на кластерном графике (рядом с market-ice).
 *
 * Паттерн: агрессивный прострел (нога A) → сразу противоположный удар (нога B)
 * с концентрацией на круглой цене внутри диапазона прострела
 * (шорт → лонг в ask-айс / лонг → шорт в bid-айс).
 *
 * Пример CNYRUB_TOM 11.12.2026 ~19:45:51 UTC+5:
 * SELL 33k 12.4185→12.405 → BUY 11k упёрся в 12.41.
 */

import {
  MoexTapeIceTracker,
  moexTapeIceMinVolume,
  usesMoexTapeIceDetection,
} from '@/ClusterChart/deps/ScalpingMoex/detection/moex-tape-ice-detection';
import type { ClusterChartTrade } from './cluster-chart-types';

/** Шаг «круглого» уровня CNYRUB (.00 / .05 / .005 / .41…). */
export const CLUSTER_CHART_INSERTION_CNY_ROUND_STEP = 0.005;

/** Мин. объём прострела (нога A), лоты. */
export const CLUSTER_CHART_INSERTION_MIN_SWEEP_QTY = 10_000;

/** Мин. объём ответа (нога B), лоты. */
export const CLUSTER_CHART_INSERTION_MIN_RESPONSE_QTY = 5_000;

/** Мин. ход прострела в тиках (tick=0.0005 → 10 тиков = 0.005). */
export const CLUSTER_CHART_INSERTION_MIN_SWEEP_TICKS = 10;

/** Тик CNYRUB по умолчанию. */
export const CLUSTER_CHART_INSERTION_DEFAULT_TICK = 0.0005;

/** Макс. пауза внутри одной ноги, ms. */
export const CLUSTER_CHART_INSERTION_LEG_GAP_MS = 300;

/** Макс. зазор от конца прострела до ответа, ms. */
export const CLUSTER_CHART_INSERTION_MAX_RESPONSE_GAP_MS = 1_000;

/** Мин. доля ответа на stop-цене. */
export const CLUSTER_CHART_INSERTION_MIN_CONCENTRATION = 0.4;

/** Опциональный порог tape-ice на stop (мягче 10k). 0 = не требовать. */
export const CLUSTER_CHART_INSERTION_SOFT_ICE_MIN = 5_000;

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
  /** Объём прострела */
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
  /** Якорь прострела, ms */
  fromMs: number;
  /** Конец ответа, ms */
  toMs: number;
  /** Конец прострела, ms */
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
 * Лучшая stop-цена ответа внутри диапазона прострела (предпочитает круглые).
 */
export function pickClusterChartInsertionStopPrice(
  response: ClusterChartInsertionLeg,
  sweepMin: number,
  sweepMax: number,
  opts?: {
    roundStep?: number;
    requireRound?: boolean;
    priceEps?: number;
  },
): { price: number; volume: number; isRound: boolean } | null {
  const roundStep = opts?.roundStep ?? CLUSTER_CHART_INSERTION_CNY_ROUND_STEP;
  const requireRound = opts?.requireRound !== false;
  const priceEps = opts?.priceEps != null && opts.priceEps > 0 ? opts.priceEps : 1e-9;

  let bestRound: { price: number; volume: number } | null = null;
  let bestAny: { price: number; volume: number } | null = null;

  for (const [key, volume] of response.qtyByPrice) {
    if (!(volume > 0)) continue;
    const price = Number(key);
    if (!(price > 0)) continue;
    if (price < sweepMin - priceEps || price > sweepMax + priceEps) continue;
    if (!bestAny || volume > bestAny.volume) bestAny = { price, volume };
    if (isClusterChartCnyRoundPrice(price, roundStep)) {
      if (!bestRound || volume > bestRound.volume) bestRound = { price, volume };
    }
  }

  if (bestRound) return { ...bestRound, isRound: true };
  if (requireRound) return null;
  if (bestAny) return { ...bestAny, isRound: false };
  return null;
}

/**
 * Собирает эпизоды «вставки» из сделок дня.
 */
export function collectClusterChartInsertionLevels(
  symbol: string,
  trades: readonly ClusterChartTrade[],
  opts?: {
    /** Мин. объём прострела */
    minSweepQty?: number;
    /** Мин. объём ответа */
    minResponseQty?: number;
    /** Мин. ход прострела, тики */
    minSweepTicks?: number;
    /** Тик инструмента */
    tick?: number;
    /** Пауза внутри ноги */
    legGapMs?: number;
    /** Зазор до ответа */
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
  },
): ClusterChartInsertionLevel[] {
  if (!usesMoexTapeIceDetection(symbol) || trades.length === 0) return [];

  const minSweepQty = opts?.minSweepQty ?? CLUSTER_CHART_INSERTION_MIN_SWEEP_QTY;
  const minResponseQty = opts?.minResponseQty ?? CLUSTER_CHART_INSERTION_MIN_RESPONSE_QTY;
  const minSweepTicks = opts?.minSweepTicks ?? CLUSTER_CHART_INSERTION_MIN_SWEEP_TICKS;
  const tick = opts?.tick ?? CLUSTER_CHART_INSERTION_DEFAULT_TICK;
  const legGapMs = opts?.legGapMs ?? CLUSTER_CHART_INSERTION_LEG_GAP_MS;
  const maxResponseGapMs = opts?.maxResponseGapMs ?? CLUSTER_CHART_INSERTION_MAX_RESPONSE_GAP_MS;
  const minConcentration = opts?.minConcentration ?? CLUSTER_CHART_INSERTION_MIN_CONCENTRATION;
  const roundStep = opts?.roundStep ?? CLUSTER_CHART_INSERTION_CNY_ROUND_STEP;
  const requireRound = opts?.requireRound !== false;
  const softIceMin =
    opts?.softIceMin != null && opts.softIceMin >= 0
      ? opts.softIceMin
      : CLUSTER_CHART_INSERTION_SOFT_ICE_MIN;
  const priceEps = opts?.priceEps != null && opts.priceEps > 0 ? opts.priceEps : 1e-9;
  const minSpan = minSweepTicks * tick;

  const ordered = trades.slice().sort((a, b) => a.timeMs - b.timeMs);
  const legs = buildClusterChartInsertionLegs(ordered, legGapMs);
  if (legs.length < 2) return [];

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
    // День мог уже закрыть уровень — смотрим day levels.
    let best = 0;
    for (const level of iceTracker.getDayLevels()) {
      if (level.side !== side) continue;
      if (Math.abs(level.price - price) > priceEps) continue;
      if (level.volume > best) best = level.volume;
    }
    return best;
  };

  const out: ClusterChartInsertionLevel[] = [];

  for (let i = 0; i < legs.length; i += 1) {
    const sweep = legs[i]!;
    if (!(sweep.qty >= minSweepQty)) continue;
    if (!(sweep.maxPrice - sweep.minPrice >= minSpan - priceEps)) continue;

    for (let j = i + 1; j < legs.length; j += 1) {
      const response = legs[j]!;
      if (response.side === sweep.side) continue;
      // Ответ не раньше старта прострела и не позже end+gap.
      if (response.startMs + priceEps < sweep.startMs) continue;
      if (response.startMs > sweep.endMs + maxResponseGapMs) break;
      if (!(response.qty >= minResponseQty)) continue;

      const stop = pickClusterChartInsertionStopPrice(response, sweep.minPrice, sweep.maxPrice, {
        roundStep,
        requireRound,
        priceEps,
      });
      if (!stop) continue;
      const concentration = stop.volume / response.qty;
      if (!(concentration >= minConcentration - 1e-12)) continue;

      advanceIceTo(response.endMs);
      const iceSide: 'ask' | 'bid' = sweep.side === 'sell' ? 'ask' : 'bid';
      const iceVolume = iceVolumeAt(iceSide, stop.price);
      if (softIceMin > 0 && iceVolume > 0 && iceVolume < softIceMin) {
        // Есть накопление, но ниже порога — всё равно сигналим (soft), не режем.
      }

      out.push({
        kind: sweep.side === 'sell' ? 'sell-then-buy' : 'buy-then-sell',
        iceSide,
        stopPrice: stop.price,
        isRound: stop.isRound,
        sweepVolume: sweep.qty,
        responseVolume: response.qty,
        stopVolume: stop.volume,
        concentration,
        sweepMinPrice: sweep.minPrice,
        sweepMaxPrice: sweep.maxPrice,
        fromMs: sweep.startMs,
        toMs: response.endMs,
        sweepEndMs: sweep.endMs,
        iceVolume,
      });
      // Один ответ на прострел (ближайший подходящий).
      break;
    }
  }

  return out;
}
