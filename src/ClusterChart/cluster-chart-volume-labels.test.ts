import { describe, expect, it } from 'vitest';
import {
  resolveClusterChartVolumeBarLabel,
  resolveClusterChartVolumeBarLabelFontPx,
  resolveClusterChartVolumeBarMaxHeight,
  resolveClusterChartVolumeBarSide,
} from './cluster-chart-draw';

describe('resolveClusterChartVolumeBarSide', () => {
  const candleBullDeltaShort = {
    open: 10,
    close: 11,
    totalBuy: 3,
    totalSell: 9,
  };

  it('по умолчанию красит бар как свечку', () => {
    expect(resolveClusterChartVolumeBarSide(candleBullDeltaShort)).toBe('bull');
    expect(resolveClusterChartVolumeBarSide(candleBullDeltaShort, 'candle')).toBe('bull');
  });

  it('по дельте красит шорт, если продаж больше', () => {
    expect(resolveClusterChartVolumeBarSide(candleBullDeltaShort, 'delta')).toBe('bear');
    expect(
      resolveClusterChartVolumeBarSide(
        { open: 11, close: 10, totalBuy: 8, totalSell: 2 },
        'delta',
      ),
    ).toBe('bull');
    expect(
      resolveClusterChartVolumeBarSide(
        { open: 10, close: 10, totalBuy: 5, totalSell: 5 },
        'delta',
      ),
    ).toBe('flat');
  });
});

describe('resolveClusterChartVolumeBarLabel', () => {
  const measure = (text: string) => text.length * 6;

  it('на узкой колонке пишет compact, чтобы цифры не наезжали', () => {
    expect(resolveClusterChartVolumeBarLabel(850, 34, measure)).toBe('850');
    expect(resolveClusterChartVolumeBarLabel(12500, 34, measure)).toBe('13K');
    expect(resolveClusterChartVolumeBarLabel(36411, 34, measure)).toBe('36K');
  });

  it('на широкой колонке пишет точный объём, если он влезает', () => {
    expect(resolveClusterChartVolumeBarLabel(12500, 56, measure)).toBe('12500');
    expect(resolveClusterChartVolumeBarLabel(1_250_000, 34, measure)).toBe('1.3M');
    expect(resolveClusterChartVolumeBarLabel(0, 34, measure)).toBe('');
  });
});

describe('resolveClusterChartVolumeBarMaxHeight', () => {
  it('оставляет полосу под цифру над самым высоким баром', () => {
    expect(resolveClusterChartVolumeBarMaxHeight(56)).toBe(43);
    expect(resolveClusterChartVolumeBarMaxHeight(24)).toBe(11);
  });
});

describe('resolveClusterChartVolumeBarLabelFontPx', () => {
  it('мельче на узких колонках', () => {
    expect(resolveClusterChartVolumeBarLabelFontPx(35)).toBe(9);
    expect(resolveClusterChartVolumeBarLabelFontPx(24)).toBe(8);
  });
});
