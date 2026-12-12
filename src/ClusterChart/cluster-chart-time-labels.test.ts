import { describe, expect, it } from 'vitest';
import {
  formatClusterChartColumnTime,
  pickClusterChartTimeLabelIndices,
} from './cluster-chart-draw';
import { buildEventTimeLargeTradeChartMarkers } from './replay-algo-types';

describe('formatClusterChartColumnTime', () => {
  it('для ТФ 0.5s показывает миллисекунды', () => {
    const ms = Date.UTC(2026, 11, 11, 14, 45, 51, 500);
    // Локальная TZ влияет на часы — проверяем хвост .500 и секунды
    const label = formatClusterChartColumnTime(ms, 500);
    expect(label).toMatch(/:51\.500$/);
  });

  it('для ТФ 1s без миллисекунд', () => {
    const ms = Date.UTC(2026, 11, 11, 14, 45, 51, 500);
    const label = formatClusterChartColumnTime(ms, 1_000);
    expect(label).toMatch(/:51$/);
    expect(label).not.toContain('.');
  });
});

describe('pickClusterChartTimeLabelIndices', () => {
  it('на субсекундном ТФ принимает bucketMs для ширины меток', () => {
    const columns = Array.from({ length: 40 }, (_, i) => ({
      bucketStartMs: 1_000_000 + i * 500,
    }));
    const idxs = pickClusterChartTimeLabelIndices(columns, 800, 20, 500);
    expect(idxs.length).toBeGreaterThanOrEqual(2);
    expect(idxs.length).toBeLessThanOrEqual(8);
  });
});

describe('buildEventTimeLargeTradeChartMarkers timeSnapMs', () => {
  const colors = {
    buy: '#0f0',
    sell: '#f00',
    buyFill: '#0f08',
    sellFill: '#f008',
  };

  it('по умолчанию склеивает две сделки в одной секунде', () => {
    const markers = buildEventTimeLargeTradeChartMarkers(
      [
        { timeMs: 1_700_000_000_000, side: 'sell', qty: 1000, minPrice: 12.41, maxPrice: 12.42 },
        { timeMs: 1_700_000_000_500, side: 'sell', qty: 2000, minPrice: 12.4, maxPrice: 12.41 },
      ],
      colors,
    );
    expect(markers).toHaveLength(1);
    expect(markers[0]?.hits).toHaveLength(2);
    expect(markers[0]?.time).toBe(1_700_000_000);
  });

  it('при timeSnapMs=500 разделяет полсекунды на разные маркеры', () => {
    const markers = buildEventTimeLargeTradeChartMarkers(
      [
        { timeMs: 1_700_000_000_000, side: 'sell', qty: 1000, minPrice: 12.41, maxPrice: 12.42 },
        { timeMs: 1_700_000_000_500, side: 'sell', qty: 2000, minPrice: 12.4, maxPrice: 12.41 },
      ],
      colors,
      { timeSnapMs: 500 },
    );
    expect(markers).toHaveLength(2);
    expect(markers[0]?.time).toBe(1_700_000_000);
    expect(markers[1]?.time).toBe(1_700_000_000.5);
    expect(markers[1]?.hits[0]?.timeMs).toBe(1_700_000_000_500);
  });
});
