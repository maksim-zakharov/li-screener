// @ts-nocheck
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import type { ReplayTradeCandle } from '../../pages/BacktestingReplayPage/replay-trades-candles';

/**
 * Округляет ms вниз к началу минутной свечи (unix sec).
 */
export function floorMsToMinuteSec(ms: number): number {
  return Math.floor(ms / 60_000) * 60;
}

/**
 * Отпечаток TWAP-паттернов для перезагрузки свечей / маркеров.
 */
export function twapPatternsEpoch(patterns: readonly { startTime: number; count: number; lastTime: number; volume: number; side: string }[]): string {
  return patterns
    .map((p) => `${p.side}:${p.volume}:${p.startTime}:${p.count}:${p.lastTime}`)
    .sort()
    .join('|');
}

/**
 * Добавляет заглушки 1m-свечей на минуты ударов TWAP / sizes, которых ещё нет в истории.
 * Цена — close последней известной свечи (для createShape L/S у high/low).
 */
export function extendCandlesForAlgoHits(
  candles: readonly ReplayTradeCandle[],
  algos: readonly MoexAlgoPattern[],
  sizeTimesMs: readonly number[] = [],
): ReplayTradeCandle[] {
  if (algos.length === 0 && sizeTimesMs.length === 0) {
    return [...candles];
  }
  if (candles.length === 0) {
    return [];
  }

  const byTime = new Map<number, ReplayTradeCandle>();
  for (const candle of candles) {
    byTime.set(candle.time, candle);
  }

  let last = candles[candles.length - 1]!;

  const ensureBar = (hitMs: number) => {
    if (!(hitMs > 0)) return;
    const barSec = floorMsToMinuteSec(hitMs);
    if (byTime.has(barSec)) return;
    const price = last.close;
    if (!(price > 0)) return;
    const stub: ReplayTradeCandle = {
      time: barSec,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: 0,
    };
    byTime.set(barSec, stub);
    if (barSec >= last.time) {
      last = stub;
    }
  };

  for (const algo of algos) {
    if (!(algo.count > 0) || !(algo.intervalMs > 0) || !(algo.startTime > 0)) continue;
    for (let i = 0; i < algo.count; i++) {
      ensureBar(algo.startTime + i * algo.intervalMs);
    }
  }
  for (const timeMs of sizeTimesMs) {
    ensureBar(timeMs);
  }

  return [...byTime.values()].sort((a, b) => a.time - b.time);
}
