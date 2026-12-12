// @ts-nocheck
import type { MoexAlgoPattern, MoexAlgoTrade } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import {
  buildMoexAlgoDetectionOptions,
  detectMoexAlgosFromPrints,
  isMoexAlgoPatternConfirmed,
  shouldKeepMoexAlgoPatternInList,
} from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import type { MoexDetectionTickerSettings } from '@/ClusterChart/deps/ScalpingMoex/moex-detection-settings';
import type { ReplayTimelineEvent } from '@/ClusterChart/replay-api-stub';
import { replayEventTimeMs } from '@/ClusterChart/replay-api-stub';

import { readCssVar } from '@/ClusterChart/deps/lib/css-color';
/**
 * Достаёт сделки реплея в формате детектора алгосов MOEX.
 */
export function collectReplayAlgoTrades(events: readonly ReplayTimelineEvent[]): MoexAlgoTrade[] {
  const out: MoexAlgoTrade[] = [];
  for (const event of events) {
    if (event.kind !== 'trade' || !event.trade) continue;
    const time = replayEventTimeMs(event);
    const volume = Number(event.trade.qty);
    if (!(time > 0) || !Number.isFinite(volume) || !(volume > 0)) continue;
    const sideRaw = String(event.trade.side ?? '').toLowerCase();
    const side = sideRaw === 'sell' || sideRaw === 'ask' || sideRaw === 's' ? 'sell' : 'buy';
    out.push({ time, volume, side });
  }
  return out;
}

/**
 * Батч-детекция TWAP по уже загруженному timeline — тот же путь, что и live (FromPrints).
 * nowMs = конец данных + запас, чтобы карточки были историческими (active=false),
 * кроме серии, которая ещё «жива» у самого края дня.
 */
export function detectReplayAlgos(
  events: readonly ReplayTimelineEvent[],
  options?: {
    /** Мин. объём клипа; по умолчанию из дефолтных настроек (0) */
    minVolume?: number;
    /** Мин. длительность серии, ms */
    minDurationMs?: number;
    /** Настройки тикера (предпочтительнее minVolume/minDurationMs) */
    settings?: Pick<MoexDetectionTickerSettings, 'algoMinVolume' | 'algoMinDurationSec'>;
  },
): MoexAlgoPattern[] {
  const trades = collectReplayAlgoTrades(events);
  if (trades.length === 0) return [];
  let maxTime = 0;
  for (const trade of trades) {
    if (trade.time > maxTime) maxTime = trade.time;
  }
  const settings = options?.settings ?? {
    algoMinVolume: options?.minVolume ?? 0,
    algoMinDurationSec:
      options?.minDurationMs != null && Number.isFinite(options.minDurationMs)
        ? options.minDurationMs / 1000
        : 0,
  };
  const nowMs = maxTime + 1;
  return detectMoexAlgosFromPrints(trades, buildMoexAlgoDetectionOptions(settings, nowMs)).filter(
    (pattern) => shouldKeepMoexAlgoPatternInList(pattern, nowMs),
  );
}

/**
 * Удар алгоса, попавший в маркер (может быть несколько на одном TF-баре).
 */
export interface ReplayAlgoMarkerHit {
  /** Время удара, ms */
  timeMs: number;
  /** Объём клипа */
  volume: number;
  /** Сторона */
  side: 'buy' | 'sell';
  /** Мин. цена (крупные сделки) */
  minPrice?: number;
  /** Макс. цена (крупные сделки) */
  maxPrice?: number;
  /** Число принтов в size-бакете */
  printCount?: number;
  /** Подпись (например SELL SQUEEZE) */
  label?: string;
  /** TWAP ещё live (для прозрачности точки) */
  active?: boolean;
}

/**
 * Маркер алгоса / крупной на свечном графике (буква в круге).
 */
export interface ReplayAlgoChartMarker {
  /** Время свечи, sec (дробное при субсекундном snap) */
  time: number;
  /** Цена привязки (high/low) */
  price: number;
  /** aboveBar / belowBar */
  position: 'aboveBar' | 'belowBar';
  /** L / S — крупная; A — market-ice; I — вставка */
  letter: 'L' | 'S' | 'A' | 'I';
  /** Заливка круга */
  fillColor: string;
  /** Цвет буквы / обводки */
  textColor: string;
  /** Источник маркера */
  source: 'algo' | 'largeTrade' | 'squeeze';
  /** Форма: TWAP — dot; sizes — circle */
  shape?: 'dot' | 'circle';
  /** Удары, сжатые в этот бар */
  hits: ReplayAlgoMarkerHit[];
  /** TWAP live: false → полупрозрачная точка на графике */
  active?: boolean;
  /** Market-ice / вставка: Σ эпизода, лоты */
  iceTotalVolume?: number;
  /** Market-ice / вставка: объём прострела, лоты */
  iceSweepVolume?: number;
  /** Конец эпизода (вставка / market-ice), ms — для поглощения L/S */
  episodeToMs?: number;
}

/** Фон круга сделки ≥ 2× порога «крупной». */
export const CHART_LARGE_TRADE_DOUBLE_FILL = readCssVar('--tmp-7c3aed', '#7c3aed');

/**
 * Заливка крупной сделки: сторона, либо фиолетовый фон при объёме ≥ 2× порога.
 */
export function resolveLargeTradeFillColor(volume: number, baselineVolume: number, sideFill: string): string {
  if (baselineVolume > 0 && volume >= baselineVolume * 2) {
    return CHART_LARGE_TRADE_DOUBLE_FILL;
  }
  return sideFill;
}

/**
 * Метрика для цвета: лоты или номинал ₽ (volume × lotsize × средняя цена).
 */
function largeTradeHitColorMetric(
  hit: { volume: number; minPrice?: number; maxPrice?: number },
  byNotional: boolean,
  lotSize = 1,
): number {
  if (!byNotional) return hit.volume;
  if (!(hit.volume > 0)) return 0;
  const lo = Number.isFinite(hit.minPrice) && (hit.minPrice as number) > 0 ? (hit.minPrice as number) : 0;
  const hi = Number.isFinite(hit.maxPrice) && (hit.maxPrice as number) > 0 ? (hit.maxPrice as number) : 0;
  const price = lo > 0 && hi > 0 ? (lo + hi) / 2 : lo || hi;
  const lot = Number.isFinite(lotSize) && lotSize > 0 ? lotSize : 1;
  return price > 0 ? hit.volume * lot * price : 0;
}

function maxLargeTradeHitColorMetric(
  hits: readonly { volume: number; minPrice?: number; maxPrice?: number }[],
  byNotional: boolean,
  lotSize = 1,
): number {
  return hits.reduce((max, hit) => {
    const v = largeTradeHitColorMetric(hit, byNotional, lotSize);
    return v > max ? v : max;
  }, 0);
}

/** Опции цвета маркеров крупных сделок. */
export interface LargeTradeMarkerColorOptions {
  /** Порог «крупной» (лоты или ₽). Объём ≥ 2× — фиолетовый фон. */
  baselineVolume?: number;
  /** Сравнивать с порогом номинал volume×lotsize×price (акции IMOEX). */
  colorByNotional?: boolean;
  /** Лотность акции (штук в лоте); по умолчанию 1. */
  lotSize?: number;
  /**
   * Шаг склейки маркеров по времени, ms.
   * Дефолт 1000 (unix-секунда). Для кластеров 0.2s/0.5s — 200/500, иначе два
   * бакета в одной секунде схлопываются в один L/S.
   */
  timeSnapMs?: number;
}

/**
 * Минимальный положительный шаг сетки свечей (sec).
 * Для одной свечи — 1 (fallback; дальше сработает nearest).
 */
export function inferCandleStepSec(candleTimesSec: readonly number[]): number {
  if (candleTimesSec.length < 2) return 1;
  let minGap = Number.POSITIVE_INFINITY;
  for (let i = 1; i < candleTimesSec.length; i++) {
    const gap = candleTimesSec[i]! - candleTimesSec[i - 1]!;
    if (gap > 0 && gap < minGap) minGap = gap;
  }
  return Number.isFinite(minGap) && minGap > 0 ? minGap : 1;
}

/**
 * Время open-свечи (sec), в которую попадает event ms; null если свечей нет.
 * Шаг берётся из сетки candleTimes (5с / 1м / …), без хардкода минуты.
 * candleTimesSec должны быть отсортированы по возрастанию.
 */
export function snapMsToCandleTimeSec(ms: number, candleTimesSec: readonly number[]): number | null {
  if (!(ms > 0) || candleTimesSec.length === 0) return null;
  const target = Math.floor(ms / 1000);
  const step = inferCandleStepSec(candleTimesSec);
  const floorBar = Math.floor(target / step) * step;

  let lo = 0;
  let hi = candleTimesSec.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = candleTimesSec[mid]!;
    if (t === floorBar) return floorBar;
    if (t < floorBar) lo = mid + 1;
    else hi = mid - 1;
  }

  let best = candleTimesSec[0]!;
  let bestDist = Math.abs(best - target);
  for (let i = 1; i < candleTimesSec.length; i++) {
    const t = candleTimesSec[i]!;
    const dist = Math.abs(t - target);
    if (dist < bestDist) {
      best = t;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Стабильный ключ алгоса для выбора в UI / фильтра маркеров.
 */
export function buildReplayAlgoSelectionKey(algo: MoexAlgoPattern): string {
  return `${algo.side}:${algo.volume}:${algo.startTime}:${algo.intervalMs}:${algo.count}`;
}

/**
 * Маркеры L/S по ударам алгоса (сетка start + i×interval), привязка к свечам.
 * Заливка — {@link colors.buyFill}/{@link colors.sellFill} (или общий {@link colors.fill}), буква/обводка — по стороне.
 * Серия всегда односторонняя: сначала более длинные алгосы «занимают» окно,
 * чужая сторона внутрь их [start−pad, last+pad] не ставится.
 * Несколько ударов на одном TF-баре склеиваются в один маркер с hits[].
 */
export function buildReplayAlgoChartMarkers(
  algos: readonly MoexAlgoPattern[],
  candles: readonly { time: number; high: number; low: number }[],
  colors: {
    /** Цвет буквы/обводки покупки */
    buy: string;
    /** Цвет буквы/обводки продажи */
    sell: string;
    /** Заливка круга (одинаковая для обеих сторон; fallback если нет buyFill/sellFill) */
    fill?: string;
    /** Заливка круга лонга */
    buyFill?: string;
    /** Заливка круга шорта */
    sellFill?: string;
  },
): ReplayAlgoChartMarker[] {
  if (algos.length === 0 || candles.length === 0) return [];
  const bySec = new Map<number, { high: number; low: number }>();
  for (const candle of candles) {
    bySec.set(candle.time, { high: candle.high, low: candle.low });
  }
  const sortedTimes = [...bySec.keys()].sort((a, b) => a - b);

  const ranked = [...algos]
    .filter((algo) => algo.count > 0 && algo.intervalMs > 0)
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.startTime - b.startTime;
    });

  const byTime = new Map<
    number,
    {
      side: 'buy' | 'sell';
      hits: ReplayAlgoMarkerHit[];
      active: boolean;
      confirmed: boolean;
    }
  >();
  const ownedRanges: Array<{ side: 'buy' | 'sell'; fromMs: number; toMs: number }> = [];
  const draftColor = readCssVar('--muted-foreground') || '#94a3b8';

  for (const algo of ranked) {
    const padMs = Math.max(algo.intervalMs, 1000);
    const fromMs = algo.startTime - padMs;
    const toMs = algo.lastTime + padMs;
    const algoActive = algo.active !== false;
    const algoConfirmed = isMoexAlgoPatternConfirmed(algo);

    for (let i = 0; i < algo.count; i++) {
      const hitMs = algo.startTime + i * algo.intervalMs;
      const snapped = snapMsToCandleTimeSec(hitMs, sortedTimes);
      if (snapped == null) continue;

      const blockedByOpposite = ownedRanges.some(
        (range) =>
          range.side !== algo.side && hitMs >= range.fromMs && hitMs <= range.toMs,
      );
      if (blockedByOpposite) continue;

      const existing = byTime.get(snapped);
      if (existing) {
        if (existing.side !== algo.side) continue;
        existing.hits.push({ timeMs: hitMs, volume: algo.volume, side: algo.side });
        if (algoActive) existing.active = true;
        if (algoConfirmed) existing.confirmed = true;
        continue;
      }

      byTime.set(snapped, {
        side: algo.side,
        hits: [{ timeMs: hitMs, volume: algo.volume, side: algo.side }],
        active: algoActive,
        confirmed: algoConfirmed,
      });
    }

    ownedRanges.push({ side: algo.side, fromMs, toMs });
  }

  const markers: ReplayAlgoChartMarker[] = [];
  for (const [time, entry] of byTime) {
    const bar = bySec.get(time);
    if (!bar) continue;
    const isBuy = entry.side === 'buy';
    const sideColor = entry.confirmed
      ? isBuy
        ? colors.buy
        : colors.sell
      : draftColor;
    entry.hits.sort((a, b) => a.timeMs - b.timeMs);
    markers.push({
      time,
      price: isBuy ? bar.low : bar.high,
      position: isBuy ? 'belowBar' : 'aboveBar',
      letter: isBuy ? 'L' : 'S',
      /** Подтверждённый TWAP — цвет стороны; черновик — серый. */
      fillColor: sideColor,
      textColor: sideColor,
      source: 'algo',
      shape: 'dot',
      active: entry.active,
      hits: entry.hits,
    });
  }
  markers.sort((a, b) => a.time - b.time);
  return markers;
}

/**
 * Маркеры L/S по крупным сделкам: круг зелёный/красный по стороне, как раньше у алгосов.
 * Несколько крупных на одном TF-баре и стороне склеиваются в hits[].
 */
export function buildReplayLargeTradeChartMarkers(
  largeTrades: readonly {
    /** Время окна, ms */
    timeMs: number;
    /** Сторона */
    side: 'buy' | 'sell';
    /** Объём */
    qty: number;
    /** Мин. цена кластера */
    minPrice?: number;
    /** Макс. цена кластера */
    maxPrice?: number;
    /** Число принтов в бакете */
    printCount?: number;
  }[],
  candles: readonly { time: number; high: number; low: number }[],
  colors: { buy: string; sell: string; buyFill: string; sellFill: string },
  /** Порог «крупной»; volume ≥ 2× — фиолетовый фон. */
  options?: LargeTradeMarkerColorOptions,
): ReplayAlgoChartMarker[] {
  if (largeTrades.length === 0 || candles.length === 0) return [];
  const baselineVolume = options?.baselineVolume ?? 0;
  const colorByNotional = options?.colorByNotional === true;
  const lotSize = options?.lotSize ?? 1;
  const bySec = new Map<number, { high: number; low: number }>();
  for (const candle of candles) {
    bySec.set(candle.time, { high: candle.high, low: candle.low });
  }
  const sortedTimes = [...bySec.keys()].sort((a, b) => a - b);

  const byKey = new Map<string, { time: number; side: 'buy' | 'sell'; hits: ReplayAlgoMarkerHit[] }>();
  for (const trade of largeTrades) {
    if (!(trade.qty > 0) || (trade.side !== 'buy' && trade.side !== 'sell')) continue;
    const snapped = snapMsToCandleTimeSec(trade.timeMs, sortedTimes);
    if (snapped == null) continue;
    const key = `${snapped}|${trade.side}`;
    const existing = byKey.get(key);
    const minPrice =
      Number.isFinite(trade.minPrice) && (trade.minPrice as number) > 0
        ? (trade.minPrice as number)
        : undefined;
    const maxPrice =
      Number.isFinite(trade.maxPrice) && (trade.maxPrice as number) > 0
        ? (trade.maxPrice as number)
        : minPrice;
    const hit: ReplayAlgoMarkerHit = {
      timeMs: trade.timeMs,
      volume: trade.qty,
      side: trade.side,
      ...(minPrice != null ? { minPrice, maxPrice: maxPrice ?? minPrice } : {}),
      ...(trade.printCount != null && trade.printCount > 0 ? { printCount: trade.printCount } : {}),
    };
    if (existing) {
      existing.hits.push(hit);
      continue;
    }
    byKey.set(key, { time: snapped, side: trade.side, hits: [hit] });
  }

  const markers: ReplayAlgoChartMarker[] = [];
  for (const entry of byKey.values()) {
    const bar = bySec.get(entry.time);
    if (!bar) continue;
    const isBuy = entry.side === 'buy';
    entry.hits.sort((a, b) => a.timeMs - b.timeMs);
    markers.push({
      time: entry.time,
      price: isBuy ? bar.low : bar.high,
      position: isBuy ? 'belowBar' : 'aboveBar',
      letter: isBuy ? 'L' : 'S',
      fillColor: resolveLargeTradeFillColor(
        maxLargeTradeHitColorMetric(entry.hits, colorByNotional, lotSize),
        baselineVolume,
        isBuy ? colors.buyFill : colors.sellFill,
      ),
      textColor: isBuy ? colors.buy : colors.sell,
      source: 'largeTrade',
      hits: entry.hits,
    });
  }
  markers.sort((a, b) => a.time - b.time || (a.letter === 'L' ? -1 : 1));
  return markers;
}

/**
 * Маркеры L/S по шагу времени сделки, без сетки свечей.
 * Дефолт — склейка по unix-секунде; для субсекундного ТФ кластеров — {@link LargeTradeMarkerColorOptions.timeSnapMs}.
 * Сделки одного snap-бакета и стороны склеиваются в hits[].
 */
export function buildEventTimeLargeTradeChartMarkers(
  largeTrades: readonly {
    /** Время окна, ms */
    timeMs: number;
    /** Сторона */
    side: 'buy' | 'sell';
    /** Объём */
    qty: number;
    /** Мин. цена кластера */
    minPrice?: number;
    /** Макс. цена кластера */
    maxPrice?: number;
    /** Число принтов в бакете */
    printCount?: number;
  }[],
  colors: { buy: string; sell: string; buyFill: string; sellFill: string },
  /** Порог «крупной»; volume ≥ 2× — фиолетовый фон. */
  options?: LargeTradeMarkerColorOptions,
): ReplayAlgoChartMarker[] {
  if (largeTrades.length === 0) return [];
  const baselineVolume = options?.baselineVolume ?? 0;
  const colorByNotional = options?.colorByNotional === true;
  const lotSize = options?.lotSize ?? 1;
  const timeSnapMs =
    options?.timeSnapMs != null && Number.isFinite(options.timeSnapMs) && options.timeSnapMs > 0
      ? options.timeSnapMs
      : 1_000;
  const byKey = new Map<string, { time: number; side: 'buy' | 'sell'; hits: ReplayAlgoMarkerHit[] }>();
  for (const trade of largeTrades) {
    if (!(trade.qty > 0) || (trade.side !== 'buy' && trade.side !== 'sell') || !(trade.timeMs > 0)) continue;
    const snapStartMs = Math.floor(trade.timeMs / timeSnapMs) * timeSnapMs;
    if (!(snapStartMs > 0)) continue;
    // Дробные sec при snap < 1s — чтобы marker.time * 1000 сохранял ms.
    const time = snapStartMs / 1000;
    const key = `${snapStartMs}|${trade.side}`;
    const existing = byKey.get(key);
    const minPrice =
      Number.isFinite(trade.minPrice) && (trade.minPrice as number) > 0
        ? (trade.minPrice as number)
        : undefined;
    const maxPrice =
      Number.isFinite(trade.maxPrice) && (trade.maxPrice as number) > 0
        ? (trade.maxPrice as number)
        : minPrice;
    const hit: ReplayAlgoMarkerHit = {
      timeMs: trade.timeMs,
      volume: trade.qty,
      side: trade.side,
      ...(minPrice != null ? { minPrice, maxPrice: maxPrice ?? minPrice } : {}),
      ...(trade.printCount != null && trade.printCount > 0 ? { printCount: trade.printCount } : {}),
    };
    if (existing) {
      existing.hits.push(hit);
      continue;
    }
    byKey.set(key, { time, side: trade.side, hits: [hit] });
  }

  const markers: ReplayAlgoChartMarker[] = [];
  for (const entry of byKey.values()) {
    const isBuy = entry.side === 'buy';
    entry.hits.sort((a, b) => a.timeMs - b.timeMs);
    const priceHit = entry.hits[0];
    const price = isBuy ? (priceHit?.minPrice ?? priceHit?.maxPrice ?? 0) : (priceHit?.maxPrice ?? priceHit?.minPrice ?? 0);
    markers.push({
      time: entry.time,
      price,
      position: isBuy ? 'belowBar' : 'aboveBar',
      letter: isBuy ? 'L' : 'S',
      fillColor: resolveLargeTradeFillColor(
        maxLargeTradeHitColorMetric(entry.hits, colorByNotional, lotSize),
        baselineVolume,
        isBuy ? colors.buyFill : colors.sellFill,
      ),
      textColor: isBuy ? colors.buy : colors.sell,
      source: 'largeTrade',
      hits: entry.hits,
    });
  }
  markers.sort((a, b) => a.time - b.time || (a.letter === 'L' ? -1 : 1));
  return markers;
}

/**
 * Маркеры TWAP по сетке клипов (start + i×interval), без привязки к свечам.
 * Бар текущего ТФ выбирает getChartBarMarksForRange.
 */
export function buildEventTimeTwapChartMarkers(
  algos: readonly {
    /** Сторона */
    side: 'buy' | 'sell';
    /** Объём клипа */
    volume: number;
    /** Интервал, ms */
    intervalMs: number;
    /** Число ударов */
    count: number;
    /** Старт, ms */
    startTime: number;
    /** Последний удар, ms */
    lastTime: number;
    /** Live TWAP (иначе точка полупрозрачная) */
    active?: boolean;
  }[],
  colors: { buy: string; sell: string; buyFill: string; sellFill: string },
): ReplayAlgoChartMarker[] {
  if (algos.length === 0) return [];
  const byKey = new Map<
    string,
    { time: number; side: 'buy' | 'sell'; hits: ReplayAlgoMarkerHit[]; confirmed: boolean }
  >();
  const draftColor = readCssVar('--muted-foreground') || '#94a3b8';
  for (const algo of algos) {
    if (!(algo.count > 0) || !(algo.intervalMs > 0) || !(algo.startTime > 0)) continue;
    const side = algo.side === 'sell' ? 'sell' : 'buy';
    const count = Math.min(Math.max(1, Math.floor(algo.count)), 500);
    const active = algo.active !== false;
    const confirmed = isMoexAlgoPatternConfirmed(algo);
    for (let i = 0; i < count; i += 1) {
      const timeMs = algo.startTime + i * algo.intervalMs;
      if (algo.lastTime > 0 && timeMs > algo.lastTime + algo.intervalMs) break;
      const time = Math.floor(timeMs / 1000);
      if (!(time > 0)) continue;
      const key = `${time}|${side}`;
      const hit: ReplayAlgoMarkerHit = { timeMs, volume: algo.volume, side, active };
      const existing = byKey.get(key);
      if (existing) {
        existing.hits.push(hit);
        if (confirmed) existing.confirmed = true;
        continue;
      }
      byKey.set(key, { time, side, hits: [hit], confirmed });
    }
  }

  const markers: ReplayAlgoChartMarker[] = [];
  for (const entry of byKey.values()) {
    const isBuy = entry.side === 'buy';
    entry.hits.sort((a, b) => a.timeMs - b.timeMs);
    const sideColor = entry.confirmed ? (isBuy ? colors.buy : colors.sell) : draftColor;
    markers.push({
      time: entry.time,
      price: 0,
      position: isBuy ? 'belowBar' : 'aboveBar',
      letter: isBuy ? 'L' : 'S',
      fillColor: sideColor,
      textColor: sideColor,
      source: 'algo',
      shape: 'dot',
      hits: entry.hits,
      active: entry.hits.some((hit) => hit.active !== false),
    });
  }
  markers.sort((a, b) => a.time - b.time || (a.letter === 'L' ? -1 : 1));
  return markers;
}
