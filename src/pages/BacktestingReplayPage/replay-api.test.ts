import { describe, expect, it } from 'vitest';
import {
  mergeReplayTimelineAsc,
  pickRandomReplayDayWithTradesAndOrderbook,
  resolveReplayApiOrigin,
  resolveReplayEventsPageLimit,
  REPLAY_EVENTS_FIRST_PAGE_LIMIT,
  REPLAY_EVENTS_PAGE_LIMIT,
  REPLAY_ORDERBOOK_FIRST_PAGE_LIMIT,
  REPLAY_ORDERBOOK_PAGE_LIMIT,
  type ReplayDayAvailability,
  type ReplayTimelineEvent,
} from './replay-api';

function event(
  t: string,
  kind: 'trade' | 'orderbook',
): ReplayTimelineEvent {
  return {
    t,
    kind,
    symbol: 'SI-12.26',
    ...(kind === 'trade'
      ? { trade: { tradeId: 1, price: 1, qty: 1, side: 'buy', board: 'RFUD' } }
      : { orderbook: { depth: 1, bids: [], asks: [] } }),
  };
}

describe('mergeReplayTimelineAsc', () => {
  it('сливает два ASC-потока по времени', () => {
    const trades = [event('2026-09-28T10:00:02.000Z', 'trade'), event('2026-09-28T10:00:04.000Z', 'trade')];
    const obs = [event('2026-09-28T10:00:01.000Z', 'orderbook'), event('2026-09-28T10:00:03.000Z', 'orderbook')];
    const merged = mergeReplayTimelineAsc(trades, obs);
    expect(merged.map((item) => item.kind)).toEqual([
      'orderbook',
      'trade',
      'orderbook',
      'trade',
    ]);
  });

  it('при равном t ставит стакан перед сделкой', () => {
    const t = '2026-09-28T10:00:00.000Z';
    const merged = mergeReplayTimelineAsc([event(t, 'trade')], [event(t, 'orderbook')]);
    expect(merged.map((item) => item.kind)).toEqual(['orderbook', 'trade']);
  });
});

describe('resolveReplayEventsPageLimit', () => {
  it('первая страница меньше последующих', () => {
    expect(resolveReplayEventsPageLimit(1)).toBe(REPLAY_EVENTS_FIRST_PAGE_LIMIT);
    expect(resolveReplayEventsPageLimit(2)).toBe(REPLAY_EVENTS_PAGE_LIMIT);
    expect(REPLAY_EVENTS_FIRST_PAGE_LIMIT).toBeLessThan(REPLAY_EVENTS_PAGE_LIMIT);
  });

  it('для orderbooks отдельные меньшие лимиты', () => {
    expect(resolveReplayEventsPageLimit(1, 'orderbooks')).toBe(REPLAY_ORDERBOOK_FIRST_PAGE_LIMIT);
    expect(resolveReplayEventsPageLimit(2, 'orderbooks')).toBe(REPLAY_ORDERBOOK_PAGE_LIMIT);
    expect(REPLAY_ORDERBOOK_PAGE_LIMIT).toBeLessThan(REPLAY_EVENTS_PAGE_LIMIT);
  });
});

describe('pickRandomReplayDayWithTradesAndOrderbook', () => {
  const days: ReplayDayAvailability[] = [
    { day: '2026-10-01', minTime: '', maxTime: '', tradeCount: 10, orderbookCount: 0 },
    { day: '2026-10-02', minTime: '', maxTime: '', tradeCount: 10, orderbookCount: 5 },
    { day: '2026-10-03', minTime: '', maxTime: '', tradeCount: 0, orderbookCount: 5 },
    { day: '2026-10-04', minTime: '', maxTime: '', tradeCount: 20, orderbookCount: 8 },
  ];

  it('берёт только дни с tr и ob', () => {
    const picked = pickRandomReplayDayWithTradesAndOrderbook(days, { random: () => 0 });
    expect(picked).toBe('2026-10-02');
  });

  it('исключает текущий день, если есть другие', () => {
    const picked = pickRandomReplayDayWithTradesAndOrderbook(days, {
      excludeDay: '2026-10-02',
      random: () => 0,
    });
    expect(picked).toBe('2026-10-04');
  });
});

describe('resolveReplayApiOrigin', () => {
  it('не подставляет origin WebView, пока локальный API ещё не готов', () => {
    expect(resolveReplayApiOrigin()).toBe('');
    expect(resolveReplayApiOrigin('http://127.0.0.1:53000')).toBe('http://127.0.0.1:53000');
  });
});
