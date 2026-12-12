import { describe, expect, it } from 'vitest';

import {
  ReplayIceV2Tracker,
  advanceReplayIceV2,
  buildReplayIceV2ChartSegments,
  createReplayIceV2RealtimeEngine,
  mapStoredDetectionsToReplayIceV2Levels,
  projectStoredReplayIceV2,
  type ReplayIceV2BookFrame,
} from './replay-ice-v2';
import type { ReplayTimelineEvent } from './replay-api';

describe('replay-ice-v2', () => {
  it('детектит ice при объёме ≥ 100 и сохраняет первоначальный volume', () => {
    const tracker = new ReplayIceV2Tracker('SI-12.26', 100);
    const { items, changed } = tracker.onBook(
      [
        { side: 'bid', price: 85100, volume: 1200 },
        { side: 'ask', price: 85200, volume: 50 },
      ],
      1_000,
    );
    expect(changed).toBe(true);
    expect(items).toHaveLength(1);
    expect(items[0].appearedAtMs).toBe(1_000);
    expect(items[0].volume).toBe(1200);

    const next = tracker.onBook(
      [
        { side: 'bid', price: 85100, volume: 1500 },
        { side: 'ask', price: 85200, volume: 50 },
      ],
      1_500,
    );
    expect(next.changed).toBe(false);
    expect(next.items[0].volume).toBe(1200);
    expect(next.items[0].appearedAtMs).toBe(1_000);
  });

  it('снимает ice когда цена пропала из стакана', () => {
    const tracker = new ReplayIceV2Tracker('SI-12.26', 100);
    tracker.onBook([{ side: 'bid', price: 85100, volume: 1200 }], 1_000);
    const { items, changed } = tracker.onBook(
      [
        { side: 'bid', price: 85000, volume: 200 },
        { side: 'ask', price: 85300, volume: 200 },
      ],
      2_000,
    );
    expect(changed).toBe(true);
    expect(items.some((level) => level.price === 85100)).toBe(false);
    expect(items).toHaveLength(2);
    const day = tracker.dayLevels();
    const finished = day.find((level) => level.price === 85100);
    expect(finished?.active).toBe(false);
    expect(finished?.finishedAtMs).toBe(2_000);
  });

  it('снимает ice при объёме ниже порога', () => {
    const tracker = new ReplayIceV2Tracker('SI-12.26', 100);
    tracker.onBook([{ side: 'ask', price: 86000, volume: 500 }], 10);
    const { items } = tracker.onBook([{ side: 'ask', price: 86000, volume: 10 }], 20);
    expect(items).toHaveLength(0);
  });

  it('при снятии ниже порога сохраняет первоначальный объём (не остаток)', () => {
    const tracker = new ReplayIceV2Tracker('SI-12.26', 500);
    tracker.onBook([{ side: 'ask', price: 83286, volume: 1200 }], 10);
    tracker.onBook([{ side: 'ask', price: 83286, volume: 800 }], 15);
    tracker.onBook([{ side: 'ask', price: 83286, volume: 2 }], 20);
    const finished = tracker.dayLevels().find((level) => level.price === 83286);
    expect(finished?.active).toBe(false);
    expect(finished?.volume).toBe(1200);
    const segments = buildReplayIceV2ChartSegments({
      levels: tracker.dayLevels(),
      playheadMs: 60_000,
      barSec: 60,
    });
    expect(segments).toHaveLength(1);
    expect(segments[0].label).toBe('1200');
    expect(segments[0].color).toBe('#e04040');
  });

  it('resolveReplayIceMinVolume — tape floor + настройка', async () => {
    const { resolveReplayIceMinVolume } = await import('./replay-ice-v2');
    expect(resolveReplayIceMinVolume('SI-12.26', 500)).toBe(500);
    expect(resolveReplayIceMinVolume('SI-12.26', 0)).toBe(100);
    expect(resolveReplayIceMinVolume('CNYRUB_TOM', 100)).toBe(10_000);
    expect(resolveReplayIceMinVolume('CNYRUB_TOM', 25_000)).toBe(25_000);
    expect(resolveReplayIceMinVolume('CNY-12.26', 100)).toBe(20_000);
    expect(resolveReplayIceMinVolume('CNYRUBF', 100)).toBe(20_000);
    expect(resolveReplayIceMinVolume('CNYRUBF', 25_000)).toBe(25_000);
  });

  it('buildReplayIceV2ChartSegments фильтрует по minVolume', () => {
    const levels = [
      {
        symbol: 'CNYRUB_TOM',
        side: 'bid' as const,
        price: 12.3,
        volume: 12_000,
        appearedAtMs: 60_000,
        updatedAtMs: 120_000,
        active: false,
        finishedAtMs: 120_000,
      },
      {
        symbol: 'CNYRUB_TOM',
        side: 'ask' as const,
        price: 12.31,
        volume: 30_000,
        appearedAtMs: 60_000,
        updatedAtMs: 120_000,
        active: true,
        finishedAtMs: null,
      },
    ];
    const segments = buildReplayIceV2ChartSegments({
      levels,
      playheadMs: 120_000,
      barSec: 60,
      minVolume: 20_000,
    });
    expect(segments).toHaveLength(1);
    expect(segments[0]!.volume).toBe(30_000);
  });

  it('фильтр minVolume отсекает мелкие новые уровни', () => {
    const tracker = new ReplayIceV2Tracker('SI-12.26', 500);
    const small = tracker.onBook([{ side: 'bid', price: 85100, volume: 200 }], 1_000);
    expect(small.items).toHaveLength(0);
    const large = tracker.onBook([{ side: 'bid', price: 85100, volume: 600 }], 2_000);
    expect(large.items).toHaveLength(1);
    expect(large.items[0].volume).toBe(600);
  });

  it('повтор на той же цене — новый эпизод', () => {
    const tracker = new ReplayIceV2Tracker('SI-12.26', 100);
    tracker.onBook([{ side: 'bid', price: 85100, volume: 1200 }], 1_000);
    tracker.onBook([{ side: 'bid', price: 85100, volume: 40 }], 2_000);
    const { items, changed } = tracker.onBook(
      [{ side: 'bid', price: 85100, volume: 900 }],
      5_000,
    );
    expect(changed).toBe(true);
    expect(items).toHaveLength(1);
    expect(items[0].appearedAtMs).toBe(5_000);
    const day = tracker.dayLevels();
    expect(day).toHaveLength(2);
  });

  it('realtime engine прогоняет кадры до playhead', () => {
    const frames: ReplayIceV2BookFrame[] = [
      { timeMs: 1000, levels: [{ side: 'bid', price: 100, volume: 200 }] },
      { timeMs: 2000, levels: [{ side: 'bid', price: 100, volume: 40 }] },
      { timeMs: 3000, levels: [{ side: 'ask', price: 110, volume: 300 }] },
    ];
    const events: ReplayTimelineEvent[] = frames.map((frame) => ({
      t: new Date(frame.timeMs).toISOString(),
      kind: 'orderbook',
      orderbook: {
        bids:
          frame.levels
            .filter((level) => level.side === 'bid')
            .map((level) => ({ price: level.price, volume: level.volume })) ?? [],
        asks:
          frame.levels
            .filter((level) => level.side === 'ask')
            .map((level) => ({ price: level.price, volume: level.volume })) ?? [],
      },
    }));
    const engine = createReplayIceV2RealtimeEngine(events, 'SI-12.26');
    const at1500 = advanceReplayIceV2(engine, 1500);
    expect(at1500.filter((level) => level.active)).toHaveLength(1);
    expect(at1500[0].price).toBe(100);

    const at2500 = advanceReplayIceV2(engine, 2500);
    expect(at2500.filter((level) => level.active)).toHaveLength(0);
    expect(at2500.some((level) => !level.active && level.price === 100)).toBe(true);

    const atSeekBack = advanceReplayIceV2(engine, 1500);
    expect(atSeekBack.filter((level) => level.active)).toHaveLength(1);
  });

  it('buildReplayIceV2ChartSegments — размер в подписи, цвет по стороне', () => {
    const segments = buildReplayIceV2ChartSegments({
      levels: [
        {
          symbol: 'SI-12.26',
          side: 'bid',
          price: 85100,
          volume: 1200,
          appearedAtMs: 60_000,
          updatedAtMs: 90_000,
          active: true,
          finishedAtMs: null,
        },
      ],
      playheadMs: 120_000,
      barSec: 60,
    });
    expect(segments).toHaveLength(1);
    expect(segments[0].label).toBe('1200');
    expect(segments[0].color).toBe('#24ae64');
    expect(segments[0].timeFrom).toBe(60);
    expect(segments[0].timeTo).toBe(120);
  });

  it('активный ice рисуется с бара детекции без pad за playhead', () => {
    const segments = buildReplayIceV2ChartSegments({
      levels: [
        {
          symbol: 'SI-12.26',
          side: 'ask',
          price: 86000,
          volume: 500,
          appearedAtMs: 60_500,
          updatedAtMs: 61_000,
          active: true,
          finishedAtMs: null,
        },
      ],
      playheadMs: 65_000,
      barSec: 60,
    });
    expect(segments).toHaveLength(1);
    expect(segments[0].timeFrom).toBe(60);
    // Бар playhead (60), не 60+pad в будущее.
    expect(segments[0].timeTo).toBe(60);
    expect(segments[0].active).toBe(true);
  });

  it('buildReplayIceV2ChartSegments — пауза после finished → две линии; перекрытие → min-max', () => {
    const levelsWithGap = [
      {
        symbol: 'SI-12.26',
        side: 'ask' as const,
        price: 85100,
        volume: 1050,
        appearedAtMs: 60_000,
        updatedAtMs: 120_000,
        active: false,
        finishedAtMs: 120_000,
      },
      {
        symbol: 'SI-12.26',
        side: 'ask' as const,
        price: 85100,
        volume: 1055,
        appearedAtMs: 300_000,
        updatedAtMs: 360_000,
        active: false,
        finishedAtMs: 360_000,
      },
    ];
    const withoutBars = buildReplayIceV2ChartSegments({
      levels: levelsWithGap,
      playheadMs: 400_000,
      barSec: 60,
    });
    expect(withoutBars).toHaveLength(2);
    expect(withoutBars.map((s) => s.label)).toEqual(['1050', '1055']);

    /** Проели → новый ice: clear bars не склеивают. */
    const withClear = buildReplayIceV2ChartSegments({
      levels: levelsWithGap,
      playheadMs: 400_000,
      barSec: 60,
      bars: [{ time: 180, high: 85000, low: 84900 }],
    });
    expect(withClear).toHaveLength(2);
    expect(withClear.map((s) => s.label)).toEqual(['1050', '1055']);

    const levelsOverlap = [
      {
        symbol: 'SI-12.26',
        side: 'ask' as const,
        price: 85100,
        volume: 1050,
        appearedAtMs: 60_000,
        updatedAtMs: 320_000,
        active: false,
        finishedAtMs: 320_000,
      },
      {
        symbol: 'SI-12.26',
        side: 'ask' as const,
        price: 85100,
        volume: 1055,
        appearedAtMs: 300_000,
        updatedAtMs: 360_000,
        active: false,
        finishedAtMs: 360_000,
      },
    ];
    const withOverlap = buildReplayIceV2ChartSegments({
      levels: levelsOverlap,
      playheadMs: 400_000,
      barSec: 60,
      bars: [{ time: 310, high: 85100, low: 85050 }],
    });
    expect(withOverlap).toHaveLength(1);
    expect(withOverlap[0].label).toBe('1050-1055');
    expect(withOverlap[0].timeFrom).toBe(60);
    expect(withOverlap[0].timeTo).toBe(360);
    expect(withOverlap[0].price).toBe(85100);
  });

  it('buildReplayIceV2ChartSegments — CNYRUB: пауза после finished → две линии', () => {
    const levelsWithGap = [
      {
        symbol: 'CNYRUB_TOM',
        side: 'bid' as const,
        price: 12.3125,
        volume: 10635,
        appearedAtMs: 60_000,
        updatedAtMs: 120_000,
        active: false,
        finishedAtMs: 120_000,
      },
      {
        symbol: 'CNYRUB_TOM',
        side: 'bid' as const,
        price: 12.3125,
        volume: 11087,
        appearedAtMs: 300_000,
        updatedAtMs: 400_000,
        active: true,
        finishedAtMs: null,
      },
    ];
    expect(
      buildReplayIceV2ChartSegments({
        levels: levelsWithGap,
        playheadMs: 400_000,
        barSec: 60,
        bars: [{ time: 180, high: 12.3125, low: 12.2925 }],
        pointSize: 0.0005,
      }),
    ).toHaveLength(2);

    const levelsOverlap = [
      {
        symbol: 'CNYRUB_TOM',
        side: 'bid' as const,
        price: 12.3125,
        volume: 10635,
        appearedAtMs: 60_000,
        updatedAtMs: 320_000,
        active: false,
        finishedAtMs: 320_000,
      },
      {
        symbol: 'CNYRUB_TOM',
        side: 'bid' as const,
        price: 12.3125,
        volume: 11087,
        appearedAtMs: 300_000,
        updatedAtMs: 400_000,
        active: true,
        finishedAtMs: null,
      },
    ];
    const withOverlap = buildReplayIceV2ChartSegments({
      levels: levelsOverlap,
      playheadMs: 400_000,
      barSec: 60,
      bars: [{ time: 310, high: 12.3125, low: 12.2925 }],
      pointSize: 0.0005,
    });
    expect(withOverlap).toHaveLength(1);
    expect(withOverlap[0]!.label).toBe('10635-11087');
  });

  it('projectStoredReplayIceV2 фильтрует по playhead и снимает finished', () => {
    const levels = mapStoredDetectionsToReplayIceV2Levels(
      [
        {
          appearedAt: '2026-10-21T07:06:37+03:00',
          side: 'bid',
          price: 83339,
          volume: 1003,
          symbol: 'SI-12.26',
        },
        {
          appearedAt: '2026-10-21T10:00:00+03:00',
          finishedAt: '2026-10-21T10:05:00+03:00',
          side: 'ask',
          price: 83200,
          volume: 500,
        },
      ],
      'SI-12.26',
    );
    expect(levels).toHaveLength(2);

    const beforeAsk = projectStoredReplayIceV2(levels, Date.parse('2026-10-21T09:00:00+03:00'));
    expect(beforeAsk).toHaveLength(1);
    expect(beforeAsk[0].price).toBe(83339);
    expect(beforeAsk[0].active).toBe(true);

    const duringAsk = projectStoredReplayIceV2(levels, Date.parse('2026-10-21T10:02:00+03:00'));
    expect(duringAsk).toHaveLength(2);
    expect(duringAsk.find((l) => l.price === 83200)?.active).toBe(true);

    const afterAsk = projectStoredReplayIceV2(levels, Date.parse('2026-10-21T10:06:00+03:00'));
    expect(afterAsk.find((l) => l.price === 83200)?.active).toBe(false);
    expect(afterAsk.find((l) => l.price === 83200)?.finishedAtMs).toBe(
      Date.parse('2026-10-21T10:05:00+03:00'),
    );
  });
});
