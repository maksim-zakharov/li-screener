import { describe, expect, it } from 'vitest';
import { chartTickerSupportsTwap, resolveTwapSymbolsForChart } from './chart-twap-match';

describe('chartTickerSupportsTwap', () => {
  it('CNY/SI/EU фьючи любой экспирации', () => {
    expect(chartTickerSupportsTwap('CNY-3.27')).toBe(true);
    expect(chartTickerSupportsTwap('CNY-12.26')).toBe(true);
    expect(chartTickerSupportsTwap('MOEX:SI-3.27')).toBe(true);
    expect(chartTickerSupportsTwap('EU-3.27')).toBe(true);
    expect(resolveTwapSymbolsForChart('CNY-3.27')).toEqual(['CNY-3.27']);
  });

  it('спот и перпы как раньше', () => {
    expect(chartTickerSupportsTwap('CNYRUB_TOM')).toBe(true);
    expect(chartTickerSupportsTwap('CNYRUBF')).toBe(true);
    expect(chartTickerSupportsTwap('AAPL')).toBe(false);
  });
});
