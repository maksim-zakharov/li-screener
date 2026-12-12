import { describe, expect, it } from 'vitest';
import { resolveChartTooltipLayout } from './replay-chart-tooltip-layout';

describe('resolveChartTooltipLayout', () => {
  it('ставит above, если места сверху достаточно', () => {
    const layout = resolveChartTooltipLayout({
      anchorX: 200,
      anchorY: 200,
      preferred: 'above',
      tipW: 200,
      tipH: 80,
      wrapW: 400,
      wrapH: 400,
      gap: 10,
    });
    expect(layout.top).toBe(200 - 10 - 80);
    expect(layout.left).toBe(200 - 100);
  });

  it('при нехватке сверху переносит вниз', () => {
    const layout = resolveChartTooltipLayout({
      anchorX: 200,
      anchorY: 40,
      preferred: 'above',
      tipW: 200,
      tipH: 120,
      wrapW: 400,
      wrapH: 400,
      gap: 10,
    });
    expect(layout.top).toBe(40 + 10);
  });

  it('при нехватке сверху и снизу ставит слева', () => {
    const layout = resolveChartTooltipLayout({
      anchorX: 300,
      anchorY: 100,
      preferred: 'above',
      tipW: 200,
      tipH: 120,
      wrapW: 400,
      wrapH: 160,
      gap: 10,
    });
    expect(layout.left).toBe(300 - 10 - 200);
    expect(layout.top).toBeGreaterThanOrEqual(8);
    expect(layout.top).toBeLessThanOrEqual(160 - 8 - 120);
  });

  it('при preferred below и нехватке снизу поднимает вверх', () => {
    const layout = resolveChartTooltipLayout({
      anchorX: 200,
      anchorY: 360,
      preferred: 'below',
      tipW: 180,
      tipH: 100,
      wrapW: 400,
      wrapH: 400,
      gap: 10,
    });
    expect(layout.top).toBe(360 - 10 - 100);
  });
});
