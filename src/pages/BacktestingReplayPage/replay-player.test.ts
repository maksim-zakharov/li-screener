import { describe, expect, it } from 'vitest';
import { ReplayPlayer } from './replay-player';
import type { ReplayTimelineEvent } from './replay-api';
import { mapReplayOrderbookToScalping, mapReplayTradeToScalping } from './replay-map';

describe('replay-map', () => {
  it('маппит стакан с volume', () => {
    const book = mapReplayOrderbookToScalping({
      depth: 20,
      bids: [{ price: 11.2, volume: 5 }],
      asks: [{ price: 11.3, volume: 3 }],
    });
    expect(book?.bids[0]).toEqual({ price: 11.2, qty: 5 });
    expect(book?.asks[0]).toEqual({ price: 11.3, qty: 3 });
  });

  it('маппит сделку', () => {
    const trade = mapReplayTradeToScalping({ tradeId: 1, price: 10, qty: 2, side: 'sell', board: 'CETS' }, 1000);
    expect(trade.side).toBe('sell');
    expect(trade.quoteQty).toBe(20);
  });
});

describe('ReplayPlayer', () => {
  it('применяет стакан и сделки до playhead', () => {
    const events: ReplayTimelineEvent[] = [
      {
        t: '2026-01-01T10:00:00.000Z',
        kind: 'orderbook',
        symbol: 'CNYRUB_TOM',
        orderbook: { depth: 20, bids: [{ price: 10, volume: 1 }], asks: [{ price: 11, volume: 1 }] },
      },
      {
        t: '2026-01-01T10:00:01.000Z',
        kind: 'trade',
        symbol: 'CNYRUB_TOM',
        trade: { tradeId: 1, price: 10, qty: 2, side: 'buy', board: 'CETS' },
      },
      {
        t: '2026-01-01T10:00:02.000Z',
        kind: 'orderbook',
        symbol: 'CNYRUB_TOM',
        orderbook: { depth: 20, bids: [{ price: 10.1, volume: 4 }], asks: [{ price: 11.1, volume: 2 }] },
      },
    ];
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-01-01T10:00:00.000Z');
    const toMs = Date.parse('2026-01-01T10:00:05.000Z');
    player.load({ events, fromMs, toMs, playheadMs: fromMs });
    expect(player.getState().book?.bids[0]?.price).toBe(10);

    player.seek(Date.parse('2026-01-01T10:00:01.500Z'));
    expect(player.getState().clusters.length).toBeGreaterThan(0);
    expect(player.getState().book?.bids[0]?.price).toBe(10);
    const tradesAfterFirst = player.getState().tradeEventCount;

    player.seek(Date.parse('2026-01-01T10:00:02.000Z'));
    expect(player.getState().book?.bids[0]?.price).toBe(10.1);
    // Seek вперёд не сбрасывает уже применённые сделки.
    expect(player.getState().tradeEventCount).toBeGreaterThanOrEqual(tradesAfterFirst);
  });

  it('seek вперёд не делает полный rebuild с начала дня', () => {
    const events: ReplayTimelineEvent[] = [];
    for (let i = 0; i < 120; i += 1) {
      const ms = Date.parse('2026-01-01T10:00:00.000Z') + i * 1000;
      events.push({
        t: new Date(ms).toISOString(),
        kind: 'trade',
        symbol: 'CNYRUB_TOM',
        trade: { tradeId: i + 1, price: 10 + i * 0.001, qty: 1, side: 'buy', board: 'CETS' },
      });
    }
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-01-01T10:00:00.000Z');
    const toMs = Date.parse('2026-01-01T10:03:00.000Z');
    player.load({ events, fromMs, toMs, playheadMs: fromMs });
    player.seek(fromMs + 30_000);
    const mid = player.getState().trades.length;
    expect(mid).toBe(31); // i=0..30
    player.seek(fromMs + 60_000);
    expect(player.getState().trades.length).toBe(61); // догон, не сброс
    // Назад — checkpoint + догон (или rebuild, если CP нет).
    player.seek(fromMs + 10_000);
    expect(player.getState().trades.length).toBe(11);
  });

  it('seek назад по checkpoint восстанавливает стакан и сделки', () => {
    const events: ReplayTimelineEvent[] = [];
    const fromMs = Date.parse('2026-01-01T10:00:00.000Z');
    const toMs = Date.parse('2026-01-01T10:20:00.000Z');
    for (let i = 0; i <= 15 * 60; i += 1) {
      const ms = fromMs + i * 1000;
      if (i % 60 === 0) {
        events.push({
          t: new Date(ms).toISOString(),
          kind: 'orderbook',
          symbol: 'CNYRUB_TOM',
          orderbook: {
            depth: 20,
            bids: [{ price: 10 + i * 0.001, volume: 1 }],
            asks: [{ price: 11 + i * 0.001, volume: 1 }],
          },
        });
      }
      events.push({
        t: new Date(ms).toISOString(),
        kind: 'trade',
        symbol: 'CNYRUB_TOM',
        trade: { tradeId: i + 1, price: 10 + i * 0.001, qty: 1, side: 'buy', board: 'CETS' },
      });
    }
    const player = new ReplayPlayer();
    player.load({ events, fromMs, toMs, playheadMs: fromMs });
    player.seek(fromMs + 12 * 60_000); // 12 мин — несколько checkpoint
    expect(player.getState().trades.length).toBe(12 * 60 + 1);
    const bookAt12 = player.getState().book?.bids[0]?.price;

    player.seek(fromMs + 11 * 60_000); // −1 мин через checkpoint
    expect(player.getState().trades.length).toBe(11 * 60 + 1);
    expect(player.getState().book?.bids[0]?.price).not.toBe(bookAt12);

    player.seek(fromMs + 12 * 60_000);
    expect(player.getState().trades.length).toBe(12 * 60 + 1);
  });

  it('appendEvents дописывает буфер и возобновляет play после конца', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-01-01T10:00:00.000Z');
    const toMs = Date.parse('2026-01-01T10:00:10.000Z');
    player.load({
      events: [
        {
          t: '2026-01-01T10:00:00.000Z',
          kind: 'trade',
          symbol: 'SI-12.26',
          trade: { tradeId: 1, price: 1, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs: fromMs,
    });
    player.play();
    player.tick(performance.now() + 60_000);
    expect(player.getState().playing).toBe(false);
    expect(player.getState().eventCount).toBe(1);

    const added = player.appendEvents([
      {
        t: '2026-01-01T10:00:05.000Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 2, price: 2, qty: 1, side: 'sell', board: 'RFUD' },
      },
    ]);
    expect(added).toBe(1);
    expect(player.getState().eventCount).toBe(2);
    expect(player.getState().playing).toBe(true);
  });

  it('appendEvents догоняет стакан после seek вперёд буфера', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-09-29T06:00:00.000Z');
    const toMs = Date.parse('2026-09-29T07:00:00.000Z');
    player.load({
      events: [
        {
          t: '2026-09-29T06:02:11.000Z',
          kind: 'orderbook',
          symbol: 'SI-12.26',
          orderbook: { depth: 20, bids: [{ price: 85851, volume: 1 }], asks: [{ price: 85852, volume: 1 }] },
        },
        {
          t: '2026-09-29T06:02:12.000Z',
          kind: 'trade',
          symbol: 'SI-12.26',
          trade: { tradeId: 1, price: 85852, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs: Date.parse('2026-09-29T06:54:19.000Z'),
    });
    /** OB утром + seek вечером при сделках → не показываем устаревший BBO. */
    expect(player.getState().book).toBeNull();

    player.appendEvents([
      {
        t: '2026-09-29T06:54:10.000Z',
        kind: 'orderbook',
        symbol: 'SI-12.26',
        orderbook: { depth: 20, bids: [{ price: 85950, volume: 2 }], asks: [{ price: 85951, volume: 1 }] },
      },
      {
        t: '2026-09-29T06:54:19.000Z',
        kind: 'trade',
        symbol: 'SI-12.26',
        trade: { tradeId: 2, price: 85950, qty: 1, side: 'buy', board: 'RFUD' },
      },
    ]);

    const state = player.getState();
    expect(state.book?.bids[0]?.price).toBe(85950);
    expect(state.book?.asks[0]?.price).toBe(85951);
    expect(state.trades.some((trade) => trade.price === 85950)).toBe(true);
  });

  it('seek не тащит устаревший seed-стакан на playhead со сделками', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-01-01T10:00:00.000Z');
    const toMs = Date.parse('2026-01-01T11:00:00.000Z');
    player.load({
      events: [
        {
          t: '2026-01-01T10:30:00.000Z',
          kind: 'trade',
          symbol: 'SI-12.26',
          trade: { tradeId: 1, price: 85000, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      initialOrderbook: {
        t: '2026-01-01T09:00:00.000Z',
        kind: 'orderbook',
        symbol: 'SI-12.26',
        orderbook: { depth: 20, bids: [{ price: 80000, volume: 2 }], asks: [{ price: 80010, volume: 3 }] },
      },
      playheadMs: Date.parse('2026-01-01T10:30:00.000Z'),
    });
    // Seed с утра (1.5ч назад) не показываем — иначе стакан «сильно ниже» ленты.
    expect(player.getState().book).toBeNull();
    expect(player.getState().clusters.length).toBeGreaterThan(0);
  });

  it('seek подставляет свежий seed-стакан если он рядом с playhead', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-01-01T10:00:00.000Z');
    const toMs = Date.parse('2026-01-01T11:00:00.000Z');
    player.load({
      events: [
        {
          t: '2026-01-01T10:30:00.000Z',
          kind: 'trade',
          symbol: 'SI-12.26',
          trade: { tradeId: 1, price: 85000, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      initialOrderbook: {
        t: '2026-01-01T10:29:30.000Z',
        kind: 'orderbook',
        symbol: 'SI-12.26',
        orderbook: { depth: 20, bids: [{ price: 85000, volume: 2 }], asks: [{ price: 85010, volume: 3 }] },
      },
      playheadMs: Date.parse('2026-01-01T10:30:00.000Z'),
    });
    expect(player.getState().book?.bids[0]?.price).toBe(85000);
  });

  it('tick пропускает длинную дыру до следующего события', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-01-01T10:00:00.000Z');
    const toMs = Date.parse('2026-01-01T12:00:00.000Z');
    player.load({
      events: [
        {
          t: '2026-01-01T10:00:00.000Z',
          kind: 'orderbook',
          symbol: 'SI-12.26',
          orderbook: { depth: 20, bids: [{ price: 1, volume: 1 }], asks: [{ price: 2, volume: 1 }] },
        },
        {
          t: '2026-01-01T11:00:00.000Z',
          kind: 'trade',
          symbol: 'SI-12.26',
          trade: { tradeId: 1, price: 1.5, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs: fromMs,
    });
    player.setSpeed(1);
    player.play();
    // Один тик: дыра 1ч > 10с → прыжок к сделке
    player.tick(performance.now() + 16);
    expect(player.getState().playheadMs).toBeGreaterThanOrEqual(Date.parse('2026-01-01T11:00:00.000Z'));
    expect(player.getState().clusters.length).toBeGreaterThan(0);
  });

  it('после load у первой сделки лента сразу не пустая', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-09-27T11:00:00.000Z');
    const toMs = Date.parse('2026-09-27T15:00:00.000Z');
    const tradeMs = Date.parse('2026-09-27T14:17:53.510Z');
    player.load({
      events: [
        {
          t: '2026-09-27T11:17:55.000Z',
          kind: 'orderbook',
          symbol: 'SI-12.26',
          orderbook: {
            depth: 20,
            bids: [{ price: 85450, volume: 2 }],
            asks: [{ price: 85460, volume: 3 }],
          },
        },
        {
          t: '2026-09-27T14:17:53.510Z',
          kind: 'trade',
          symbol: 'SI-12.26',
          trade: { tradeId: 1, price: 85455, qty: 2, side: 'sell', board: 'RFUD' },
        },
        {
          t: '2026-09-27T14:17:54.000Z',
          kind: 'trade',
          symbol: 'SI-12.26',
          trade: { tradeId: 2, price: 85454, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs: tradeMs,
    });
    const state = player.getState();
    expect(state.tradeEventCount).toBe(2);
    expect(state.clusters.length).toBeGreaterThan(0);
    /** Стакан 3ч назад при сделках у playhead — не показываем (ждём догрузку OB). */
    expect(state.book).toBeNull();
  });

  it('prependEvents вставляет более ранние события и сдвигает nextIndex', () => {
    const player = new ReplayPlayer();
    player.load({
      events: [
        {
          t: '2026-03-20T12:00:00.000Z',
          kind: 'trade',
          symbol: 'SI',
          trade: { tradeId: 2, price: 100, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs: Date.parse('2026-03-20T10:00:00.000Z'),
      toMs: Date.parse('2026-03-20T18:00:00.000Z'),
      playheadMs: Date.parse('2026-03-20T12:00:00.000Z'),
    });
    const before = player.getState().nextIndex;
    const bookBefore = player.getState().book;
    const added = player.prependEvents([
      {
        t: '2026-03-20T11:00:00.000Z',
        kind: 'trade',
        symbol: 'SI',
        trade: { tradeId: 1, price: 99, qty: 2, side: 'sell', board: 'RFUD' },
      },
    ]);
    expect(added).toBe(1);
    expect(player.getState().eventCount).toBe(2);
    expect(player.getState().nextIndex).toBe(before + 1);
    expect(player.getState().book).toBe(bookBefore);
  });

  it('integrateEvents middle insert orderbook пересобирает book у playhead', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-03-20T10:00:00.000Z');
    const toMs = Date.parse('2026-03-20T18:00:00.000Z');
    const playheadMs = Date.parse('2026-03-20T14:00:00.000Z');
    player.load({
      events: [
        {
          t: '2026-03-20T12:00:00.000Z',
          kind: 'orderbook',
          symbol: 'SI',
          orderbook: { depth: 1, bids: [{ price: 100, volume: 1 }], asks: [{ price: 101, volume: 1 }] },
        },
        {
          t: '2026-03-20T14:00:00.000Z',
          kind: 'trade',
          symbol: 'SI',
          trade: { tradeId: 2, price: 100, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs,
    });
    expect(player.getState().book).toBeNull();

    const added = player.integrateEvents({
      events: [
        {
          t: '2026-03-20T13:59:30.000Z',
          kind: 'orderbook',
          symbol: 'SI',
          orderbook: { depth: 1, bids: [{ price: 99, volume: 5 }], asks: [{ price: 101, volume: 1 }] },
        },
      ],
    });
    expect(added).toBe(1);
    expect(player.getState().eventCount).toBe(3);
    expect(player.getState().book?.bids[0]?.price).toBe(99);
  });

  it('устаревший OB в буфере + свежий seed → показываем seed', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-10-09T06:00:00.000Z');
    const toMs = Date.parse('2026-10-09T16:00:00.000Z');
    const playheadMs = Date.parse('2026-10-09T11:30:00.000Z');
    player.load({
      events: [
        {
          t: '2026-10-09T06:04:14.000Z',
          kind: 'orderbook',
          symbol: 'SI-12.26',
          orderbook: {
            depth: 20,
            bids: [{ price: 85988, volume: 2 }],
            asks: [{ price: 85989, volume: 1 }],
          },
        },
        {
          t: '2026-10-09T11:30:00.000Z',
          kind: 'trade',
          symbol: 'SI-12.26',
          trade: { tradeId: 1, price: 86080, qty: 1, side: 'sell', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs,
      initialOrderbook: {
        t: '2026-10-09T11:29:50.000Z',
        kind: 'orderbook',
        symbol: 'SI-12.26',
        orderbook: {
          depth: 20,
          bids: [{ price: 86079, volume: 3 }],
          asks: [{ price: 86080, volume: 2 }],
        },
      },
    });
    expect(player.getState().book?.bids[0]?.price).toBe(86079);
    expect(player.getState().book?.asks[0]?.price).toBe(86080);
  });

  it('не показывает утренний orderbook-event при playhead вечером (OB ещё не догрузились)', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-10-09 06:00:00.000Z');
    const toMs = Date.parse('2026-10-09 16:00:00.000Z');
    const playheadMs = Date.parse('2026-10-09 15:30:00.000Z');
    player.load({
      events: [
        {
          t: '2026-10-09 06:04:14.000Z',
          kind: 'orderbook',
          symbol: 'SI-12.26',
          orderbook: {
            depth: 20,
            bids: [{ price: 85988, volume: 2 }],
            asks: [{ price: 85989, volume: 1 }],
          },
        },
        {
          t: '2026-10-09 15:30:00.000Z',
          kind: 'trade',
          symbol: 'SI-12.26',
          trade: { tradeId: 1, price: 86128, qty: 1, side: 'sell', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs,
    });
    expect(player.getState().book).toBeNull();
    expect(player.getState().clusters.length).toBeGreaterThan(0);

    player.integrateEvents({
      events: [
        {
          t: '2026-10-09 15:29:59.000Z',
          kind: 'orderbook',
          symbol: 'SI-12.26',
          orderbook: {
            depth: 20,
            bids: [{ price: 86127, volume: 3 }],
            asks: [{ price: 86128, volume: 2 }],
          },
        },
      ],
    });
    expect(player.getState().book?.bids[0]?.price).toBe(86127);
    expect(player.getState().book?.asks[0]?.price).toBe(86128);
  });

  it('integrateEvents: OB чуть после первой сделки — book на старте (без Play/Seek)', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-03-20T10:00:00.000Z');
    const toMs = Date.parse('2026-03-20T18:00:00.000Z');
    const playheadMs = Date.parse('2026-03-20T10:00:00.000Z');
    player.load({
      events: [
        {
          t: '2026-03-20T10:00:00.000Z',
          kind: 'trade',
          symbol: 'SI',
          trade: { tradeId: 1, price: 86000, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs,
    });
    expect(player.getState().book).toBeNull();

    player.integrateEvents({
      events: [
        {
          t: '2026-03-20T10:00:00.200Z',
          kind: 'orderbook',
          symbol: 'SI',
          orderbook: { depth: 1, bids: [{ price: 85990, volume: 2 }], asks: [{ price: 85991, volume: 1 }] },
        },
      ],
    });

    expect(player.getState().book?.bids[0]?.price).toBe(85990);
  });

  it('integrateEvents: сделки первыми, затем стаканы — book не остаётся на seed', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-03-20T09:00:00.000Z');
    const toMs = Date.parse('2026-03-20T18:00:00.000Z');
    const playheadMs = Date.parse('2026-03-20T16:00:00.000Z');
    player.load({
      events: [
        {
          t: '2026-03-20T16:00:00.000Z',
          kind: 'trade',
          symbol: 'SI',
          trade: { tradeId: 1, price: 86000, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs,
    });
    expect(player.getState().book).toBeNull();
    expect(player.getState().clusters.length).toBeGreaterThan(0);

    player.integrateEvents({
      initialOrderbook: {
        t: '2026-03-20T09:00:00.000Z',
        kind: 'orderbook',
        symbol: 'SI',
        orderbook: { depth: 1, bids: [{ price: 85000, volume: 1 }], asks: [{ price: 85001, volume: 1 }] },
      },
      events: [
        {
          t: '2026-03-20T15:59:00.000Z',
          kind: 'orderbook',
          symbol: 'SI',
          orderbook: { depth: 1, bids: [{ price: 85990, volume: 2 }], asks: [{ price: 85991, volume: 1 }] },
        },
      ],
    });

    const state = player.getState();
    expect(state.book?.bids[0]?.price).toBe(85990);
    expect(state.clusters.some((c) => c.minPrice <= 86000 && c.maxPrice >= 86000)).toBe(true);
  });

  it('integrateEvents pure prepend не трогает book у playhead', () => {
    const player = new ReplayPlayer();
    const fromMs = Date.parse('2026-03-20T10:00:00.000Z');
    const toMs = Date.parse('2026-03-20T18:00:00.000Z');
    const playheadMs = Date.parse('2026-03-20T14:00:00.000Z');
    player.load({
      events: [
        {
          t: '2026-03-20T13:59:30.000Z',
          kind: 'orderbook',
          symbol: 'SI',
          orderbook: { depth: 1, bids: [{ price: 100, volume: 1 }], asks: [{ price: 101, volume: 1 }] },
        },
        {
          t: '2026-03-20T14:00:00.000Z',
          kind: 'trade',
          symbol: 'SI',
          trade: { tradeId: 2, price: 100, qty: 1, side: 'buy', board: 'RFUD' },
        },
      ],
      fromMs,
      toMs,
      playheadMs,
    });
    expect(player.getState().book?.bids[0]?.price).toBe(100);

    const added = player.integrateEvents({
      events: [
        {
          t: '2026-03-20T11:00:00.000Z',
          kind: 'orderbook',
          symbol: 'SI',
          orderbook: { depth: 1, bids: [{ price: 90, volume: 5 }], asks: [{ price: 91, volume: 1 }] },
        },
      ],
    });
    expect(added).toBe(1);
    expect(player.getState().book?.bids[0]?.price).toBe(100);
  });
});
