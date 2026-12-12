import { describe, expect, it } from 'vitest';
import type { ReplayTimelineEvent } from './replay-api';
import {
  buildReplayCoverageSegments,
  dayBoundsLocal,
  findUnloadedGaps,
  formatReplayDayString,
  mergeLoadedRanges,
  parseReplayDayString,
  partialLoadedExtent,
  pickNextLoadWindow,
  snapToCoverage,
  subtractLoadedRange,
} from './replay-coverage';

describe('replay-coverage', () => {
  it('считает границы локального дня', () => {
    const bounds = dayBoundsLocal('2026-09-27');
    expect(bounds).not.toBeNull();
    expect(bounds!.toMs - bounds!.fromMs).toBe(24 * 60 * 60 * 1000);
  });

  it('парсит и форматирует YYYY-MM-DD в локальной TZ', () => {
    const date = parseReplayDayString('2026-09-28');
    expect(date).toBeDefined();
    expect(formatReplayDayString(date!)).toBe('2026-09-28');
    expect(parseReplayDayString('bad')).toBeUndefined();
  });

  it('склеивает близкие события в сегменты', () => {
    const events: ReplayTimelineEvent[] = [
      {
        t: '2026-09-27T14:30:00.000Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 1, price: 1, qty: 1, side: 'buy', board: 'RFUD' },
      },
      {
        t: '2026-09-27T14:30:30.000Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 2, price: 1, qty: 1, side: 'buy', board: 'RFUD' },
      },
      {
        t: '2026-09-27T15:00:00.000Z',
        kind: 'orderbook',
        symbol: 'SI-12.26',
        orderbook: { depth: 20, bids: [{ price: 1, volume: 1 }], asks: [{ price: 2, volume: 1 }] },
      },
    ];
    const segs = buildReplayCoverageSegments(events, 60_000);
    expect(segs).toHaveLength(2);
    expect(segs[0].fromMs).toBe(Date.parse('2026-09-27T14:30:00.000Z'));
    expect(segs[0].toMs).toBe(Date.parse('2026-09-27T14:30:30.000Z'));
    expect(segs[1].fromMs).toBe(Date.parse('2026-09-27T15:00:00.000Z'));
  });

  it('snapToCoverage тянет в ближайший сегмент', () => {
    const segs = [
      { fromMs: 1000, toMs: 2000 },
      { fromMs: 10_000, toMs: 11_000 },
    ];
    expect(snapToCoverage(1500, segs)).toBe(1500);
    expect(snapToCoverage(5000, segs)).toBe(2000);
  });

  it('resolveReplayLoadWindow берёт min/max из availability', async () => {
    const { resolveReplayLoadWindow } = await import('./replay-coverage');
    const win = resolveReplayLoadWindow({
      day: '2026-09-27',
      minTime: '2026-09-27T15:54:00.000Z',
      maxTime: '2026-09-27T16:10:00.000Z',
      padBeforeMs: 60_000,
    });
    expect(win).not.toBeNull();
    expect(win!.timelineFromMs).toBe(Date.parse('2026-09-27T15:54:00.000Z'));
    expect(win!.fromMs).toBe(win!.timelineFromMs - 60_000);
    expect(win!.toMs).toBe(Date.parse('2026-09-27T16:10:00.000Z') + 1000);
  });

  it('findUnloadedGaps и pickNextLoadWindow приоритизируют клик', () => {
    const gaps = findUnloadedGaps(0, 10_000, [{ fromMs: 2_000, toMs: 4_000 }]);
    expect(gaps).toEqual([
      { fromMs: 0, toMs: 2_000 },
      { fromMs: 4_000, toMs: 10_000 },
    ]);
    expect(pickNextLoadWindow({ gaps, priorityMs: null, maxWindowMs: 60_000 })).toEqual({
      fromMs: 0,
      toMs: 2_000,
    });
    expect(
      pickNextLoadWindow({ gaps, priorityMs: 7_000, padBeforeMs: 1_000, maxWindowMs: 60_000 }),
    ).toEqual({ fromMs: 6_000, toMs: 10_000 });
    expect(
      pickNextLoadWindow({ gaps, priorityMs: 7_000, padBeforeMs: 1_000, maxWindowMs: 2_000 }),
    ).toEqual({ fromMs: 6_000, toMs: 8_000 });
  });

  it('mergeLoadedRanges склеивает перекрытия', () => {
    expect(
      mergeLoadedRanges(
        [
          { fromMs: 0, toMs: 100 },
          { fromMs: 200, toMs: 300 },
        ],
        { fromMs: 90, toMs: 220 },
      ),
    ).toEqual([{ fromMs: 0, toMs: 300 }]);
  });

  it('partialLoadedExtent берёт min(trade, orderbook), не обгоняет стакан', () => {
    const win = { fromMs: 1_000, toMs: 10_000 };
    const events: ReplayTimelineEvent[] = [
      {
        t: new Date(1_500).toISOString(),
        kind: 'orderbook',
        symbol: 'SI',
        orderbook: { depth: 1, bids: [{ price: 1, volume: 1 }], asks: [{ price: 2, volume: 1 }] },
      },
      {
        t: new Date(2_000).toISOString(),
        kind: 'trade',
        symbol: 'SI',
        trade: { tradeId: 1, price: 1, qty: 1, side: 'buy', board: 'RFUD' },
      },
      {
        t: new Date(8_000).toISOString(),
        kind: 'trade',
        symbol: 'SI',
        trade: { tradeId: 2, price: 1, qty: 1, side: 'buy', board: 'RFUD' },
      },
    ];
    // Сделки ушли до 8s, стакан только до 1.5s → прогресс 1.5s, иначе «дырка» без OB навсегда.
    expect(partialLoadedExtent(win, events)).toEqual({ fromMs: 1_000, toMs: 1_501 });
  });

  it('partialLoadedExtent без стакана не помечает прогресс', () => {
    const win = { fromMs: 1_000, toMs: 5_000 };
    const events: ReplayTimelineEvent[] = [
      {
        t: new Date(3_000).toISOString(),
        kind: 'trade',
        symbol: 'SI',
        trade: { tradeId: 1, price: 1, qty: 1, side: 'buy', board: 'RFUD' },
      },
    ];
    expect(partialLoadedExtent(win, events)).toBeNull();
  });

  it('subtractLoadedRange вырезает дыру из середины', () => {
    expect(
      subtractLoadedRange([{ fromMs: 0, toMs: 10_000 }], { fromMs: 3_000, toMs: 7_000 }),
    ).toEqual([
      { fromMs: 0, toMs: 3_000 },
      { fromMs: 7_000, toMs: 10_000 },
    ]);
  });
});
