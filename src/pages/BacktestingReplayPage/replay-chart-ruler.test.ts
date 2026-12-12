import {
  computeReplayChartRulerMeasurement,
  formatReplayChartRulerDuration,
  formatReplayChartRulerTooltip,
  nearestReplayCandleIndex,
} from './replay-chart-ruler';

describe('replay-chart-ruler', () => {
  const candles = [
    { time: 1000 },
    { time: 1600 },
    { time: 2200 },
    { time: 2800 },
  ];

  it('nearestReplayCandleIndex находит ближайшую свечу', () => {
    expect(nearestReplayCandleIndex(candles, 1650)).toBe(1);
    expect(nearestReplayCandleIndex(candles, 2500)).toBe(2);
  });

  it('computeReplayChartRulerMeasurement считает бары и процент', () => {
    const up = computeReplayChartRulerMeasurement(
      { time: 1000, price: 100 },
      { time: 2800, price: 110 },
      candles,
      600,
    );
    expect(up.bars).toBe(3);
    expect(up.durationSec).toBe(1800);
    expect(up.priceDelta).toBeCloseTo(10);
    expect(up.pricePercent).toBeCloseTo(10);

    const down = computeReplayChartRulerMeasurement(
      { time: 2800, price: 110 },
      { time: 1000, price: 100 },
      candles,
      600,
    );
    expect(down.bars).toBe(3);
    expect(down.priceDelta).toBeCloseTo(-10);
  });

  it('formatReplayChartRulerTooltip и duration', () => {
    expect(formatReplayChartRulerDuration(45)).toBe('45с');
    expect(formatReplayChartRulerDuration(90)).toBe('1м 30с');
    const tip = formatReplayChartRulerTooltip({
      priceDelta: 1.5,
      pricePercent: 1.25,
      bars: 4,
      durationSec: 240,
    });
    expect(tip.line1).toContain('+1.5');
    expect(tip.line1).toContain('+1.25%');
    expect(tip.line2).toContain('Бары: 4');
  });
});
