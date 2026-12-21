import { describe, expect, it } from 'vitest';
import {
  resolveClusterChartVolumeBarLabel,
  resolveClusterChartVolumeBarLabelFontPx,
  resolveClusterChartVolumeBarMaxHeight,
} from './cluster-chart-draw';

describe('resolveClusterChartVolumeBarLabel', () => {
  const measure = (text: string) => text.length * 6;

  it('пишет точный объём, если цифра влезает в колонку', () => {
    expect(resolveClusterChartVolumeBarLabel(850, 34, measure)).toBe('850');
    expect(resolveClusterChartVolumeBarLabel(12500, 34, measure)).toBe('12500');
  });

  it('сжимает в compact, если точное число шире колонки', () => {
    expect(resolveClusterChartVolumeBarLabel(1_250_000, 34, measure)).toBe('1.3M');
    expect(resolveClusterChartVolumeBarLabel(0, 34, measure)).toBe('');
  });
});

describe('resolveClusterChartVolumeBarMaxHeight', () => {
  it('оставляет полосу под цифру над самым высоким баром', () => {
    expect(resolveClusterChartVolumeBarMaxHeight(56)).toBe(45);
    expect(resolveClusterChartVolumeBarMaxHeight(24)).toBe(13);
  });
});

describe('resolveClusterChartVolumeBarLabelFontPx', () => {
  it('мельче на узких колонках', () => {
    expect(resolveClusterChartVolumeBarLabelFontPx(35)).toBe(9);
    expect(resolveClusterChartVolumeBarLabelFontPx(24)).toBe(8);
  });
});
