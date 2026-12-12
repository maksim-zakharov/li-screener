import { describe, expect, it } from 'vitest';

import {
  mapReplayChartStepToResolution,
  mergeReplayCandlesWithHistory,
} from './replay-history-candles';
import type { ReplayTradeCandle } from './replay-trades-candles';

describe('replay-history-candles', () => {
  it('mapReplayChartStepToResolution мапит ТФ реплея', () => {
    expect(mapReplayChartStepToResolution(1)).toBe('1S');
    expect(mapReplayChartStepToResolution(5)).toBe('5S');
    expect(mapReplayChartStepToResolution(15)).toBe('15S');
    expect(mapReplayChartStepToResolution(60)).toBe('1');
    expect(mapReplayChartStepToResolution(300)).toBe('5');
    expect(mapReplayChartStepToResolution(900)).toBe('15');
    expect(mapReplayChartStepToResolution(3600)).toBe('60');
  });

  it('mergeReplayCandlesWithHistory оставляет историю до дня и live с дня', () => {
    const dayStart = 1_728_432_000; // условная полночь
    const history: ReplayTradeCandle[] = [
      { time: dayStart - 600, open: 1, high: 2, low: 1, close: 1.5, volume: 10 },
      { time: dayStart, open: 9, high: 9, low: 9, close: 9, volume: 1 }, // отсечётся
    ];
    const live: ReplayTradeCandle[] = [
      { time: dayStart, open: 3, high: 4, low: 2, close: 3.5, volume: 5 },
      { time: dayStart + 300, open: 3.5, high: 5, low: 3, close: 4, volume: 7 },
    ];
    const merged = mergeReplayCandlesWithHistory(history, live, dayStart);
    expect(merged.map((c) => c.time)).toEqual([dayStart - 600, dayStart, dayStart + 300]);
    expect(merged[0].close).toBe(1.5);
    expect(merged[1].close).toBe(3.5);
    expect(merged[1].volume).toBe(5);
  });

  it('на пересечении времени побеждает live', () => {
    const dayStart = 1000;
    const history: ReplayTradeCandle[] = [
      { time: 900, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ];
    const live: ReplayTradeCandle[] = [
      { time: 900, open: 2, high: 2, low: 2, close: 2, volume: 2 },
    ];
    // 900 < dayStart → history кладётся, затем live перезаписывает
    const merged = mergeReplayCandlesWithHistory(history, live, dayStart);
    expect(merged).toHaveLength(1);
    expect(merged[0].close).toBe(2);
  });
});
