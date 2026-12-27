import { describe, expect, it } from 'vitest';
import type { ClusterChartTrade } from '../../ClusterChart/cluster-chart-types';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import {
  clipReplayClusterTwapPatterns,
  createReplayClusterTwapSession,
  replayClusterTwapPatternsSig,
  syncReplayClusterTwapPatterns,
} from './replay-cluster-twap';

const T0 = 1_700_000_000_000;

function trade(
  timeMs: number,
  qty: number,
  side: ClusterChartTrade['side'] = 'buy',
  price = 12.3,
): ClusterChartTrade {
  return { timeMs, price, qty, quoteQty: qty * price, side };
}

function series(
  startMs: number,
  intervalMs: number,
  count: number,
  qty: number,
): ClusterChartTrade[] {
  return Array.from({ length: count }, (_, i) => trade(startMs + i * intervalMs, qty));
}

function pattern(partial: Partial<MoexAlgoPattern> = {}): MoexAlgoPattern {
  return {
    volume: 250,
    side: 'buy',
    intervalMs: 1_000,
    count: 5,
    startTime: T0,
    lastTime: T0 + 4_000,
    active: false,
    ...partial,
  };
}

describe('replay-cluster-twap', () => {
  it('клипает серию по playhead и прячет будущие TWAP', () => {
    const live = pattern();
    expect(clipReplayClusterTwapPatterns([live], T0 - 1)).toEqual([]);
    const mid = clipReplayClusterTwapPatterns([live], T0 + 2_000);
    expect(mid).toHaveLength(1);
    expect(mid[0]?.count).toBe(3);
    expect(mid[0]?.lastTime).toBe(T0 + 2_000);
    expect(clipReplayClusterTwapPatterns([live], T0 + 4_000)[0]?.count).toBe(5);
  });

  it('ловит tape-TWAP на SI по префиксу playhead и пересобирает после seek назад', () => {
    const session = createReplayClusterTwapSession();
    const trades = series(T0, 1_000, 5, 250);
    const early = syncReplayClusterTwapPatterns(session, {
      symbol: 'SI-03.27',
      trades: trades.slice(0, 2),
      playheadMs: T0 + 1_000,
      visible: true,
    });
    expect(early).toHaveLength(1);
    expect(early[0]?.count).toBe(2);

    const full = syncReplayClusterTwapPatterns(session, {
      symbol: 'SI-03.27',
      trades,
      playheadMs: T0 + 4_000,
      visible: true,
    });
    expect(full).toHaveLength(1);
    expect(full[0]?.count).toBe(5);

    const rewound = syncReplayClusterTwapPatterns(session, {
      symbol: 'SI-03.27',
      trades: trades.slice(0, 2),
      playheadMs: T0 + 1_000,
      visible: true,
    });
    expect(rewound).toHaveLength(1);
    expect(rewound[0]?.count).toBe(2);
  });

  it('черновик без третьего удара не засчитывается на playhead', () => {
    const session = createReplayClusterTwapSession();
    const trades = series(T0, 1_000, 2, 250);
    const draft = syncReplayClusterTwapPatterns(session, {
      symbol: 'SI-03.27',
      trades,
      playheadMs: T0 + 1_000,
      visible: true,
    });
    expect(draft).toHaveLength(1);
    expect(draft[0]?.count).toBe(2);

    const expired = syncReplayClusterTwapPatterns(session, {
      symbol: 'SI-03.27',
      trades,
      playheadMs: T0 + 2_800,
      visible: true,
    });
    expect(expired).toEqual([]);
  });

  it('для тикера без tape-TWAP берёт клип детекций реплея', () => {
    const session = createReplayClusterTwapSession();
    const found = syncReplayClusterTwapPatterns(session, {
      symbol: 'ALRS',
      trades: series(T0, 1_000, 5, 250),
      playheadMs: T0 + 2_000,
      visible: true,
      fallbackPatterns: [pattern()],
    });
    expect(found).toHaveLength(1);
    expect(found[0]?.count).toBe(3);
  });

  it('сигнатура меняется при новом ударе серии', () => {
    const a = [pattern({ count: 4, lastTime: T0 + 3_000 })];
    const b = [pattern({ count: 5, lastTime: T0 + 4_000 })];
    expect(replayClusterTwapPatternsSig(a)).not.toBe(replayClusterTwapPatternsSig(b));
  });
});
