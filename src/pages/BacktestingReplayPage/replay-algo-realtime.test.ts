import { describe, expect, it } from 'vitest';
import {
  advanceReplayAlgoRealtime,
  createReplayAlgoRealtimeEngine,
  resetReplayAlgoRealtimeEngine,
} from './replay-algo-realtime';
import type { MoexAlgoTrade } from '../ScalpingMoex/detection/moex-algo-detection';
import { detectMoexAlgosFromPrints, buildMoexAlgoDetectionOptions } from '../ScalpingMoex/detection/moex-algo-detection';

describe('replay-algo-realtime', () => {
  const settings = { algoMinVolume: 100, algoMinDurationSec: 0 };

  it('до playhead TWAP ещё нет, после серии — появляется', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const intervalMs = 2_000;
    const trades: MoexAlgoTrade[] = [];
    for (let i = 0; i < 6; i++) {
      trades.push({ time: start + i * intervalMs, volume: 250, side: 'buy' });
    }

    const engine = createReplayAlgoRealtimeEngine(trades);
    const before = advanceReplayAlgoRealtime(engine, start + 2 * intervalMs, settings);
    expect(before.some((p) => p.volume === 250 && p.count >= 4)).toBe(false);

    const after = advanceReplayAlgoRealtime(engine, start + 5 * intervalMs + 1, settings);
    const hit = after.find((p) => p.volume === 250 && p.side === 'buy');
    expect(hit).toBeTruthy();
    expect(hit!.count).toBeGreaterThanOrEqual(4);
    expect(hit!.intervalMs).toBe(intervalMs);
  });

  it('seek назад пересчитывает с начала', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const intervalMs = 2_000;
    const trades: MoexAlgoTrade[] = [];
    for (let i = 0; i < 8; i++) {
      trades.push({ time: start + i * intervalMs, volume: 300, side: 'sell' });
    }
    const engine = createReplayAlgoRealtimeEngine(trades);
    advanceReplayAlgoRealtime(engine, start + 7 * intervalMs, settings);
    expect(engine.session.length).toBeGreaterThan(0);

    const mid = advanceReplayAlgoRealtime(engine, start + 2 * intervalMs, settings);
    expect(mid.some((p) => p.volume === 300 && p.count >= 4)).toBe(false);
    expect(engine.nextIdx).toBeLessThanOrEqual(3);
  });

  it('в конце дня realtime ≈ history batch', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const intervalMs = 5_000;
    const trades: MoexAlgoTrade[] = [];
    for (let i = 0; i < 12; i++) {
      trades.push({ time: start + i * intervalMs, volume: 700, side: 'buy' });
      trades.push({ time: start + i * intervalMs + 3, volume: 50, side: 'sell' });
    }
    const endMs = start + 11 * intervalMs + 1;
    const batch = detectMoexAlgosFromPrints(
      trades,
      buildMoexAlgoDetectionOptions(settings, endMs),
    );
    const engine = createReplayAlgoRealtimeEngine(trades);
    const live = advanceReplayAlgoRealtime(engine, endMs, settings);

    const batchHit = batch.find((p) => p.volume === 700 && p.side === 'buy');
    const liveHit = live.find((p) => p.volume === 700 && p.side === 'buy');
    expect(batchHit).toBeTruthy();
    expect(liveHit).toBeTruthy();
    expect(liveHit!.startTime).toBe(batchHit!.startTime);
    expect(liveHit!.lastTime).toBe(batchHit!.lastTime);
    expect(liveHit!.intervalMs).toBe(batchHit!.intervalMs);
    expect(liveHit!.count).toBe(batchHit!.count);
  });

  it('reset очищает сессию', () => {
    const trades: MoexAlgoTrade[] = [
      { time: 1_000, volume: 200, side: 'buy' },
      { time: 2_000, volume: 200, side: 'buy' },
      { time: 3_000, volume: 200, side: 'buy' },
      { time: 4_000, volume: 200, side: 'buy' },
    ];
    const engine = createReplayAlgoRealtimeEngine(trades);
    advanceReplayAlgoRealtime(engine, 4_000, settings);
    resetReplayAlgoRealtimeEngine(engine);
    expect(engine.session).toEqual([]);
    expect(engine.nextIdx).toBe(0);
  });
});
