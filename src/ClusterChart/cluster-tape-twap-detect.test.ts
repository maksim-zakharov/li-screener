import { describe, expect, it } from 'vitest';
import {
  detectClusterChartTwapPatterns,
  detectClusterChartTwapPatternsLegacy,
} from './cluster-chart-twap';
import { detectClusterTapeTwapPatterns } from './cluster-tape-twap-detect';
import type { ClusterChartTrade } from './cluster-chart-types';

function trade(
  timeMs: number,
  qty: number,
  side: 'buy' | 'sell',
  price = 12.3,
): ClusterChartTrade {
  return {
    id: `${timeMs}-${qty}-${side}`,
    timeMs,
    price,
    qty,
    quoteQty: qty * price,
    side,
  };
}

function series(
  startMs: number,
  intervalMs: number,
  count: number,
  qty: number,
  side: 'buy' | 'sell' = 'buy',
): ClusterChartTrade[] {
  return Array.from({ length: count }, (_, i) => trade(startMs + i * intervalMs, qty, side));
}

describe('cluster-tape-twap-detect', () => {
  it('ловит робота с третьего принта и ровным шагом 1 с', () => {
    const trades = series(1_000_000, 1_000, 5, 250);
    const patterns = detectClusterTapeTwapPatterns(trades, 1_000_000 + 5_000);
    expect(patterns).toHaveLength(1);
    expect(patterns[0]).toMatchObject({
      volume: 250,
      side: 'buy',
      count: 5,
    });
    expect(patterns[0]!.intervalMs).toBeGreaterThanOrEqual(990);
    expect(patterns[0]!.intervalMs).toBeLessThanOrEqual(1_010);
  });

  it('не считает роботом два принта', () => {
    const trades = series(1_000_000, 1_000, 2, 250);
    expect(detectClusterTapeTwapPatterns(trades, 1_003_000)).toEqual([]);
  });

  it('не стартует робота при шаге быстрее 0,5 с', () => {
    const trades = series(1_000_000, 300, 6, 250);
    expect(detectClusterTapeTwapPatterns(trades, 1_002_000)).toEqual([]);
  });

  it('не стартует робота, если два интервала разошлись сильнее допуска Lua', () => {
    const trades = [
      trade(1_000_000, 250, 'buy'),
      trade(1_001_000, 250, 'buy'),
      trade(1_002_050, 250, 'buy'),
    ];
    expect(detectClusterTapeTwapPatterns(trades, 1_003_000)).toEqual([]);
  });

  it('после захвата не сбивается чужим принтом того же лота', () => {
    const trades = [
      ...series(1_000_000, 1_000, 3, 250),
      trade(1_002_400, 250, 'buy'),
      trade(1_003_000, 250, 'buy'),
    ];
    const patterns = detectClusterTapeTwapPatterns(trades, 1_004_000);
    expect(patterns).toHaveLength(1);
    expect(patterns[0]!.count).toBe(4);
    expect(patterns[0]!.lastTime).toBe(1_003_000);
  });

  it('узнаёт робота, если клип склеился с чужой сделкой в ту же миллисекунду', () => {
    const trades = [
      ...series(1_000_000, 1_000, 3, 100),
      trade(1_003_000, 100, 'buy', 12.3),
      trade(1_003_000, 4, 'buy', 12.31),
    ];
    const patterns = detectClusterTapeTwapPatterns(trades, 1_004_000);
    expect(patterns.some((p) => p.volume === 100 && p.count >= 4)).toBe(true);
  });

  it('detectClusterChartTwapPatterns использует Lua-детектор, legacy остаётся старым', () => {
    const even = series(1_000_000, 1_000, 3, 250);
    const lua = detectClusterChartTwapPatterns(even);
    expect(lua).toHaveLength(1);
    expect(lua[0]!.count).toBe(3);

    const jittered = [
      trade(1_000_000, 250, 'buy'),
      trade(1_001_000, 250, 'buy'),
      trade(1_002_080, 250, 'buy'),
    ];
    expect(detectClusterChartTwapPatterns(jittered)).toEqual([]);
    expect(detectClusterChartTwapPatternsLegacy(jittered).length).toBeGreaterThan(0);
  });
});
