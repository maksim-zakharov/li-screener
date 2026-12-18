import { describe, expect, it } from 'vitest';
import { resolveCanvasChartPriceCoverage } from '@/ClusterChart/deps/canvas-chart';
import {
  resolveClusterChartAutoFollowView,
  type ClusterChartAutoFollowColumn,
} from './cluster-chart-autoscale';

function col(
  bucketStartMs: number,
  ohlc: Pick<ClusterChartAutoFollowColumn, 'open' | 'high' | 'low' | 'close'>,
): ClusterChartAutoFollowColumn {
  return { bucketStartMs, ...ohlc };
}

describe('resolveClusterChartAutoFollowView', () => {
  it('держит last внутри окна, если диапазон SI не влезает в min-зум', () => {
    const visibleCols = [
      col(1, { open: 82000, high: 82200, low: 81900, close: 82100 }),
      col(2, { open: 82100, high: 82800, low: 82050, close: 82750 }),
      col(3, { open: 82750, high: 83600, low: 82700, close: 83580 }),
    ];
    const view = resolveClusterChartAutoFollowView({
      visibleCols,
      sticky: null,
      stickyKey: '',
      panelHeightPx: 700,
      baseTick: 1,
      currentRowH: 14,
      minRowH: 1,
      maxRowH: 48,
      scrollFromEnd: 0,
      visibleColumnCount: 3,
    });
    expect(view.center).not.toBeNull();
    expect(view.rowH).toBe(1);
    const coverage = resolveCanvasChartPriceCoverage({
      panelHeightPx: 700,
      pxPerPriceUnit: view.rowH,
    });
    const visMin = view.center! - coverage / 2;
    const visMax = view.center! + coverage / 2;
    expect(83580).toBeGreaterThanOrEqual(visMin);
    expect(83580).toBeLessThanOrEqual(visMax);
  });

  it('включает high/low последней колонки в диапазон', () => {
    const visibleCols = [
      col(1, { open: 83000, high: 83040, low: 82980, close: 83010 }),
      col(2, { open: 83010, high: 83050, low: 82990, close: 83020 }),
      col(3, { open: 83020, high: 83250, low: 83010, close: 83030 }),
    ];
    const view = resolveClusterChartAutoFollowView({
      visibleCols,
      sticky: null,
      stickyKey: '',
      panelHeightPx: 700,
      baseTick: 1,
      currentRowH: 14,
      minRowH: 1,
      maxRowH: 48,
      scrollFromEnd: 0,
      visibleColumnCount: 3,
    });
    expect(view.range).not.toBeNull();
    expect(view.range!.max).toBeGreaterThanOrEqual(83250);
    expect(view.range!.min).toBeLessThanOrEqual(82980);
  });

  it('на узком диапазоне центрирует шкалу и не выталкивает last', () => {
    const visibleCols = [
      col(1, { open: 11.2, high: 11.22, low: 11.19, close: 11.21 }),
      col(2, { open: 11.21, high: 11.23, low: 11.2, close: 11.22 }),
      col(3, { open: 11.22, high: 11.3, low: 11.22, close: 11.3 }),
    ];
    const view = resolveClusterChartAutoFollowView({
      visibleCols,
      sticky: null,
      stickyKey: '',
      panelHeightPx: 700,
      baseTick: 0.001,
      currentRowH: 14,
      minRowH: 1,
      maxRowH: 48,
      scrollFromEnd: 0,
      visibleColumnCount: 3,
    });
    expect(view.center).not.toBeNull();
    const coverage = resolveCanvasChartPriceCoverage({
      panelHeightPx: 700,
      pxPerPriceUnit: view.rowH / 0.001,
    });
    expect(11.3).toBeGreaterThanOrEqual(view.center! - coverage / 2);
    expect(11.3).toBeLessThanOrEqual(view.center! + coverage / 2);
  });
});
