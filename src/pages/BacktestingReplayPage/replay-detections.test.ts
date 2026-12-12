import { describe, expect, it } from 'vitest';
import {
  buildReplayDensityChartSegments,
  detectReplayDensities,
  detectReplayIcebergs,
  detectReplayLargeTrades,
  detectReplayDetections,
  detectReplayDetectionsProgressive,
  replayDetectionListSortMs,
  replayDetectionSeekMs,
  type ReplayDetectionHit,
} from './replay-detections';
import type { ReplayTimelineEvent } from './replay-api';
import { defaultMoexDetectionTickerSettings } from '../ScalpingMoex/moex-detection-settings';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';

function trade(
  iso: string,
  qty: number,
  side: string,
  price = 100,
): ReplayTimelineEvent {
  return {
    t: iso,
    kind: 'trade',
    symbol: 'SI-12.26',
    trade: { tradeId: 1, price, qty, side, board: 'RFUD' },
  };
}

function book(
  iso: string,
  bids: Array<{ price: number; volume: number }>,
  asks: Array<{ price: number; volume: number }>,
): ReplayTimelineEvent {
  return {
    t: iso,
    kind: 'orderbook',
    symbol: 'SI-12.26',
    orderbook: { depth: 20, bids, asks },
  };
}

describe('replay-detections', () => {
  it('фильтрует крупные сделки по порогу', () => {
    const base = Date.parse('2026-09-28T10:00:00.000Z');
    const events: ReplayTimelineEvent[] = [
      trade(new Date(base).toISOString(), 40, 'buy'),
      trade(new Date(base + 50).toISOString(), 40, 'buy'),
      trade(new Date(base + 80).toISOString(), 30, 'buy'),
      trade(new Date(base + 500).toISOString(), 20, 'sell'),
    ];
    const large = detectReplayLargeTrades(events, 100, 250);
    expect(large).toHaveLength(1);
    expect(large[0]?.qty).toBe(110);
    expect(large[0]?.side).toBe('buy');
    expect(detectReplayLargeTrades(events, 0, 250)).toHaveLength(0);
  });

  it('не суммирует покупки и продажи в один кластер', () => {
    // Кейс SI 10:40: в одном окне ~1к buy и ~0.3к sell — в детекции должны быть раздельно.
    const base = Date.parse('2026-09-29T07:40:01.000Z');
    const events: ReplayTimelineEvent[] = [];
    for (let i = 0; i < 20; i += 1) {
      events.push(trade(new Date(base + i).toISOString(), 50, 'buy', 86000 + i));
    }
    for (let i = 0; i < 10; i += 1) {
      events.push(trade(new Date(base + i * 2).toISOString(), 30, 'sell', 85990 + i));
    }
    const large = detectReplayLargeTrades(events, 100, 250);
    expect(large).toHaveLength(2);
    const buy = large.find((hit) => hit.side === 'buy');
    const sell = large.find((hit) => hit.side === 'sell');
    expect(buy?.qty).toBe(1000);
    expect(sell?.qty).toBe(300);
    expect(large.some((hit) => hit.qty === 1300)).toBe(false);
  });

  it('учитывает окно агрегации крупных сделок', () => {
    const base = Date.parse('2026-09-28T10:00:00.000Z');
    const events: ReplayTimelineEvent[] = [
      trade(new Date(base).toISOString(), 60, 'buy'),
      trade(new Date(base + 180).toISOString(), 60, 'buy'),
    ];
    expect(detectReplayLargeTrades(events, 100, 100)).toHaveLength(0);
    const wide = detectReplayLargeTrades(events, 100, 250);
    expect(wide).toHaveLength(1);
    expect(wide[0]?.qty).toBe(120);
  });

  it('не склеивает сделки через границу календарного бакета', () => {
    // :240 и :260 — разные бакеты 250 мс (явное окно в тесте); по стороне только внутри бакета.
    const base = Date.parse('2026-09-28T10:00:00.240Z');
    const events: ReplayTimelineEvent[] = [
      trade(new Date(base).toISOString(), 600, 'buy'),
      trade(new Date(base + 20).toISOString(), 500, 'buy'),
    ];
    expect(detectReplayLargeTrades(events, 1000, 250)).toHaveLength(0);
    const large = detectReplayLargeTrades(events, 500, 250);
    expect(large).toHaveLength(2);
    expect(large.map((hit) => hit.qty).sort((a, b) => a - b)).toEqual([500, 600]);
  });

  it('не теряет ранние крупные из-за лимита ленты стакана', () => {
    const base = Date.parse('2026-09-29T07:06:16.085Z');
    const events: ReplayTimelineEvent[] = [
      trade(new Date(base).toISOString(), 900, 'buy'),
      trade(new Date(base + 1).toISOString(), 1000, 'buy'),
      trade(new Date(base + 2).toISOString(), 800, 'sell'),
      trade(new Date(base + 3).toISOString(), 900, 'sell'),
    ];
    for (let i = 0; i < 200; i += 1) {
      events.push(trade(new Date(base + 60_000 + i * 300).toISOString(), 10, i % 2 === 0 ? 'buy' : 'sell'));
    }
    const large = detectReplayLargeTrades(events, 1000, 250);
    expect(large.some((hit) => hit.side === 'buy' && hit.qty >= 1900)).toBe(true);
    expect(large.some((hit) => hit.side === 'sell' && hit.qty >= 1700)).toBe(true);
  });

  it('собирает плотность при пороге > 0', () => {
    const base = Date.parse('2026-09-28T10:00:00.000Z');
    const events: ReplayTimelineEvent[] = [
      book(new Date(base).toISOString(), [{ price: 10, volume: 5000 }], [{ price: 11, volume: 10 }]),
      trade(new Date(base + 1000).toISOString(), 100, 'sell', 10),
      book(
        new Date(base + 2000).toISOString(),
        [{ price: 10, volume: 4900 }],
        [{ price: 11, volume: 10 }],
      ),
    ];
    expect(detectReplayDensities(events, 0)).toHaveLength(0);
    const dens = detectReplayDensities(events, 1000);
    expect(dens.length).toBeGreaterThanOrEqual(1);
    expect(dens[0]?.price).toBe(10);
    expect(dens[0]?.side).toBe('bid');
  });

  it('не склеивает повторные появления плотности на той же цене', () => {
    const base = Date.parse('2026-09-28T10:00:00.000Z');
    const keep = 5_000;
    const events: ReplayTimelineEvent[] = [
      book(new Date(base).toISOString(), [{ price: 12.61, volume: 40_000 }], [{ price: 12.62, volume: 10 }]),
      book(new Date(base + 1_000).toISOString(), [], [{ price: 12.62, volume: 10 }]),
      // keep истёк — эпизод должен закрыться
      book(new Date(base + 1_000 + keep + 1_000).toISOString(), [], [{ price: 12.62, volume: 10 }]),
      // новое появление вечером
      book(
        new Date(base + 5_000_000).toISOString(),
        [{ price: 12.61, volume: 5_000 }],
        [{ price: 12.62, volume: 10 }],
      ),
    ];
    const dens = detectReplayDensities(events, 1_000);
    expect(dens.length).toBeGreaterThanOrEqual(2);
    const samePrice = dens.filter((d) => d.price === 12.61 && d.side === 'bid');
    expect(samePrice.length).toBe(2);
    expect(samePrice[0]!.lastTime).toBeLessThan(samePrice[1]!.startTime);
    expect(samePrice[0]!.lastTime - samePrice[0]!.startTime).toBeLessThan(60_000);
  });

  it('закрывает bid-плотность при пробое цены вниз и не тянет lastTime', () => {
    const base = Date.parse('2026-09-28T10:04:47.000Z');
    const events: ReplayTimelineEvent[] = [
      book(new Date(base).toISOString(), [{ price: 12.61, volume: 39_331 }], [{ price: 12.62, volume: 10 }]),
      trade(new Date(base + 2_000).toISOString(), 100, 'sell', 12.6),
      // поздний стакан / сделки не должны продлить эпизод после пробоя
      book(
        new Date(base + 3_600_000).toISOString(),
        [{ price: 12.5, volume: 100 }],
        [{ price: 12.51, volume: 10 }],
      ),
      trade(new Date(base + 3_600_000 + 1_000).toISOString(), 50, 'sell', 12.5),
    ];
    const dens = detectReplayDensities(events, 1_000);
    const hit = dens.find((d) => d.price === 12.61 && d.side === 'bid');
    expect(hit).toBeTruthy();
    expect(hit!.changeKind).toBe('eaten');
    expect(hit!.lastTime - hit!.startTime).toBeLessThan(60_000);
  });

  it('buildReplayDensityChartSegments ставит отрезок на цену bid/ask', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const startSec = Math.floor(start / 1000);
    const candles = [
      { time: startSec },
      { time: startSec + 1 },
      { time: startSec + 2 },
    ];
    const segments = buildReplayDensityChartSegments(
      [
        {
          kind: 'density',
          price: 86_050,
          side: 'bid',
          startTime: start,
          lastTime: start + 2_000,
          initialVolume: 5000,
          volume: 4200,
          eatenPercent: 10,
          removedPercent: 0,
          changeKind: 'eating',
        },
        {
          kind: 'density',
          price: 86_100,
          side: 'ask',
          startTime: start + 500,
          lastTime: start + 500,
          initialVolume: 3000,
          volume: 3000,
          eatenPercent: 0,
          removedPercent: 0,
          changeKind: 'active',
        },
      ],
      candles,
      { bid: 'violet', ask: 'lilac' },
    );
    expect(segments).toHaveLength(2);
    expect(segments[0]?.price).toBe(86_050);
    expect(segments[0]?.side).toBe('bid');
    expect(segments[0]?.color).toBe('violet');
    expect(segments[0]?.timeFrom).toBe(startSec);
    expect(segments[0]?.timeTo).toBe(startSec + 2);
    expect(segments[1]?.side).toBe('ask');
    expect(segments[1]?.timeFrom).toBe(segments[1]?.timeTo);
  });

  it('снятую плотность рисует только на свече появления', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const startSec = Math.floor(start / 1000);
    const candles = [
      { time: startSec },
      { time: startSec + 1 },
      { time: startSec + 5 },
    ];
    const segments = buildReplayDensityChartSegments(
      [
        {
          kind: 'density',
          price: 100,
          side: 'bid',
          startTime: start,
          lastTime: start + 5_000,
          initialVolume: 5000,
          volume: 0,
          eatenPercent: 0,
          removedPercent: 100,
          changeKind: 'removed',
        },
      ],
      candles,
      { bid: 'violet', ask: 'lilac' },
    );
    expect(segments).toHaveLength(1);
    expect(segments[0]?.timeFrom).toBe(startSec);
    expect(segments[0]?.timeTo).toBe(startSec);
    expect(segments[0]?.lastTimeMs).toBe(start);
  });

  it('detectReplayDetections отдаёт алгосы и крупные', () => {
    const base = Date.parse('2026-09-28T10:00:00.000Z');
    const events: ReplayTimelineEvent[] = [];
    for (let i = 0; i < 6; i++) {
      events.push(trade(new Date(base + i * 1000).toISOString(), 250, 'buy'));
    }
    events.push(trade(new Date(base + 10_000).toISOString(), 150, 'sell'));
    const settings = {
      ...defaultMoexDetectionTickerSettings(),
      algoMinVolume: 100,
      densityMinVolume: 0,
      largeTradeMinLots: 100,
    };
    const result = detectReplayDetections(events, settings);
    expect(result.algos.length).toBeGreaterThanOrEqual(1);
    expect(result.items.some((item) => item.kind === 'largeTrade')).toBe(true);
    expect(result.items.some((item) => item.kind === 'algo')).toBe(true);
  });

  it('detectReplayDetectionsProgressive отдаёт partial затем полный результат', async () => {
    const base = Date.parse('2026-09-28T10:00:00.000Z');
    const events: ReplayTimelineEvent[] = [];
    for (let i = 0; i < 6; i++) {
      events.push(trade(new Date(base + i * 1000).toISOString(), 250, 'buy'));
    }
    events.push(trade(new Date(base + 10_000).toISOString(), 150, 'sell'));
    const settings = {
      ...defaultMoexDetectionTickerSettings(),
      algoMinVolume: 100,
      densityMinVolume: 0,
      largeTradeMinLots: 100,
    };
    const partials: number[] = [];
    const result = await detectReplayDetectionsProgressive(events, settings, {
      onPartial: (partial) => {
        partials.push(partial.items.length);
      },
    });
    expect(partials.length).toBeGreaterThanOrEqual(1);
    expect(result.items.some((item) => item.kind === 'largeTrade')).toBe(true);
    expect(result.algos.length).toBeGreaterThanOrEqual(1);
  });

  it('Список TWAP сортирует по startTime, seek остаётся по lastTime', () => {
    const makeAlgo = (startTime: number, lastTime: number, count: number): ReplayDetectionHit => {
      const pattern: MoexAlgoPattern = {
        side: 'buy',
        volume: 1_200,
        intervalMs: 26_300,
        count,
        startTime,
        lastTime,
        active: false,
      };
      return { kind: 'algo', pattern };
    };
    const early = makeAlgo(1_000, 50_000, 109);
    const late = makeAlgo(40_000, 45_000, 5);
    expect(replayDetectionListSortMs(early)).toBe(1_000);
    expect(replayDetectionListSortMs(late)).toBe(40_000);
    expect(replayDetectionSeekMs(early)).toBe(50_000);
    expect(replayDetectionListSortMs(early) < replayDetectionListSortMs(late)).toBe(true);
  });

  it('не падает на пустом timeline для айсбергов', () => {
    expect(detectReplayIcebergs([], 0)).toEqual([]);
  });
});
