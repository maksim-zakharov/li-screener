import { describe, expect, it } from 'vitest';

import type { BacktestingTest3Candle } from '../BacktestingTest3Page/backtesting-test3-atrp';
import {
  averageTrendlineContEntry,
  buildTrendlineContSignals,
  calcTrendlineContStopTp,
  createTrendlineContState,
  isTrendlineContTouch,
  recalcTrendlineContTp,
  resolveTrendlineContInstrumentParams,
  setTrendlineContCandles,
  takeTrendlineContSignal,
} from './replay-strategy-trendline-cont';

/**
 * Свеча-заглушка.
 */
function c(
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
): BacktestingTest3Candle {
  return { time, open, high, low, close };
}

describe('replay-strategy-trendline-cont', () => {
  it('calcTrendlineContStopTp считает RR≥1 для короткого стопа к круглому', () => {
    const levels = calcTrendlineContStopTp('sell', 10.82, 10.83);
    expect(levels).not.toBeNull();
    expect(levels!.rr).toBeGreaterThanOrEqual(1);
    expect(levels!.tp).toBeLessThan(10.82);
    expect(levels!.stop).toBeGreaterThan(10.82);
  });

  it('calcTrendlineContStopTp для SI (point=1, round=250) набирает RR≥1', () => {
    const levels = calcTrendlineContStopTp('buy', 85614.67, 85281, 1, 1, 250);
    expect(levels).not.toBeNull();
    expect(levels!.rr).toBeGreaterThanOrEqual(1);
    expect(levels!.tp).toBeGreaterThanOrEqual(86000);
    /** Старый шаг CNYRUB 0.05 на SI не набирает RR за лимит шагов */
    expect(calcTrendlineContStopTp('buy', 85614.67, 85281, 1, 0.0005, 0.05)).toBeNull();
  });

  it('calcTrendlineContStopTp добирает круглый TP до targetRr при далёком стопе', () => {
    const levels = calcTrendlineContStopTp('buy', 10.601, 10.5, 1);
    expect(levels).not.toBeNull();
    expect(levels!.rr).toBeGreaterThanOrEqual(1);
    expect(levels!.tp).toBeGreaterThan(10.601);
    const rr2 = calcTrendlineContStopTp('buy', 10.601, 10.5, 2);
    expect(rr2).not.toBeNull();
    expect(rr2!.rr).toBeGreaterThanOrEqual(2);
    expect(rr2!.tp).toBeGreaterThan(levels!.tp);
  });

  it('isTrendlineContTouch: high достал линию при open снизу — касание без close-подтверждения', () => {
    expect(
      isTrendlineContTouch(c(1, 12.803, 12.8375, 12.802, 12.817), 12.8092, 'high'),
    ).toBe(true);
    expect(
      isTrendlineContTouch(c(1, 12.82, 12.83, 12.81, 12.815), 12.8092, 'high'),
    ).toBe(false);
  });

  it('buildTrendlineContSignals с filter=high не отдаёт low-линии', () => {
    const dayStart = 1_000_000;
    const dayEnd = dayStart + 86400;
    const m15 = [
      c(dayStart - 20 * 3600, 12.6, 12.7, 12.5, 12.65),
      c(dayStart - 8 * 3600, 12.5, 12.56, 12.4, 12.5),
      c(dayStart + 3600, 12.4, 12.45, 12.3, 12.4),
    ];
    const m5 = [c(dayStart + 2 * 3600, 12.42, 12.43, 12.41, 12.42)];
    const both = buildTrendlineContSignals(m15, m5, dayStart, dayEnd, 0, 'both');
    const highOnly = buildTrendlineContSignals(m15, m5, dayStart, dayEnd, 0, 'high');
    expect(highOnly.every((s) => s.lineId.includes('high'))).toBe(true);
    expect(highOnly.length).toBeLessThanOrEqual(both.length);
  });

  it('buildTrendlineContSignals не падает на синтетике и отдаёт day/week периоды', () => {
    const base = 1_700_000_000;
    const m15: BacktestingTest3Candle[] = [];
    for (let i = 0; i < 40; i += 1) {
      const t = base + i * 900;
      const mid = 10.6 + i * 0.001;
      m15.push(c(t, mid, mid + 0.01, mid - 0.01, mid));
    }
    const dayStart = m15[25]!.time;
    const dayEnd = dayStart + 86400;
    const m5: BacktestingTest3Candle[] = [];
    for (let t = dayStart; t < dayStart + 3600; t += 300) {
      m5.push(c(t, 10.6, 10.61, 10.59, 10.6));
    }
    const signals = buildTrendlineContSignals(m15, m5, dayStart, dayEnd, 0);
    expect(Array.isArray(signals)).toBe(true);
    for (const s of signals) {
      expect(['curr_day', 'curr_week']).toContain(s.period);
      expect(
        s.lineId.startsWith('curr_day') ||
          s.lineId.startsWith('curr_week') ||
          s.lineId.startsWith('prev_week'),
      ).toBe(true);
      expect(
        s.period === 'curr_week'
          ? s.lineId.startsWith('curr_week') || s.lineId.startsWith('prev_week')
          : s.lineId.startsWith('curr_day'),
      ).toBe(
        true,
      );
    }
  });

  it('takeTrendlineContSignal открывает и пропускает повторное касание (без усреднения)', () => {
    const state = createTrendlineContState();
    setTrendlineContCandles(state, [c(100, 1, 1, 1, 1)], [c(100, 1, 1, 1, 1)], 100, 200);
    state.ready = true;
    state.signals = [
      {
        id: 'a',
        side: 'buy',
        entryMs: 1_000,
        entry: 10,
        stop: 9.9,
        tp: 10.05,
        rr: 1.5,
        lineId: 'curr_day-low-tl',
        period: 'curr_day',
        touchPrice: 9.95,
      },
      {
        id: 'b',
        side: 'buy',
        entryMs: 2_000,
        entry: 10.01,
        stop: 9.94,
        tp: 10.05,
        rr: 1.2,
        lineId: 'curr_day-low-tl',
        period: 'curr_day',
        touchPrice: 9.99,
      },
    ];
    state.nextSignalIdx = 0;
    const open = takeTrendlineContSignal(state, 1_200, { hasPosition: false });
    expect(open?.kind).toBe('open');
    state.openLineId = 'curr_day-low-tl';
    state.openAdds = 1;
    const add = takeTrendlineContSignal(state, 2_500, {
      hasPosition: true,
      positionSide: 'long',
    });
    expect(add).toBeNull();
  });

  it('averageTrendlineContEntry считает среднее', () => {
    expect(averageTrendlineContEntry(10, 1, 12)).toBe(11);
    expect(averageTrendlineContEntry(10, 2, 13)).toBe(11);
  });

  it('resolveTrendlineContInstrumentParams: SI → point=1 round=250, CNYRUB → 0.0005/0.05', () => {
    expect(resolveTrendlineContInstrumentParams(1, 85_000)).toEqual({ point: 1, roundStep: 250 });
    expect(resolveTrendlineContInstrumentParams(0.0005, 12.5)).toEqual({
      point: 0.0005,
      roundStep: 0.05,
    });
    expect(resolveTrendlineContInstrumentParams(0.1, 7500)).toEqual({ point: 0.1, roundStep: 1 });
  });

  it('recalcTrendlineContTp при усреднении держит RR≥1 (не сбрасывает на ближайший круглый)', () => {
    const avg = averageTrendlineContEntry(85614.67, 1, 85653.17);
    const stop = 85560;
    const tpNear = recalcTrendlineContTp('buy', avg, 1, 250);
    expect(tpNear).toBe(85750);
    const tpRr = recalcTrendlineContTp('buy', avg, 1, 250, stop, 1);
    expect(tpRr).toBeGreaterThanOrEqual(85750);
    expect((tpRr! - avg) / (avg - stop)).toBeGreaterThanOrEqual(1);
  });
});
