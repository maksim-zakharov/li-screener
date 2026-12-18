import { describe, expect, it } from 'vitest';
import {
  resolveClusterChartAutoFollowPriceY,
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
    const overlayHeightPx = 160;
    const panelHeightPx = 700;
    const view = resolveClusterChartAutoFollowView({
      visibleCols,
      sticky: null,
      stickyKey: '',
      panelHeightPx,
      overlayHeightPx,
      baseTick: 1,
      currentRowH: 14,
      minRowH: 1,
      maxRowH: 48,
      scrollFromEnd: 0,
      visibleColumnCount: 3,
    });
    expect(view.center).not.toBeNull();
    expect(view.rowH).toBe(1);
    const y = resolveClusterChartAutoFollowPriceY({
      price: 83580,
      center: view.center!,
      panelHeightPx,
      pxPerPrice: view.rowH,
    });
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(panelHeightPx - overlayHeightPx);
  });

  it('не кладёт last под индикаторы при падении цены', () => {
    const visibleCols = [
      col(1, { open: 83600, high: 83620, low: 83500, close: 83540 }),
      col(2, { open: 83540, high: 83550, low: 82800, close: 82820 }),
      col(3, { open: 82820, high: 82840, low: 81900, close: 81920 }),
    ];
    const overlayHeightPx = 160;
    const panelHeightPx = 700;
    const view = resolveClusterChartAutoFollowView({
      visibleCols,
      sticky: null,
      stickyKey: '',
      panelHeightPx,
      overlayHeightPx,
      baseTick: 1,
      currentRowH: 14,
      minRowH: 1,
      maxRowH: 48,
      scrollFromEnd: 0,
      visibleColumnCount: 3,
    });
    expect(view.center).not.toBeNull();
    const y = resolveClusterChartAutoFollowPriceY({
      price: 81920,
      center: view.center!,
      panelHeightPx,
      pxPerPrice: view.rowH / 1,
    });
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThan(panelHeightPx - overlayHeightPx);
    const yLow = resolveClusterChartAutoFollowPriceY({
      price: 81900,
      center: view.center!,
      panelHeightPx,
      pxPerPrice: view.rowH / 1,
    });
    expect(yLow).toBeLessThan(panelHeightPx - overlayHeightPx);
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
      overlayHeightPx: 160,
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

  it('на узком диапазоне держит last над индикаторами', () => {
    const visibleCols = [
      col(1, { open: 11.2, high: 11.22, low: 11.19, close: 11.21 }),
      col(2, { open: 11.21, high: 11.23, low: 11.2, close: 11.22 }),
      col(3, { open: 11.22, high: 11.3, low: 11.22, close: 11.3 }),
    ];
    const overlayHeightPx = 160;
    const panelHeightPx = 700;
    const view = resolveClusterChartAutoFollowView({
      visibleCols,
      sticky: null,
      stickyKey: '',
      panelHeightPx,
      overlayHeightPx,
      baseTick: 0.001,
      currentRowH: 14,
      minRowH: 1,
      maxRowH: 48,
      scrollFromEnd: 0,
      visibleColumnCount: 3,
    });
    expect(view.center).not.toBeNull();
    const y = resolveClusterChartAutoFollowPriceY({
      price: 11.3,
      center: view.center!,
      panelHeightPx,
      pxPerPrice: view.rowH / 0.001,
    });
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThan(panelHeightPx - overlayHeightPx);
  });
});
