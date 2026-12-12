import { describe, expect, it } from 'vitest';
import {
  buildReplayAlgoChartMarkers,
  buildReplayAlgoSelectionKey,
  buildReplayLargeTradeChartMarkers,
  collectReplayAlgoTrades,
  detectReplayAlgos,
  inferCandleStepSec,
  snapMsToCandleTimeSec,
} from './replay-algos';
import type { ReplayTimelineEvent } from './replay-api';

function tradeEvent(iso: string, qty: number, side: string): ReplayTimelineEvent {
  return {
    t: iso,
    kind: 'trade',
    symbol: 'SI-12.26',
    trade: { tradeId: 1, price: 100, qty, side, board: 'RFUD' },
  };
}

describe('replay-algos', () => {
  it('snapMsToCandleTimeSec на 5с сетке не округляет к минуте', () => {
    const minute = Date.parse('2026-09-28T12:10:00.000Z') / 1000;
    const candles = Array.from({ length: 12 }, (_, i) => minute + i * 5);
    expect(inferCandleStepSec(candles)).toBe(5);
    // 15:10:48 MSK ≈ 12:10:48 UTC → бар 12:10:45
    const hitMs = Date.parse('2026-09-28T12:10:48.000Z');
    expect(snapMsToCandleTimeSec(hitMs, candles)).toBe(minute + 45);
  });

  it('snapMsToCandleTimeSec на 1м сетке берёт open минуты', () => {
    const minute = Date.parse('2026-09-28T12:10:00.000Z') / 1000;
    const candles = [minute, minute + 60, minute + 120];
    const hitMs = Date.parse('2026-09-28T12:10:48.000Z');
    expect(snapMsToCandleTimeSec(hitMs, candles)).toBe(minute);
  });

  it('строит стабильный ключ выбора алгоса', () => {
    const key = buildReplayAlgoSelectionKey({
      volume: 250,
      side: 'buy',
      intervalMs: 1000,
      count: 6,
      startTime: 1_000,
      lastTime: 6_000,
      active: false,
    });
    expect(key).toBe('buy:250:1000:1000:6');
  });

  it('собирает сделки из timeline', () => {
    const events: ReplayTimelineEvent[] = [
      tradeEvent('2026-09-28T10:00:00.000Z', 100, 'buy'),
      {
        t: '2026-09-28T10:00:01.000Z',
        kind: 'orderbook',
        symbol: 'SI-12.26',
        orderbook: { depth: 1, bids: [], asks: [] },
      },
      tradeEvent('2026-09-28T10:00:02.000Z', 50, 'sell'),
    ];
    const trades = collectReplayAlgoTrades(events);
    expect(trades).toHaveLength(2);
    expect(trades[0]?.side).toBe('buy');
    expect(trades[1]?.side).toBe('sell');
  });

  it('детектит регулярную серию одинакового объёма', () => {
    const base = Date.parse('2026-09-28T10:00:00.000Z');
    const events: ReplayTimelineEvent[] = [];
    for (let i = 0; i < 6; i++) {
      events.push(
        tradeEvent(new Date(base + i * 1000).toISOString(), 250, 'buy'),
      );
    }
    const algos = detectReplayAlgos(events);
    const hit = algos.find((a) => a.volume === 250 && a.side === 'buy');
    expect(hit).toBeTruthy();
    expect(hit!.count).toBeGreaterThanOrEqual(4);
    expect(hit!.intervalMs).toBe(1000);
    expect(hit!.startTime).toBe(base);
    expect(hit!.lastTime).toBe(base + 5 * 1000);
  });

  it('buildReplayAlgoChartMarkers ставит L/S с ценой бара', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const startSec = Math.floor(start / 1000);
    const candles = [0, 1, 2, 3, 4].map((i) => ({
      time: startSec + i,
      high: 110,
      low: 90,
    }));
    const markers = buildReplayAlgoChartMarkers(
      [
        {
          volume: 100,
          side: 'buy',
          intervalMs: 1000,
          count: 5,
          startTime: start,
          lastTime: start + 4000,
          active: false,
        },
      ],
      candles,
      {
        buy: 'green',
        sell: 'red',
        fill: 'rgba(255,177,26,0.45)',
      },
    );
    expect(markers.length).toBeGreaterThanOrEqual(4);
    expect(markers.every((m) => m.letter === 'L')).toBe(true);
    expect(markers.every((m) => m.shape === 'dot')).toBe(true);
    expect(markers.every((m) => m.fillColor === 'green')).toBe(true);
    expect(markers.every((m) => m.textColor === 'green')).toBe(true);
    expect(markers.every((m) => m.source === 'algo')).toBe(true);
    expect(markers.every((m) => m.active === false)).toBe(true);
    expect(markers[0]?.price).toBe(90);
    expect(markers[0]?.hits.length).toBeGreaterThanOrEqual(1);
  });

  it('склеивает несколько ударов одного бара в hits', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const startSec = Math.floor(start / 1000);
    // одна свеча на всё окно (как грубый TF)
    const candles = [{ time: startSec, high: 110, low: 90 }];
    const markers = buildReplayAlgoChartMarkers(
      [
        {
          volume: 250,
          side: 'sell',
          intervalMs: 20_000,
          count: 15,
          startTime: start,
          lastTime: start + 14 * 20_000,
          active: false,
        },
      ],
      candles,
      {
        buy: 'green',
        sell: 'red',
        fill: 'rgba(255,177,26,0.45)',
      },
    );
    expect(markers).toHaveLength(1);
    expect(markers[0]?.letter).toBe('S');
    expect(markers[0]?.textColor).toBe('red');
    expect(markers[0]?.hits).toHaveLength(15);
    expect(markers[0]?.hits[0]?.volume).toBe(250);
  });

  it('не вставляет чужую сторону внутрь более длинной серии', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const startSec = Math.floor(start / 1000);
    const candles = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
      time: startSec + i,
      high: 110,
      low: 90,
    }));
    const markers = buildReplayAlgoChartMarkers(
      [
        {
          volume: 500,
          side: 'sell',
          intervalMs: 1000,
          count: 6,
          startTime: start,
          lastTime: start + 5000,
          active: false,
        },
        {
          volume: 100,
          side: 'buy',
          intervalMs: 1000,
          count: 2,
          // короткий лонг у старта шортовой серии
          startTime: start - 500,
          lastTime: start + 500,
          active: false,
        },
      ],
      candles,
      {
        buy: 'green',
        sell: 'red',
        fill: 'rgba(255,177,26,0.45)',
      },
    );
    expect(markers.some((m) => m.letter === 'L')).toBe(false);
    expect(markers.every((m) => m.letter === 'S')).toBe(true);
  });

  it('buildReplayLargeTradeChartMarkers ставит L/S с заливкой по стороне', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const startSec = Math.floor(start / 1000);
    const candles = [
      { time: startSec, high: 110, low: 90 },
      { time: startSec + 1, high: 112, low: 91 },
    ];
    const markers = buildReplayLargeTradeChartMarkers(
      [
        { timeMs: start + 100, side: 'buy', qty: 1000, minPrice: 90, maxPrice: 91 },
        { timeMs: start + 1100, side: 'sell', qty: 400, minPrice: 110, maxPrice: 110 },
      ],
      candles,
      {
        buy: 'green',
        sell: 'red',
        buyFill: 'rgba(0,128,0,0.35)',
        sellFill: 'rgba(255,0,0,0.35)',
      },
    );
    expect(markers).toHaveLength(2);
    const buy = markers.find((m) => m.letter === 'L');
    const sell = markers.find((m) => m.letter === 'S');
    expect(buy?.fillColor).toBe('rgba(0,128,0,0.35)');
    expect(buy?.textColor).toBe('green');
    expect(buy?.source).toBe('largeTrade');
    expect(buy?.hits[0]?.volume).toBe(1000);
    expect(buy?.hits[0]?.minPrice).toBe(90);
    expect(buy?.hits[0]?.maxPrice).toBe(91);
    expect(sell?.fillColor).toBe('rgba(255,0,0,0.35)');
    expect(sell?.source).toBe('largeTrade');
    expect(sell?.hits[0]?.minPrice).toBe(110);
  });

  it('объём ≥ 2× порога крупной красит фон в фиолетовый', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const startSec = Math.floor(start / 1000);
    const markers = buildReplayLargeTradeChartMarkers(
      [
        { timeMs: start + 100, side: 'buy', qty: 199, minPrice: 90, maxPrice: 91 },
        { timeMs: start + 200, side: 'sell', qty: 200, minPrice: 110, maxPrice: 110 },
      ],
      [{ time: startSec, high: 110, low: 90 }],
      {
        buy: 'green',
        sell: 'red',
        buyFill: 'rgba(0,128,0,0.35)',
        sellFill: 'rgba(255,0,0,0.35)',
      },
      { baselineVolume: 100 },
    );
    expect(markers.find((m) => m.letter === 'L')?.fillColor).toBe('rgba(0,128,0,0.35)');
    expect(markers.find((m) => m.letter === 'S')?.fillColor).toBe('#7c3aed');
  });

  it('для акций сравнивает с порогом номинал qty×price, не лоты', () => {
    const start = Date.parse('2026-09-28T10:00:00.000Z');
    const startSec = Math.floor(start / 1000);
    // 3000×300=900к < 2×500к; 4000×250=1млн = 2×500к (по лотам оба ≫ порога)
    const markers = buildReplayLargeTradeChartMarkers(
      [
        { timeMs: start + 100, side: 'buy', qty: 3000, minPrice: 300, maxPrice: 300 },
        { timeMs: start + 200, side: 'sell', qty: 4000, minPrice: 250, maxPrice: 250 },
      ],
      [{ time: startSec, high: 310, low: 240 }],
      {
        buy: 'green',
        sell: 'red',
        buyFill: 'rgba(0,128,0,0.35)',
        sellFill: 'rgba(255,0,0,0.35)',
      },
      { baselineVolume: 500_000, colorByNotional: true },
    );
    expect(markers.find((m) => m.letter === 'L')?.fillColor).toBe('rgba(0,128,0,0.35)');
    expect(markers.find((m) => m.letter === 'S')?.fillColor).toBe('#7c3aed');
  });
});
