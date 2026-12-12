import { describe, expect, it } from 'vitest';
import type { ReplayCoverageSegment } from './replay-coverage';
import type { ScalpingOrderbookTrade } from '../Scalping/scalping-orderbook-types';
import {
  appendOrderbookCoverage,
  orderbookAheadBufferedMs,
  orderbookNeedsSeekFetch,
  REPLAY_ORDERBOOK_AHEAD_MS,
  REPLAY_ORDERBOOK_LOOKBACK_MS,
  REPLAY_ORDERBOOK_PREFETCH_WHEN_REMAINING_MS,
  REPLAY_ORDERBOOK_TRADES_WINDOW_MS,
  resolveReplayOrderbookPrefetchWindow,
  resolveReplayOrderbookWindow,
  sliceReplayOrderbookTradesWindow,
} from './replay-orderbook-window';

function tradeAt(timeMs: number, price = 1): ScalpingOrderbookTrade {
  return {
    timeMs,
    price,
    qty: 1,
    quoteQty: price,
    side: 'buy',
  };
}

const DAY_FROM = Date.parse('2026-10-09T07:00:00.000Z');
const DAY_TO = Date.parse('2026-10-09T21:00:00.000Z');

describe('resolveReplayOrderbookWindow', () => {
  it('строит окно lookback+ahead вокруг playhead', () => {
    const playheadMs = DAY_FROM + 3 * 60 * 60 * 1000;
    const window = resolveReplayOrderbookWindow({
      playheadMs,
      dayFromMs: DAY_FROM,
      dayToMs: DAY_TO,
    });
    expect(window).toEqual({
      fromMs: playheadMs - REPLAY_ORDERBOOK_LOOKBACK_MS,
      toMs: playheadMs + REPLAY_ORDERBOOK_AHEAD_MS,
    });
  });

  it('режет окно границами дня', () => {
    const window = resolveReplayOrderbookWindow({
      playheadMs: DAY_FROM + 10_000,
      dayFromMs: DAY_FROM,
      dayToMs: DAY_TO,
      lookbackMs: 60_000,
      aheadMs: 120_000,
    });
    expect(window?.fromMs).toBe(DAY_FROM);
    expect(window?.toMs).toBe(DAY_FROM + 10_000 + 120_000);
  });

  it('возвращает null при невалидном playhead', () => {
    expect(
      resolveReplayOrderbookWindow({
        playheadMs: 0,
        dayFromMs: DAY_FROM,
        dayToMs: DAY_TO,
      }),
    ).toBeNull();
  });
});

describe('orderbookNeedsSeekFetch / prefetch', () => {
  it('нужен seek, если playhead вне coverage', () => {
    const coverage: ReplayCoverageSegment[] = [
      { fromMs: DAY_FROM, toMs: DAY_FROM + 60_000 },
    ];
    expect(orderbookNeedsSeekFetch(coverage, DAY_FROM + 2 * 60 * 60 * 1000)).toBe(true);
  });

  it('не нужен seek, если впереди достаточно буфера', () => {
    const playheadMs = DAY_FROM + 60_000;
    const coverage: ReplayCoverageSegment[] = [
      { fromMs: DAY_FROM, toMs: playheadMs + 90_000 },
    ];
    expect(orderbookAheadBufferedMs(coverage, playheadMs)).toBe(90_000);
    expect(orderbookNeedsSeekFetch(coverage, playheadMs)).toBe(false);
  });

  it('prefetch null, пока запас выше порога', () => {
    const playheadMs = DAY_FROM + 60_000;
    const coverage: ReplayCoverageSegment[] = [
      {
        fromMs: DAY_FROM,
        toMs: playheadMs + REPLAY_ORDERBOOK_PREFETCH_WHEN_REMAINING_MS + 10_000,
      },
    ];
    expect(
      resolveReplayOrderbookPrefetchWindow({
        playheadMs,
        dayToMs: DAY_TO,
        coverage,
      }),
    ).toBeNull();
  });

  it('prefetch грузит следующий кусок от хвоста буфера', () => {
    const playheadMs = DAY_FROM + 60_000;
    const bufferedTo = playheadMs + 20_000;
    const coverage: ReplayCoverageSegment[] = [{ fromMs: DAY_FROM, toMs: bufferedTo }];
    const window = resolveReplayOrderbookPrefetchWindow({
      playheadMs,
      dayToMs: DAY_TO,
      coverage,
      aheadMs: 120_000,
      remainingThresholdMs: 40_000,
    });
    expect(window).not.toBeNull();
    expect(window!.fromMs).toBe(playheadMs + 20_000 - 500);
    expect(window!.toMs).toBe(playheadMs + 120_000);
  });

  it('склеивает покрытие стакана', () => {
    const merged = appendOrderbookCoverage(
      [{ fromMs: 1000, toMs: 2000 }],
      { fromMs: 1800, toMs: 3000 },
    );
    expect(merged).toEqual([{ fromMs: 1000, toMs: 3000 }]);
  });
});

describe('sliceReplayOrderbookTradesWindow', () => {
  it('режет хвост 15 мин до playhead', () => {
    const playheadMs = DAY_FROM + 60 * 60_000;
    const trades = [
      tradeAt(playheadMs - REPLAY_ORDERBOOK_TRADES_WINDOW_MS - 1_000),
      tradeAt(playheadMs - REPLAY_ORDERBOOK_TRADES_WINDOW_MS),
      tradeAt(playheadMs - 60_000),
      tradeAt(playheadMs),
      tradeAt(playheadMs + 1_000),
    ];
    const sliced = sliceReplayOrderbookTradesWindow(trades, playheadMs);
    expect(sliced.map((t) => t.timeMs)).toEqual([
      playheadMs - REPLAY_ORDERBOOK_TRADES_WINDOW_MS,
      playheadMs - 60_000,
      playheadMs,
    ]);
  });

  it('пустой результат если все сделки после playhead', () => {
    const playheadMs = DAY_FROM;
    const trades = [tradeAt(playheadMs + 1_000), tradeAt(playheadMs + 2_000)];
    expect(sliceReplayOrderbookTradesWindow(trades, playheadMs)).toEqual([]);
  });
});
