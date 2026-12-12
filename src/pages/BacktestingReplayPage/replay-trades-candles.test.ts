import { describe, expect, it } from 'vitest';
import type { ReplayTimelineEvent } from './replay-api';
import {
  buildReplayTradeCandles,
  createReplayCandleCursor,
  resolveReplayCandleStepSec,
  syncReplayCandleCursor,
} from './replay-trades-candles';

describe('replay-trades-candles', () => {
  it('агрегирует сделки в свечи по шагу', () => {
    const events: ReplayTimelineEvent[] = [
      {
        t: '2026-09-27T14:17:53.510Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 1, price: 100, qty: 2, side: 'sell', board: 'RFUD' },
      },
      {
        t: '2026-09-27T14:17:53.800Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 2, price: 102, qty: 1, side: 'buy', board: 'RFUD' },
      },
      {
        t: '2026-09-27T14:17:54.100Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 3, price: 101, qty: 3, side: 'sell', board: 'RFUD' },
      },
      {
        t: '2026-09-27T14:17:54.100Z',
        kind: 'orderbook',
        symbol: 'SI-12.26',
        orderbook: { depth: 20, bids: [], asks: [] },
      },
    ];
    const candles = buildReplayTradeCandles(events, 1);
    expect(candles).toHaveLength(2);
    expect(candles[0].open).toBe(100);
    expect(candles[0].high).toBe(102);
    expect(candles[0].low).toBe(100);
    expect(candles[0].close).toBe(102);
    expect(candles[0].volume).toBe(3);
    expect(candles[1].open).toBe(101);
    expect(candles[1].volume).toBe(3);
  });

  it('агрегирует сделки в 0.5-секундные свечи', () => {
    const events: ReplayTimelineEvent[] = [
      {
        t: '2026-09-27T14:17:53.100Z',
        kind: 'trade',
        symbol: 'CNY000000TOD',
        trade: { tradeId: 1, price: 12.33, qty: 10, side: 'buy', board: 'CETS' },
      },
      {
        t: '2026-09-27T14:17:53.400Z',
        kind: 'trade',
        symbol: 'CNY000000TOD',
        trade: { tradeId: 2, price: 12.331, qty: 5, side: 'sell', board: 'CETS' },
      },
      {
        t: '2026-09-27T14:17:53.600Z',
        kind: 'trade',
        symbol: 'CNY000000TOD',
        trade: { tradeId: 3, price: 12.332, qty: 7, side: 'buy', board: 'CETS' },
      },
    ];
    const candles = buildReplayTradeCandles(events, 0.5);
    expect(candles).toHaveLength(2);
    expect(candles[0].time).toBe(Date.parse('2026-09-27T14:17:53.000Z') / 1000);
    expect(candles[0].open).toBe(12.33);
    expect(candles[0].high).toBe(12.331);
    expect(candles[0].volume).toBe(15);
    expect(candles[1].time).toBe(Date.parse('2026-09-27T14:17:53.500Z') / 1000);
    expect(candles[1].open).toBe(12.332);
    expect(candles[1].volume).toBe(7);
  });

  it('агрегирует сделки в 5-секундные свечи', () => {
    const events: ReplayTimelineEvent[] = [
      {
        t: '2026-09-27T14:17:51.100Z',
        kind: 'trade',
        symbol: 'CNYRUB_TOM',
        trade: { tradeId: 1, price: 12.43, qty: 10, side: 'buy', board: 'CETS' },
      },
      {
        t: '2026-09-27T14:17:54.800Z',
        kind: 'trade',
        symbol: 'CNYRUB_TOM',
        trade: { tradeId: 2, price: 12.435, qty: 5, side: 'sell', board: 'CETS' },
      },
      {
        t: '2026-09-27T14:17:55.000Z',
        kind: 'trade',
        symbol: 'CNYRUB_TOM',
        trade: { tradeId: 3, price: 12.44, qty: 7, side: 'buy', board: 'CETS' },
      },
    ];
    const candles = buildReplayTradeCandles(events, 5);
    expect(candles).toHaveLength(2);
    expect(candles[0].time % 5).toBe(0);
    expect(candles[0].open).toBe(12.43);
    expect(candles[0].high).toBe(12.435);
    expect(candles[0].close).toBe(12.435);
    expect(candles[0].volume).toBe(15);
    expect(candles[1].open).toBe(12.44);
    expect(candles[1].volume).toBe(7);
  });

  it('подбирает шаг агрегации', () => {
    expect(resolveReplayCandleStepSec(10_000, 100)).toBe(1);
    expect(resolveReplayCandleStepSec(3_600_000, 50)).toBeGreaterThanOrEqual(5);
  });

  it('untilMs ограничивает сделки по playhead', () => {
    const events: ReplayTimelineEvent[] = [
      {
        t: '2026-09-27T14:17:53.510Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 1, price: 100, qty: 2, side: 'sell', board: 'RFUD' },
      },
      {
        t: '2026-09-27T14:17:54.100Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 2, price: 101, qty: 3, side: 'buy', board: 'RFUD' },
      },
    ];
    const untilFirst = Date.parse('2026-09-27T14:17:53.800Z');
    const candles = buildReplayTradeCandles(events, 1, untilFirst);
    expect(candles).toHaveLength(1);
    expect(candles[0].close).toBe(100);
    expect(candles[0].volume).toBe(2);
  });

  it('syncReplayCandleCursor дописывает свечи вперёд без потери OHLC', () => {
    const events: ReplayTimelineEvent[] = [
      {
        t: '2026-09-27T14:17:53.510Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 1, price: 100, qty: 2, side: 'sell', board: 'RFUD' },
      },
      {
        t: '2026-09-27T14:17:54.100Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 2, price: 101, qty: 3, side: 'buy', board: 'RFUD' },
      },
    ];
    const cursor = createReplayCandleCursor(1);
    const firstUntil = Date.parse('2026-09-27T14:17:53.800Z');
    const partial = syncReplayCandleCursor(cursor, events, 1, firstUntil);
    expect(partial).toHaveLength(1);
    expect(partial[0].volume).toBe(2);

    const full = syncReplayCandleCursor(cursor, events, 1, Date.parse('2026-09-27T14:17:54.100Z'));
    expect(full).toHaveLength(2);
    expect(full[1].close).toBe(101);
    expect(full[0].volume).toBe(2);
  });

  it('seek назад пересобирает только хвост свечей', () => {
    const base = Date.parse('2026-01-01T10:00:00.000Z');
    const events: ReplayTimelineEvent[] = [];
    for (let i = 0; i < 30; i += 1) {
      events.push({
        t: new Date(base + i * 1000).toISOString(),
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: i + 1, price: 100 + i, qty: 1, side: 'buy', board: 'RFUD' },
      });
    }
    const cursor = createReplayCandleCursor(1);
    const forward = syncReplayCandleCursor(cursor, events, 1, base + 29_000);
    expect(forward).toHaveLength(30);
    const earlyVolume = forward[0].volume;
    const earlyClose = forward[0].close;

    const rewound = syncReplayCandleCursor(cursor, events, 1, base + 20_000);
    expect(rewound).toHaveLength(21);
    expect(rewound[0].volume).toBe(earlyVolume);
    expect(rewound[0].close).toBe(earlyClose);
    expect(rewound[rewound.length - 1].close).toBe(120);
  });
});

describe('resolveReplayChartPriceFormat', () => {
  it('для целых цен SI даёт 0 знаков', async () => {
    const { resolveReplayChartPriceFormat } = await import('./replay-chart-price-format');
    const fmt = resolveReplayChartPriceFormat([
      { time: 1, open: 85470, high: 85472, low: 85469, close: 85471, volume: 2 },
    ]);
    expect(fmt.precision).toBe(0);
    expect(fmt.minMove).toBe(1);
  });

  it('для цен с копейками даёт 2 знака', async () => {
    const { resolveReplayChartPriceFormat } = await import('./replay-chart-price-format');
    const fmt = resolveReplayChartPriceFormat([
      { time: 1, open: 12.82, high: 12.83, low: 12.81, close: 12.825, volume: 1 },
    ]);
    expect(fmt.precision).toBeGreaterThanOrEqual(2);
    expect(fmt.minMove).toBeLessThanOrEqual(0.01);
  });

  it('явный minstep с API важнее инференса по OHLC', async () => {
    const { resolveReplayChartPriceFormat } = await import('./replay-chart-price-format');
    const fmt = resolveReplayChartPriceFormat(
      [{ time: 1, open: 12.9695, high: 12.97, low: 12.969, close: 12.9695, volume: 1 }],
      0.0005,
    );
    expect(fmt.minMove).toBe(0.0005);
    expect(fmt.precision).toBe(4);
  });
});
