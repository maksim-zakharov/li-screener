import { describe, expect, it } from 'vitest';
import {
  mapStoredDetectionToAlgoPattern,
  mapStoredDetectionToLargeTrade,
  mapStoredDetectionsToReplayResult,
} from './replay-stored-detections';
import type { ReplayStoredDetection } from './replay-api';

function row(partial: Partial<ReplayStoredDetection> & Pick<ReplayStoredDetection, 'kind'>): ReplayStoredDetection {
  return {
    appearedAt: '2026-10-29T07:00:00.000Z',
    finishedAt: '2026-10-29T07:05:00.000Z',
    symbol: 'SI-12.26',
    side: 'buy',
    price: 85000,
    volume: 250,
    minVolume: 10,
    source: 'backfill',
    ...partial,
  };
}

describe('replay-stored-detections', () => {
  it('маппит algo из CH', () => {
    const pattern = mapStoredDetectionToAlgoPattern(
      row({
        kind: 'algo',
        meta: JSON.stringify({ intervalMs: 2000, count: 6, active: false, lastTime: 1_700_000_000_000 }),
      }),
    );
    expect(pattern?.volume).toBe(250);
    expect(pattern?.intervalMs).toBe(2000);
    expect(pattern?.count).toBe(6);
  });

  it('маппит largeTrade из CH', () => {
    const hit = mapStoredDetectionToLargeTrade(
      row({
        kind: 'largeTrade',
        side: 'sell',
        volume: 500,
        meta: JSON.stringify({ minPrice: 84900, maxPrice: 84950, count: 3 }),
      }),
    );
    expect(hit?.qty).toBe(500);
    expect(hit?.side).toBe('sell');
    expect(hit?.minPrice).toBe(84900);
  });

  it('собирает result с iceV2 + algo + largeTrade', () => {
    const result = mapStoredDetectionsToReplayResult(
      [
        row({
          kind: 'ice',
          side: 'bid',
          price: 84900,
          volume: 1200,
          finishedAt: null,
        }),
        row({ kind: 'algo', meta: JSON.stringify({ intervalMs: 2000, count: 4, lastTime: Date.parse('2026-10-29T07:01:00.000Z') }) }),
        row({ kind: 'largeTrade', volume: 400 }),
      ],
      'SI-12.26',
    );
    expect(result.algos).toHaveLength(1);
    expect(result.items.some((item) => item.kind === 'iceV2')).toBe(true);
    expect(result.items.some((item) => item.kind === 'algo')).toBe(true);
    expect(result.items.some((item) => item.kind === 'largeTrade')).toBe(true);
  });
});
