import { describe, expect, it } from 'vitest';

import {
  findReplayCandleIndexAtPlayhead,
  isReplayVisibleRangeFollowingRealtime,
  resolveReplayChartTimeScaleAction,
  resolveReplayVisibleRangeAroundPlayhead,
} from './replay-chart-time-scale';

describe('replay chart time scale', () => {
  it('считает follow, пока последняя свеча у правого края', () => {
    expect(isReplayVisibleRangeFollowingRealtime({ from: 0, to: 104 }, 100)).toBe(true);
    expect(isReplayVisibleRangeFollowingRealtime({ from: 50, to: 99 }, 100)).toBe(true);
    expect(isReplayVisibleRangeFollowingRealtime({ from: 10, to: 80 }, 100)).toBe(false);
  });

  it('индекс свечи у playhead', () => {
    expect(findReplayCandleIndexAtPlayhead([100, 200, 300], 250_000)).toBe(1);
  });

  it('visible range вокруг playhead', () => {
    const range = resolveReplayVisibleRangeAroundPlayhead({
      candleCount: 500,
      playheadIndex: 10,
      visibleBars: 100,
      rightOffsetBars: 20,
    });
    expect(range?.from).toBe(0);
    expect(range?.to).toBe(100);
  });

  it('пустой ряд / нет range — follow по умолчанию', () => {
    expect(isReplayVisibleRangeFollowingRealtime(null, 0)).toBe(true);
    expect(isReplayVisibleRangeFollowingRealtime(undefined, 10)).toBe(true);
  });

  it('OHLC той же свечи не двигает шкалу', () => {
    expect(
      resolveReplayChartTimeScaleAction({
        wasEmpty: false,
        shrunk: false,
        grew: false,
        followRealtime: true,
      }),
    ).toBe('none');
  });

  it('новая свеча не двигает шкалу (автоскролл выкл.)', () => {
    expect(
      resolveReplayChartTimeScaleAction({
        wasEmpty: false,
        shrunk: false,
        grew: true,
        followRealtime: true,
      }),
    ).toBe('none');
    expect(
      resolveReplayChartTimeScaleAction({
        wasEmpty: false,
        shrunk: false,
        grew: true,
        followRealtime: false,
      }),
    ).toBe('none');
  });

  it('пусто или seek назад — zoom', () => {
    expect(
      resolveReplayChartTimeScaleAction({
        wasEmpty: true,
        shrunk: false,
        grew: true,
        followRealtime: false,
      }),
    ).toBe('zoom');
    expect(
      resolveReplayChartTimeScaleAction({
        wasEmpty: false,
        shrunk: true,
        grew: false,
        followRealtime: false,
      }),
    ).toBe('zoom');
  });
});
