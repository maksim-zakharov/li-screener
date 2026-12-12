import { describe, expect, it } from 'vitest';
import {
  advanceReplayStrategyEngine,
  calcCascadeMidTakeProfit,
  calcFixedTakeProfit,
  cnyrubPriceDiffToPoints,
  cnyrubPriceDiffToRub,
  replayPriceDiffToPoints,
  replayPriceDiffToRub,
  replayStrategyAllowsOvernightCarry,
  createReplayStrategyEngine,
  isTrendlineContStrategyId,
  trendlineContMinRrForStrategy,
  trendlineContSkipHoursForStrategy,
  type ReplayStrategyPrint,
} from './replay-strategy-engine';
import {
  TRENDLINE_CONT_MIN_RR,
  TRENDLINE_CONT_RR2,
  TRENDLINE_CONT_SKIP_HOURS_MSK,
  isTrendlineContEntryHourAllowed,
} from './replay-strategy-trendline-cont';

/**
 * Печати sell-каскада + buy absorb (ход каскада ≥ 0.006).
 */
function buildDumpAbsorbPrints(): ReplayStrategyPrint[] {
  const start = Date.parse('2026-10-02T07:00:00.000Z');
  const out: ReplayStrategyPrint[] = [];
  // 30с dump: 6 баров × sell 2k @ falling price (−0.007)
  for (let i = 0; i < 6; i += 1) {
    const t = start + i * 5_000 + 100;
    out.push({
      time: t,
      price: 12.42 - i * 0.0014,
      volume: 2000,
      side: 'sell',
    });
  }
  // 60с absorb: buy-heavy, hold low
  for (let i = 0; i < 12; i += 1) {
    const t = start + 30_000 + i * 5_000 + 100;
    out.push({
      time: t,
      price: 12.413,
      volume: 1500,
      side: 'buy',
    });
    out.push({
      time: t + 10,
      price: 12.4125,
      volume: 200,
      side: 'sell',
    });
  }
  // дальше цена растёт к TP (+0.008)
  for (let i = 0; i < 30; i += 1) {
    const t = start + 90_000 + i * 5_000 + 100;
    out.push({
      time: t,
      price: 12.413 + i * 0.0008,
      volume: 100,
      side: 'buy',
    });
  }
  return out;
}

describe('replay-strategy-engine', () => {
  it('переводит Δ цены CNYRUB в пункты и рубли', () => {
    expect(cnyrubPriceDiffToPoints(0.012)).toBe(24);
    expect(cnyrubPriceDiffToRub(0.012, 100)).toBe(1200);
    expect(cnyrubPriceDiffToRub(0.0005, 100)).toBe(50);
    expect(cnyrubPriceDiffToRub(0.0005, 500)).toBe(250);
  });

  it('overnight: CNYRUB_TOM и CNY000000TOD запрещены, SI разрешён', () => {
    expect(replayStrategyAllowsOvernightCarry('CNYRUB_TOM')).toBe(false);
    expect(replayStrategyAllowsOvernightCarry('MOEX:CNY000000TOD')).toBe(false);
    expect(replayStrategyAllowsOvernightCarry('SI-12.26')).toBe(true);
  });

  it('SI: 1 пункт = 1 ₽ на лот; GOLD: 0.1 = 0.1 ₽', () => {
    const si = { priceStep: 1, stepPrice: 1 };
    expect(replayPriceDiffToPoints(50, si)).toBe(50);
    expect(replayPriceDiffToRub(50, 10, si)).toBe(500);
    const gold = { priceStep: 0.1, stepPrice: 0.1 };
    expect(replayPriceDiffToPoints(1, gold)).toBe(10);
    expect(replayPriceDiffToRub(1, 10, gold)).toBe(10);
  });

  it('cascadeMid TP считает середину каскада с clamp', () => {
    expect(calcCascadeMidTakeProfit('long', 12.415, 12.415, 12.42)).toBeCloseTo(12.418, 6);
    expect(calcCascadeMidTakeProfit('short', 12.42, 12.41, 12.42)).toBeCloseTo(12.415, 6);
    expect(calcCascadeMidTakeProfit('long', 12.4, 12.4, 12.5)).toBeCloseTo(12.42, 6);
  });

  it('fixed TP v3 даёт 8 пунктов от входа', () => {
    expect(calcFixedTakeProfit('long', 12.4)).toBeCloseTo(12.408, 6);
    expect(calcFixedTakeProfit('short', 12.4)).toBeCloseTo(12.392, 6);
  });

  it('Absorb v3 открывает LONG после dump→поглощения с TP 8п', () => {
    const prints = buildDumpAbsorbPrints();
    const engine = createReplayStrategyEngine(prints, 'absorb');
    const afterConfirm = advanceReplayStrategyEngine(engine, Date.parse('2026-10-02T07:01:35.000Z'));
    expect(afterConfirm.position).not.toBeNull();
    expect(afterConfirm.position?.side).toBe('long');
    expect(afterConfirm.position?.kind).toBe('LONG_ABS');
    const entry = afterConfirm.position!.entryPrice;
    expect(afterConfirm.position!.takeProfitPrice - entry).toBeCloseTo(0.008, 6);
    expect(entry - afterConfirm.position!.stopPrice).toBeLessThanOrEqual(0.006 + 1e-9);
  });

  it('Absorb v3 закрывает по TP при росте цены', () => {
    const prints = buildDumpAbsorbPrints();
    const engine = createReplayStrategyEngine(prints, 'absorb');
    const snap = advanceReplayStrategyEngine(engine, Date.parse('2026-10-02T07:05:00.000Z'));
    expect(snap.closedTrades.length).toBeGreaterThanOrEqual(1);
    const last = snap.closedTrades[0]!;
    expect(last.side).toBe('long');
    expect(last.exitReason).toBe('TP');
    expect((last.pnl ?? 0) > 0).toBe(true);
  });

  it('при strategy=off сделок нет', () => {
    const prints = buildDumpAbsorbPrints();
    const engine = createReplayStrategyEngine(prints, 'off');
    const snap = advanceReplayStrategyEngine(engine, Date.parse('2026-10-02T07:05:00.000Z'));
    expect(snap.position).toBeNull();
    expect(snap.closedTrades).toHaveLength(0);
  });

  it('seek назад пересчитывает состояние', () => {
    const prints = buildDumpAbsorbPrints();
    const engine = createReplayStrategyEngine(prints, 'absorb');
    advanceReplayStrategyEngine(engine, Date.parse('2026-10-02T07:05:00.000Z'));
    const back = advanceReplayStrategyEngine(engine, Date.parse('2026-10-02T07:00:10.000Z'));
    expect(back.position).toBeNull();
    expect(back.closedTrades).toHaveLength(0);
  });

  it('trendlineCont открывает и закрывает по предрасчитанному сигналу', () => {
    const entryMs = Date.parse('2026-10-02T07:30:00.000Z');
    const prints: ReplayStrategyPrint[] = [
      { time: entryMs - 1_000, price: 10.62, volume: 1, side: 'buy' },
      { time: entryMs + 100, price: 10.62, volume: 1, side: 'buy' },
      { time: entryMs + 5_000, price: 10.65, volume: 1, side: 'buy' },
    ];
    const engine = createReplayStrategyEngine(prints, 'trendlineCont');
    engine.trendlineCont.ready = true;
    engine.trendlineCont.signals = [
      {
        id: 'curr_day-low-tl:1',
        side: 'buy',
        entryMs,
        entry: 10.62,
        stop: 10.61,
        tp: 10.65,
        rr: 3,
        lineId: 'curr_day-low-tl',
        period: 'curr_day',
        touchPrice: 10.615,
      },
    ];
    const openSnap = advanceReplayStrategyEngine(engine, entryMs + 200);
    expect(openSnap.position?.kind).toBe('LONG_TL');
    expect(openSnap.position?.entryPrice).toBe(10.62);
    const done = advanceReplayStrategyEngine(engine, entryMs + 6_000);
    expect(done.position).toBeNull();
    expect(done.closedTrades).toHaveLength(1);
    expect(done.closedTrades[0]?.exitReason).toBe('TP');
  });

  it('trendlineCont не усредняет на втором касании той же линии', () => {
    const t1 = Date.parse('2026-10-02T07:30:00.000Z');
    const t2 = Date.parse('2026-10-02T08:00:00.000Z');
    const prints: ReplayStrategyPrint[] = [
      { time: t1 + 100, price: 10.62, volume: 1, side: 'buy' },
      { time: t2 + 100, price: 10.61, volume: 1, side: 'buy' },
    ];
    const engine = createReplayStrategyEngine(prints, 'trendlineCont');
    engine.trendlineCont.ready = true;
    engine.trendlineCont.signals = [
      {
        id: 'a',
        side: 'buy',
        entryMs: t1,
        entry: 10.62,
        stop: 10.6,
        tp: 10.65,
        rr: 1.5,
        lineId: 'curr_day-low-tl',
        period: 'curr_day',
        touchPrice: 10.615,
      },
      {
        id: 'b',
        side: 'buy',
        entryMs: t2,
        entry: 10.6,
        stop: 10.58,
        tp: 10.65,
        rr: 1.2,
        lineId: 'curr_day-low-tl',
        period: 'curr_day',
        touchPrice: 10.595,
      },
    ];
    advanceReplayStrategyEngine(engine, t1 + 200);
    const afterSecond = advanceReplayStrategyEngine(engine, t2 + 200);
    expect(afterSecond.position).not.toBeNull();
    expect(engine.trendlineCont.openAdds).toBe(1);
    expect(afterSecond.position!.entryPrice).toBeCloseTo(10.62, 6);
    expect(afterSecond.position!.stopPrice).toBe(10.6);
  });

  it('trendlineContRr2 — пресет RR≥2 в семействе наклонки', () => {
    expect(isTrendlineContStrategyId('trendlineContRr2')).toBe(true);
    expect(trendlineContMinRrForStrategy('trendlineContRr2')).toBe(TRENDLINE_CONT_RR2);
    expect(trendlineContMinRrForStrategy('trendlineCont')).toBe(TRENDLINE_CONT_MIN_RR);
    expect(trendlineContMinRrForStrategy('trendlineHigh')).toBe(TRENDLINE_CONT_MIN_RR);
  });

  it('trendlineContRr2Skip — RR≥2 и skip часов 12/14/17 MSK', () => {
    expect(isTrendlineContStrategyId('trendlineContRr2Skip')).toBe(true);
    expect(trendlineContMinRrForStrategy('trendlineContRr2Skip')).toBe(TRENDLINE_CONT_RR2);
    expect(trendlineContSkipHoursForStrategy('trendlineContRr2Skip')).toEqual(
      TRENDLINE_CONT_SKIP_HOURS_MSK,
    );
    expect(trendlineContSkipHoursForStrategy('trendlineContRr2')).toEqual([]);
    /** 2026-09-09 12:00 MSK */
    const noonMsk = Date.parse('2026-09-09T09:00:00.000Z');
    expect(isTrendlineContEntryHourAllowed(noonMsk, TRENDLINE_CONT_SKIP_HOURS_MSK)).toBe(false);
    /** 2026-09-09 11:00 MSK */
    const elevenMsk = Date.parse('2026-09-09T08:00:00.000Z');
    expect(isTrendlineContEntryHourAllowed(elevenMsk, TRENDLINE_CONT_SKIP_HOURS_MSK)).toBe(true);
  });
});
