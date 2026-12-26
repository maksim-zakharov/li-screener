import { describe, expect, it } from 'vitest';
import type { ClusterChartTrade } from '../../ClusterChart/cluster-chart-types';
import {
  createReplayClusterPlaybackCursor,
  rebuildReplayClusterColumns,
  resolveReplayClusterTick,
  syncReplayClusterPlaybackCursor,
} from './replay-cluster-columns';

function trade(
  timeMs: number,
  price: number,
  qty: number,
  side: ClusterChartTrade['side'] = 'buy',
): ClusterChartTrade {
  return { timeMs, price, qty, quoteQty: qty * price, side };
}

/** Epoch ms: бакет 0 отбрасывается, как в cluster-chart-build. */
const T0 = 1_700_000_000_000;

describe('replay-cluster-columns', () => {
  it('берёт minstep, иначе выводит шаг из цен', () => {
    expect(resolveReplayClusterTick(0.5, [trade(T0, 100.1, 1)])).toBe(0.5);
    expect(resolveReplayClusterTick(null, [trade(T0, 100.25, 1)])).toBe(0.01);
  });

  it('собирает столбики только до playhead', () => {
    const trades = [
      trade(T0 + 1_000, 100, 2, 'buy'),
      trade(T0 + 2_000, 101, 3, 'sell'),
      trade(T0 + 70_000, 102, 4, 'buy'),
    ];
    const columns = rebuildReplayClusterColumns(trades, {
      tick: 1,
      bucketMs: 60_000,
      playheadMs: T0 + 2_000,
    });
    expect(columns).toHaveLength(1);
    expect(columns[0]?.totalBuy).toBe(2);
    expect(columns[0]?.totalSell).toBe(3);
    expect(columns[0]?.close).toBe(101);
  });

  it('на play дописывает хвост, на seek назад пересобирает префикс', () => {
    const cursor = createReplayClusterPlaybackCursor(1, 60_000);
    const prefix = [trade(T0 + 1_000, 100, 1, 'buy'), trade(T0 + 2_000, 101, 2, 'sell')];
    expect(
      syncReplayClusterPlaybackCursor(cursor, {
        trades: prefix,
        playheadMs: T0 + 2_000,
        tick: 1,
        bucketMs: 60_000,
      }),
    ).toBe(true);
    expect(cursor.columns).toHaveLength(1);
    expect(cursor.appliedTradeCount).toBe(2);

    const played = [...prefix, trade(T0 + 3_000, 99, 5, 'sell')];
    expect(
      syncReplayClusterPlaybackCursor(cursor, {
        trades: played,
        playheadMs: T0 + 3_000,
        tick: 1,
        bucketMs: 60_000,
      }),
    ).toBe(true);
    expect(cursor.columns[0]?.totalSell).toBe(7);
    expect(cursor.columns[0]?.low).toBe(99);

    expect(
      syncReplayClusterPlaybackCursor(cursor, {
        trades: prefix,
        playheadMs: T0 + 2_000,
        tick: 1,
        bucketMs: 60_000,
      }),
    ).toBe(true);
    expect(cursor.appliedTradeCount).toBe(2);
    expect(cursor.columns[0]?.totalSell).toBe(2);
    expect(cursor.columns[0]?.close).toBe(101);
  });

  it('смена ТФ пересобирает бакеты', () => {
    const cursor = createReplayClusterPlaybackCursor(1, 60_000);
    const trades = [trade(T0 + 1_000, 100, 1), trade(T0 + 70_000, 101, 1)];
    syncReplayClusterPlaybackCursor(cursor, {
      trades,
      playheadMs: T0 + 70_000,
      tick: 1,
      bucketMs: 60_000,
    });
    expect(cursor.columns).toHaveLength(2);

    syncReplayClusterPlaybackCursor(cursor, {
      trades,
      playheadMs: T0 + 70_000,
      tick: 1,
      bucketMs: 300_000,
    });
    expect(cursor.columns).toHaveLength(1);
    expect(cursor.bucketMs).toBe(300_000);
  });

  it('без новых сделок не трогает столбики', () => {
    const cursor = createReplayClusterPlaybackCursor(1, 60_000);
    const trades = [trade(T0 + 1_000, 100, 1)];
    syncReplayClusterPlaybackCursor(cursor, {
      trades,
      playheadMs: T0 + 1_000,
      tick: 1,
      bucketMs: 60_000,
    });
    const columns = cursor.columns;
    expect(
      syncReplayClusterPlaybackCursor(cursor, {
        trades,
        playheadMs: T0 + 1_500,
        tick: 1,
        bucketMs: 60_000,
      }),
    ).toBe(false);
    expect(cursor.columns).toBe(columns);
  });
});
