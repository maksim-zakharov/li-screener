import {
  buildVolumeProfileBins,
  collectReplayVolumeProfileTrades,
  createVolumeProfileRegionFromLastCandles,
  volumeProfileLogicalToTimeSec,
  volumeProfileTimeSecToLogical,
} from './replay-volume-profile';
import type { ReplayTimelineEvent } from './replay-api';

describe('replay-volume-profile', () => {
  const events: ReplayTimelineEvent[] = [
    {
      t: '2026-03-20T10:00:01.000Z',
      kind: 'trade',
      symbol: 'SI',
      trade: { tradeId: 1, price: 100, qty: 10, side: 'buy', board: 'RFUD' },
    },
    {
      t: '2026-03-20T10:00:02.000Z',
      kind: 'trade',
      symbol: 'SI',
      trade: { tradeId: 2, price: 100, qty: 5, side: 'sell', board: 'RFUD' },
    },
    {
      t: '2026-03-20T10:00:03.000Z',
      kind: 'trade',
      symbol: 'SI',
      trade: { tradeId: 3, price: 101, qty: 20, side: 'buy', board: 'RFUD' },
    },
    {
      t: '2026-03-20T11:00:00.000Z',
      kind: 'trade',
      symbol: 'SI',
      trade: { tradeId: 4, price: 100, qty: 100, side: 'buy', board: 'RFUD' },
    },
  ];

  it('собирает сделки с ценой и стороной', () => {
    const trades = collectReplayVolumeProfileTrades(events);
    expect(trades).toHaveLength(4);
    expect(trades[0]?.side).toBe('buy');
    expect(trades[1]?.side).toBe('sell');
    expect(trades[0]?.price).toBe(100);
  });

  it('агрегирует бины только в выбранном диапазоне', () => {
    const trades = collectReplayVolumeProfileTrades(events);
    const fromSec = Date.parse('2026-03-20T10:00:00.000Z') / 1000;
    const toSec = Date.parse('2026-03-20T10:01:00.000Z') / 1000;
    const bins = buildVolumeProfileBins(
      trades,
      { timeFromSec: fromSec, timeToSec: toSec, priceFrom: 99, priceTo: 102 },
      1,
    );
    expect(bins).toHaveLength(2);
    const at100 = bins.find((b) => b.price === 100);
    expect(at100?.buyQty).toBe(10);
    expect(at100?.sellQty).toBe(5);
    expect(at100?.totalQty).toBe(15);
    const at101 = bins.find((b) => b.price === 101);
    expect(at101?.buyQty).toBe(20);
  });

  it('строит регион по последним свечам', () => {
    const region = createVolumeProfileRegionFromLastCandles(
      [
        { time: 1000, high: 105, low: 100 },
        { time: 1060, high: 108, low: 102 },
        { time: 1120, high: 110, low: 101 },
        { time: 1180, high: 107, low: 103 },
        { time: 1240, high: 109, low: 104 },
      ],
      { barCount: 4, tick: 1, pricePadTicks: 2 },
    );
    expect(region).not.toBeNull();
    expect(region?.timeFromSec).toBe(1060);
    expect(region?.timeToSec).toBe(1240 + 60);
    expect(region?.tradeToSec).toBeUndefined();
    expect(region?.priceFrom).toBe(101 - 2);
    expect(region?.priceTo).toBe(110 + 2);
  });

  it('экстраполирует время правее последней свечи', () => {
    const candles = [{ time: 1000 }, { time: 1060 }, { time: 1120 }];
    expect(volumeProfileLogicalToTimeSec(candles, 2)).toBe(1120);
    expect(volumeProfileLogicalToTimeSec(candles, 3)).toBe(1180);
    expect(volumeProfileTimeSecToLogical(candles, 1180)).toBe(3);
    expect(volumeProfileTimeSecToLogical(candles, 1120)).toBe(2);
  });
});
