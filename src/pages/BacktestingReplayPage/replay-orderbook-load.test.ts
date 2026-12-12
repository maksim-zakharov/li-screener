import { describe, expect, it } from 'vitest';
import type { ReplayTimelineEvent } from './replay-api';
import {
  appendThinnedOrderbooks,
  REPLAY_ORDERBOOK_DAY_MIN_GAP_MS,
  trimReplayOrderbookEventDepth,
} from './replay-orderbook-load';

function ob(ms: number, levels: number = 20): ReplayTimelineEvent {
  const bids = Array.from({ length: levels }, (_, i) => ({ price: 100 - i, volume: 1 }));
  const asks = Array.from({ length: levels }, (_, i) => ({ price: 101 + i, volume: 1 }));
  return {
    t: new Date(ms).toISOString(),
    kind: 'orderbook',
    symbol: 'SI',
    orderbook: { depth: levels, bids, asks },
  };
}

describe('replay-orderbook-load', () => {
  it('обрезает глубину стакана', () => {
    const trimmed = trimReplayOrderbookEventDepth(ob(1_000, 20), 5);
    expect(Array.isArray(trimmed.orderbook?.bids) && trimmed.orderbook.bids).toHaveLength(5);
    expect(Array.isArray(trimmed.orderbook?.asks) && trimmed.orderbook.asks).toHaveLength(5);
    expect(trimmed.orderbook?.depth).toBe(5);
  });

  it('прореживает ASC-страницы с шагом minGap', () => {
    const page = [ob(1_000), ob(1_200), ob(1_500), ob(2_100), ob(2_500)];
    const thinned = appendThinnedOrderbooks([], page, 1_000);
    expect(thinned.map((e) => Date.parse(e.t))).toEqual([1_500, 2_500]);
  });

  it('учитывает хвост предыдущих страниц', () => {
    const first = appendThinnedOrderbooks([], [ob(1_000), ob(1_500)], REPLAY_ORDERBOOK_DAY_MIN_GAP_MS);
    // first → [1500] (1000 заменён в бакете); 1800 в том же бакете от 1500; 3000 — новый.
    const second = appendThinnedOrderbooks(first, [ob(1_800), ob(3_000)], REPLAY_ORDERBOOK_DAY_MIN_GAP_MS);
    expect(second.map((e) => Date.parse(e.t))).toEqual([1_800, 3_000]);
  });
});
