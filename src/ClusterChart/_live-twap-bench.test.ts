import { readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { buildClusterChartColumns } from './cluster-chart-build';
import { collectClusterChartInsertionLevels } from './cluster-chart-insertion';
import { collectClusterChartMarketIceLevels } from './cluster-chart-market-ice';
import type { ClusterChartTrade } from './cluster-chart-types';
import { collectClusterChartTapeIcebergLevels } from './use-cluster-chart-icebergs';

describe('live cluster bench', () => {
  it('full-day scans on CNY', () => {
    const raw = JSON.parse(
      readFileSync(
        'C:/Users/Lenovo-Max89701/.cursor/projects/d-Projects-smartmoney-client/agent-tools/cnyrub-tom-2026-12-11-trades.json',
        'utf8',
      ),
    ) as Array<{ timeMs: number; price: number; qty: number; side: 'buy' | 'sell' }>;
    const trades: ClusterChartTrade[] = raw.map((item, i) => ({
      id: String(i),
      timeMs: item.timeMs,
      price: item.price,
      qty: item.qty,
      quoteQty: item.qty * item.price,
      side: item.side,
    }));

    const time = (fn: () => void) => {
      const t0 = performance.now();
      fn();
      return Math.round(performance.now() - t0);
    };

    console.log(
      JSON.stringify({
        iceMs: time(() => collectClusterChartMarketIceLevels('CNYRUB_TOM', trades)),
        tapeIceMs: time(() => collectClusterChartTapeIcebergLevels('CNYRUB_TOM', trades)),
        insertionMs: time(() => collectClusterChartInsertionLevels('CNYRUB_TOM', trades)),
        columnsMs: time(() =>
          buildClusterChartColumns(trades, { tick: 0.001, bucketMs: 60_000, maxColumns: 600 }),
        ),
      }),
    );
  });
});
