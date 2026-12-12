import { describe, expect, it } from 'vitest';
import {
  advanceReplayStrategyEngine,
  createReplayStrategyEngine,
  type ReplayStrategyPrint,
} from './replay-strategy-engine';
import {
  LARGE_FLOW_CONFIRM_MS,
  LARGE_FLOW_MIN_LOTS,
  isLargeFlowConfirmOk,
  largeFlowWithFlowPts,
  calcLargeFlowStopTp,
} from './replay-strategy-large-flow';

/**
 * Крупный buy-удар + газ confirm + ход к TP.
 */
function buildGasLongPrints(): ReplayStrategyPrint[] {
  const t0 = Date.parse('2026-10-06T12:00:00.000Z');
  const out: ReplayStrategyPrint[] = [];
  out.push({ time: t0, price: 12.78, volume: 100, side: 'sell' });
  out.push({ time: t0 + 50, price: 12.782, volume: 100, side: 'buy' });
  out.push({ time: t0 + 100, price: 12.785, volume: LARGE_FLOW_MIN_LOTS, side: 'buy' });
  for (let i = 1; i <= 6; i += 1) {
    out.push({
      time: t0 + 100 + i * 500,
      price: 12.785 + i * 0.0005,
      volume: 50,
      side: 'buy',
    });
  }
  for (let i = 1; i <= 40; i += 1) {
    out.push({
      time: t0 + 100 + LARGE_FLOW_CONFIRM_MS + i * 200,
      price: 12.788 + i * 0.0005,
      volume: 20,
      side: 'buy',
    });
  }
  return out;
}

/**
 * Крупный buy + сразу откат (стоп-объём) — входа не должно быть.
 */
function buildStopVolumePrints(): ReplayStrategyPrint[] {
  const t0 = Date.parse('2026-10-06T13:00:00.000Z');
  const out: ReplayStrategyPrint[] = [];
  out.push({ time: t0, price: 12.79, volume: 100, side: 'buy' });
  out.push({ time: t0 + 80, price: 12.792, volume: LARGE_FLOW_MIN_LOTS, side: 'buy' });
  for (let i = 1; i <= 6; i += 1) {
    out.push({
      time: t0 + 80 + i * 500,
      price: 12.792 - i * 0.0005,
      volume: 50,
      side: 'sell',
    });
  }
  return out;
}

describe('replay-strategy-large-flow', () => {
  it('withFlow пункты для buy/sell', () => {
    expect(largeFlowWithFlowPts('buy', 12.78, 12.781)).toBeCloseTo(2, 6);
    expect(largeFlowWithFlowPts('sell', 12.78, 12.779)).toBeCloseTo(2, 6);
  });

  it('стоп/тейк от low свечи с RR 2.5', () => {
    const levels = calcLargeFlowStopTp('buy', 12.785, 12.78, 12.786);
    expect(levels).not.toBeNull();
    expect(levels!.stop).toBeCloseTo(12.7785, 6);
    expect(levels!.tp).toBeCloseTo(12.785 + 2.5 * (12.785 - 12.7785), 6);
  });

  it('confirm ok при close≥2п и mae≤2п', () => {
    expect(
      isLargeFlowConfirmOk({
        side: 'buy',
        entryExt: 12.785,
        hitEndMs: 0,
        confirmUntilMs: 3000,
        candleLow: 12.78,
        candleHigh: 12.786,
        qty: 20_000,
        mfePts: 3,
        maePts: 1,
        lastPrice: 12.7865,
      }),
    ).toBe(true);
    expect(
      isLargeFlowConfirmOk({
        side: 'buy',
        entryExt: 12.785,
        hitEndMs: 0,
        confirmUntilMs: 3000,
        candleLow: 12.78,
        candleHigh: 12.786,
        qty: 20_000,
        mfePts: 0,
        maePts: 3,
        lastPrice: 12.783,
      }),
    ).toBe(false);
  });

  it('Large Flow открывает LONG после газа и закрывает по TP', () => {
    const prints = buildGasLongPrints();
    const engine = createReplayStrategyEngine(prints, 'largeFlow');
    const afterConfirm = advanceReplayStrategyEngine(
      engine,
      Date.parse('2026-10-06T12:00:03.500Z'),
    );
    expect(afterConfirm.position).not.toBeNull();
    expect(afterConfirm.position?.side).toBe('long');
    expect(afterConfirm.position?.kind).toBe('LONG_FLOW');
    expect(afterConfirm.position?.entryPrice).toBeCloseTo(12.785, 6);

    const done = advanceReplayStrategyEngine(engine, Date.parse('2026-10-06T12:00:20.000Z'));
    expect(done.closedTrades.length).toBeGreaterThanOrEqual(1);
    expect(done.closedTrades[0]?.exitReason).toBe('TP');
    expect((done.closedTrades[0]?.pnl ?? 0) > 0).toBe(true);
  });

  it('Large Flow не входит при откате (стоп-объём)', () => {
    const prints = buildStopVolumePrints();
    const engine = createReplayStrategyEngine(prints, 'largeFlow');
    const snap = advanceReplayStrategyEngine(engine, Date.parse('2026-10-06T13:00:10.000Z'));
    expect(snap.position).toBeNull();
    expect(snap.closedTrades).toHaveLength(0);
  });
});
