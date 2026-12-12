import { describe, expect, it } from 'vitest';
import type { ReplayTimelineEvent } from './replay-api';
import {
  appendReplayLoadStreamPage,
  applyReplayLoadChunkToDay,
  createReplayLoadDayBuffer,
} from './replay-load-buffer';

function trade(ms: number, id: number): ReplayTimelineEvent {
  return {
    t: new Date(ms).toISOString(),
    kind: 'trade',
    symbol: 'SI',
    trade: { tradeId: id, price: 1, qty: 1, side: 'buy', board: 'RFUD' },
  };
}

function ob(ms: number): ReplayTimelineEvent {
  return {
    t: new Date(ms).toISOString(),
    kind: 'orderbook',
    symbol: 'SI',
    orderbook: { depth: 1, bids: [{ price: 1, volume: 1 }], asks: [{ price: 2, volume: 1 }] },
  };
}

describe('replay-load-buffer', () => {
  it('сливает chunk в day и считает coverage/VP', () => {
    const day = createReplayLoadDayBuffer();
    day.trades = [trade(1_000, 1)];
    const snap = applyReplayLoadChunkToDay({
      day,
      chunkFromMs: 2_000,
      chunkToMs: 5_000,
      chunkTrades: [trade(3_000, 2)],
      chunkOrderbooks: [ob(2_500)],
    });
    expect(snap.events.map((e) => e.kind)).toEqual(['trade', 'orderbook', 'trade']);
    expect(snap.vpTrades).toHaveLength(2);
    expect(snap.coverage.length).toBeGreaterThan(0);
    expect(snap.tradesCoverage.length).toBeGreaterThan(0);
    expect(snap.orderbooksCoverage.length).toBeGreaterThan(0);
    expect(snap.extent?.from).toBe(1_000);
    expect(snap.extent?.to).toBe(3_000);
    expect(snap.tradesExtent?.to).toBe(3_000);
    expect(snap.orderbooksExtent?.to).toBe(2_500);
  });

  it('перезаписывает события внутри chunk-окна', () => {
    let day = createReplayLoadDayBuffer();
    const first = applyReplayLoadChunkToDay({
      day,
      chunkFromMs: 0,
      chunkToMs: 10_000,
      chunkTrades: [trade(1_000, 1), trade(2_000, 2)],
      chunkOrderbooks: [],
    });
    day = first.day;
    const second = applyReplayLoadChunkToDay({
      day,
      chunkFromMs: 0,
      chunkToMs: 10_000,
      chunkTrades: [trade(1_500, 3)],
      chunkOrderbooks: [ob(1_200)],
    });
    expect(second.events).toHaveLength(2);
    expect(second.events[0].kind).toBe('orderbook');
    expect(second.day.trades).toHaveLength(1);
  });

  it('ASC-append стримов считает раздельные coverage', () => {
    let day = createReplayLoadDayBuffer();
    const afterTrades = appendReplayLoadStreamPage({
      day,
      stream: 'trades',
      pageEvents: [trade(1_000, 1), trade(2_000, 2)],
    });
    day = afterTrades.day;
    const afterObs = appendReplayLoadStreamPage({
      day,
      stream: 'orderbooks',
      pageEvents: [ob(1_500), ob(1_700), ob(3_000)],
      orderbookMinGapMs: 1_000,
    });
    expect(afterObs.day.trades).toHaveLength(2);
    expect(afterObs.day.orderbooks).toHaveLength(2);
    expect(afterObs.tradesCoverage.length).toBeGreaterThan(0);
    expect(afterObs.orderbooksCoverage.length).toBeGreaterThan(0);
  });
});

