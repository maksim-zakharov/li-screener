import { describe, expect, it } from 'vitest';
import {
  advanceReplayStrategyEngine,
  createReplayStrategyEngine,
  type ReplayStrategyPrint,
} from './replay-strategy-engine';
import {
  TAPE_ICE_BOUNCE_MIN_VOLUME,
  TAPE_ICE_BOUNCE_POINT,
  TAPE_ICE_BOUNCE_STOP_SLIPPAGE_POINTS,
  roundTapeIceBouncePrice,
  tapeIceBounceSignalFromIce,
  tapeIceBounceStopFillPrice,
  tapeIceBounceTakerFeePrice,
} from './replay-strategy-tape-ice-bounce';

describe('replay-strategy-tape-ice-bounce', () => {
  it('сигнал: лонговый айс → long +1п / стоп −1п', () => {
    const pending = tapeIceBounceSignalFromIce({
      side: 'bid',
      price: 12.1,
      volume: 25_000,
      appearedAtMs: 1,
      updatedAtMs: 1,
      active: true,
    });
    expect(pending.side).toBe('long');
    expect(pending.entryPrice).toBeCloseTo(12.1 + TAPE_ICE_BOUNCE_POINT, 6);
    expect(pending.stopPrice).toBeCloseTo(12.1 - TAPE_ICE_BOUNCE_POINT, 6);
  });

  it('сигнал: шортовый айс → short −1п / стоп +1п', () => {
    const pending = tapeIceBounceSignalFromIce({
      side: 'ask',
      price: 12.2,
      volume: 21_000,
      appearedAtMs: 1,
      updatedAtMs: 1,
      active: true,
    });
    expect(pending.side).toBe('short');
    expect(pending.entryPrice).toBeCloseTo(12.2 - TAPE_ICE_BOUNCE_POINT, 6);
    expect(pending.stopPrice).toBeCloseTo(12.2 + TAPE_ICE_BOUNCE_POINT, 6);
  });

  it('round цены к шагу пункта', () => {
    expect(roundTapeIceBouncePrice(12.10025)).toBeCloseTo(12.1005, 6);
  });

  it('открывает SHORT от шортового айсберга и закрывает по противоположному', () => {
    const t0 = Date.parse('2026-10-27T10:00:00.000Z');
    const icePx = 12.14;
    const prints: ReplayStrategyPrint[] = [
      { time: t0, price: icePx, volume: TAPE_ICE_BOUNCE_MIN_VOLUME, side: 'buy' },
      // касание entry = ice − 1п
      {
        time: t0 + 1_000,
        price: icePx - TAPE_ICE_BOUNCE_POINT,
        volume: 50,
        side: 'sell',
      },
      // лонговый айс (sell) на нижней цене → тейк
      {
        time: t0 + 5_000,
        price: icePx - 10 * TAPE_ICE_BOUNCE_POINT,
        volume: TAPE_ICE_BOUNCE_MIN_VOLUME,
        side: 'sell',
      },
    ];
    const engine = createReplayStrategyEngine(prints, 'tapeIceBounce', 'CNYRUB_TOM');
    const afterEntry = advanceReplayStrategyEngine(engine, t0 + 2_000);
    expect(afterEntry.position).not.toBeNull();
    expect(afterEntry.position?.side).toBe('short');
    expect(afterEntry.position?.kind).toBe('SHORT_TIB');
    expect(afterEntry.position?.entryPrice).toBeCloseTo(icePx - TAPE_ICE_BOUNCE_POINT, 6);
    expect(afterEntry.position?.stopPrice).toBeCloseTo(icePx + TAPE_ICE_BOUNCE_POINT, 6);

    const done = advanceReplayStrategyEngine(engine, t0 + 6_000);
    expect(done.position).toBeNull();
    expect(done.closedTrades).toHaveLength(1);
    expect(done.closedTrades[0]?.exitReason).toBe('TP');
    expect((done.closedTrades[0]?.pnl ?? 0) > 0).toBe(true);
  });

  it('стоп при пробое айсберга', () => {
    const t0 = Date.parse('2026-10-27T11:00:00.000Z');
    const icePx = 12.05;
    const stopPx = icePx - TAPE_ICE_BOUNCE_POINT;
    const prints: ReplayStrategyPrint[] = [
      { time: t0, price: icePx, volume: TAPE_ICE_BOUNCE_MIN_VOLUME, side: 'sell' },
      {
        time: t0 + 500,
        price: icePx + TAPE_ICE_BOUNCE_POINT,
        volume: 10,
        side: 'buy',
      },
      // явно ниже стопа (не на границе float)
      {
        time: t0 + 1_500,
        price: stopPx - TAPE_ICE_BOUNCE_POINT,
        volume: 10,
        side: 'sell',
      },
    ];
    const engine = createReplayStrategyEngine(prints, 'tapeIceBounce', 'CNYRUB_TOM');
    const afterEntry = advanceReplayStrategyEngine(engine, t0 + 800);
    expect(afterEntry.position?.side).toBe('long');
    expect(afterEntry.position?.stopPrice).toBeCloseTo(stopPx, 6);

    const done = advanceReplayStrategyEngine(engine, t0 + 2_000);
    expect(done.position).toBeNull();
    expect(done.closedTrades[0]?.exitReason).toBe('SL');
    const fillPx = tapeIceBounceStopFillPrice('long', stopPx);
    expect(done.closedTrades[0]?.exitPrice).toBeCloseTo(fillPx, 6);
    // entry ice+1 → stop ice−1 (−2п) − slip 2п − taker
    const feePx = tapeIceBounceTakerFeePrice(fillPx);
    const expectedPnl =
      fillPx -
      (icePx + TAPE_ICE_BOUNCE_POINT) -
      feePx;
    expect(done.closedTrades[0]?.pnl).toBeCloseTo(expectedPnl, 6);
    expect(fillPx).toBeCloseTo(
      stopPx - TAPE_ICE_BOUNCE_STOP_SLIPPAGE_POINTS * TAPE_ICE_BOUNCE_POINT,
      6,
    );
  });

  it('отменяет pending, если айс проели до входа', () => {
    const t0 = Date.parse('2026-10-27T12:00:00.000Z');
    const icePx = 12.08;
    const prints: ReplayStrategyPrint[] = [
      { time: t0, price: icePx, volume: TAPE_ICE_BOUNCE_MIN_VOLUME, side: 'buy' },
      // покупка выше — проедает ask-ice
      { time: t0 + 200, price: icePx + TAPE_ICE_BOUNCE_POINT, volume: 100, side: 'buy' },
      // цена ушла к бывшему entry — входа уже не должно быть
      { time: t0 + 400, price: icePx - TAPE_ICE_BOUNCE_POINT, volume: 50, side: 'sell' },
    ];
    const engine = createReplayStrategyEngine(prints, 'tapeIceBounce', 'CNYRUB_TOM');
    const snap = advanceReplayStrategyEngine(engine, t0 + 1_000);
    expect(snap.position).toBeNull();
    expect(snap.closedTrades).toHaveLength(0);
    expect(snap.phase).toBe('idle');
  });
});
