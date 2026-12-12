import { describe, expect, it } from 'vitest';
import { MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER } from '../ScalpingMoex/detection/moex-algo-detection';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import { buildReplayActiveTwapBadges } from './replay-active-twaps';

function pattern(patch: Partial<MoexAlgoPattern> = {}): MoexAlgoPattern {
  return {
    volume: 100,
    side: 'buy',
    intervalMs: 2_000,
    count: 8,
    startTime: 1_000_000,
    lastTime: 1_000_000 + 7 * 2_000,
    active: false,
    ...patch,
  };
}

describe('buildReplayActiveTwapBadges', () => {
  const start = 1_000_000;
  const intervalMs = 2_000;

  it('до старта и до минимальной длины плашки нет', () => {
    const algo = pattern();
    expect(buildReplayActiveTwapBadges([algo], start - 1, 'CNYRUBF')).toEqual([]);
    // 1 удар — ещё не черновик (minLength=2)
    expect(buildReplayActiveTwapBadges([algo], start, 'CNYRUBF')).toEqual([]);
  });

  it('с 2 ударами показывает черновик', () => {
    const badges = buildReplayActiveTwapBadges([pattern()], start + intervalMs, 'CNYRUBF');
    expect(badges).toHaveLength(1);
    expect(badges[0]).toMatchObject({
      symbol: 'CNYRUBF',
      side: 'buy',
      volume: 100,
      intervalMs,
      count: 2,
      startTime: start,
      lastTime: start + intervalMs,
    });
  });

  it('в середине серии показывает удары только до playhead', () => {
    const badges = buildReplayActiveTwapBadges([pattern()], start + 5 * intervalMs, 'CNYRUBF');
    expect(badges).toHaveLength(1);
    expect(badges[0]).toMatchObject({
      symbol: 'CNYRUBF',
      side: 'buy',
      volume: 100,
      intervalMs,
      count: 6,
      startTime: start,
      lastTime: start + 5 * intervalMs,
    });
  });

  it('после последнего удара в окне debounce серия ещё жива целиком', () => {
    const algo = pattern();
    const playhead = algo.lastTime + intervalMs;
    const badges = buildReplayActiveTwapBadges([algo], playhead, 'SI');
    expect(badges).toHaveLength(1);
    expect(badges[0]?.count).toBe(8);
    expect(badges[0]?.lastTime).toBe(algo.lastTime);
  });

  it('после debounce серия пропадает', () => {
    const algo = pattern();
    const playhead = algo.lastTime + intervalMs * MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER + 1;
    expect(buildReplayActiveTwapBadges([algo], playhead, 'SI')).toEqual([]);
  });

  it('сортирует более свежий lastTime выше', () => {
    const older = pattern({ side: 'sell' });
    const newerStart = start + 4 * intervalMs;
    const newer = pattern({
      side: 'buy',
      volume: 200,
      startTime: newerStart,
      count: 6,
      lastTime: newerStart + 5 * intervalMs,
    });
    const playhead = newer.lastTime + 500;
    const badges = buildReplayActiveTwapBadges([older, newer], playhead, 'USDRUBF');
    expect(badges.map((badge) => badge.side)).toEqual(['buy', 'sell']);
  });
});
