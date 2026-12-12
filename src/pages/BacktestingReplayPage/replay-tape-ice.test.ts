import { describe, expect, it } from 'vitest';

import {
  advanceReplayTapeIce,
  createReplayTapeIceRealtimeEngine,
  usesReplayTapeIce,
} from './replay-tape-ice';
import type { ReplayTimelineEvent } from './replay-api';

function tradeEvent(
  iso: string,
  price: number,
  qty: number,
  side: 'buy' | 'sell',
): ReplayTimelineEvent {
  return {
    t: iso,
    kind: 'trade',
    trade: { price, qty, side },
  } as ReplayTimelineEvent;
}

describe('replay-tape-ice', () => {
  it('usesReplayTapeIce — CNYRUB_TOM и CNY-фьючерс', () => {
    expect(usesReplayTapeIce('CNYRUB_TOM')).toBe(true);
    expect(usesReplayTapeIce('CNY-12.26')).toBe(true);
    expect(usesReplayTapeIce('SI-12.26')).toBe(false);
  });

  it('накапливает ask-ice по покупкам ≥ 10к и снимает при пробое вверх', () => {
    const t0 = '2026-11-13T10:00:00.000Z';
    const events = [
      tradeEvent(t0, 12.31, 6_000, 'buy'),
      tradeEvent('2026-11-13T10:00:01.000Z', 12.31, 5_000, 'buy'),
      tradeEvent('2026-11-13T10:00:05.000Z', 12.312, 100, 'buy'),
    ];
    const engine = createReplayTapeIceRealtimeEngine(events, 'CNYRUB_TOM');
    const beforeFinish = advanceReplayTapeIce(engine, Date.parse('2026-11-13T10:00:02.000Z'));
    const active = beforeFinish.filter((level) => level.active);
    expect(active).toHaveLength(1);
    expect(active[0]?.side).toBe('ask');
    expect(active[0]?.price).toBe(12.31);
    expect(active[0]?.volume).toBe(11_000);

    const after = advanceReplayTapeIce(engine, Date.parse('2026-11-13T10:00:06.000Z'));
    const live = after.filter((level) => level.active);
    expect(live).toHaveLength(0);
    const finished = after.find((level) => level.price === 12.31 && !level.active);
    expect(finished?.volume).toBe(11_000);
    expect(finished?.finishedAtMs).toBe(Date.parse('2026-11-13T10:00:05.000Z'));
  });

  it('CNY-12.26 порог 20к', () => {
    const events = [
      tradeEvent('2026-11-13T10:00:00.000Z', 11.5, 15_000, 'sell'),
      tradeEvent('2026-11-13T10:00:01.000Z', 11.5, 6_000, 'sell'),
    ];
    const engine = createReplayTapeIceRealtimeEngine(events, 'CNY-12.26');
    const mid = advanceReplayTapeIce(engine, Date.parse('2026-11-13T10:00:00.500Z'));
    expect(mid.filter((level) => level.active)).toHaveLength(0);
    const done = advanceReplayTapeIce(engine, Date.parse('2026-11-13T10:00:02.000Z'));
    const active = done.filter((level) => level.active);
    expect(active).toHaveLength(1);
    expect(active[0]?.side).toBe('bid');
    expect(active[0]?.volume).toBe(21_000);
  });
});
