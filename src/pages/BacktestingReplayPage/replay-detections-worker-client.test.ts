import { describe, expect, it, vi } from 'vitest';
import { defaultMoexDetectionTickerSettings } from '../ScalpingMoex/moex-detection-settings';
import type { ReplayTimelineEvent } from './replay-api';

vi.hoisted(() => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
    clear: () => undefined,
  });
});

import { detectReplayDetectionsInWorker } from './replay-detections-worker-client';

function tradeEvent(t: string, qty: number): ReplayTimelineEvent {
  return {
    t,
    kind: 'trade',
    symbol: 'SI-12.26',
    trade: { tradeId: 1, price: 100, qty, side: 'buy', board: 'RFUD' },
  };
}

describe('detectReplayDetectionsInWorker', () => {
  it('fallback на main thread, если Worker недоступен', async () => {
    const originalWorker = globalThis.Worker;
    // @ts-expect-error тестовый stub
    globalThis.Worker = undefined;

    const events = [
      tradeEvent('2026-09-28T10:00:00.000Z', 10),
      tradeEvent('2026-09-28T10:00:01.000Z', 20),
    ];
    const result = await detectReplayDetectionsInWorker(events, defaultMoexDetectionTickerSettings());
    expect(Array.isArray(result.items)).toBe(true);
    expect(Array.isArray(result.algos)).toBe(true);

    globalThis.Worker = originalWorker;
  });

  it('AbortSignal отменяет задачу', async () => {
    const originalWorker = globalThis.Worker;
    // @ts-expect-error тестовый stub
    globalThis.Worker = undefined;

    const ac = new AbortController();
    ac.abort();
    await expect(
      detectReplayDetectionsInWorker([], defaultMoexDetectionTickerSettings(), { signal: ac.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    globalThis.Worker = originalWorker;
  });
});
