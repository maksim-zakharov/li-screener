import { describe, expect, it } from 'vitest';
import {
  advanceReplayStrategyEngine,
  createReplayStrategyEngine,
  type ReplayStrategyPrint,
} from './replay-strategy-engine';
import {
  IMBALANCE_CANDLE_SEC,
  IMBALANCE_MAX_RR,
  IMBALANCE_MIN_LOTS,
  calcImbalanceRr,
  calcImbalanceStopTp,
  createImbalanceState,
  nearestImbalanceRoundTp,
  onImbalanceCandleClosed,
  armImbalancePending,
  updateImbalanceCandle,
  mapImbalanceZonesToBoxes,
} from './replay-strategy-imbalance';

const T0 = Date.parse('2026-10-06T12:00:00.000Z');

/**
 * Buy-удар → импульс → следующая свеча закрывается выше high → long.
 */
function buildLongBreakoutPrints(): ReplayStrategyPrint[] {
  const out: ReplayStrategyPrint[] = [];
  out.push({ time: T0 + 100, price: 12.78, volume: 100, side: 'sell' });
  out.push({ time: T0 + 200, price: 12.785, volume: IMBALANCE_MIN_LOTS, side: 'buy' });
  // закрытие импульса
  out.push({ time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 50, price: 12.783, volume: 40, side: 'buy' });
  // breakout свеча: close выше 12.785
  out.push({
    time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 2000,
    price: 12.786,
    volume: 40,
    side: 'buy',
  });
  out.push({
    time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 4500,
    price: 12.787,
    volume: 40,
    side: 'buy',
  });
  const after = T0 + 2 * IMBALANCE_CANDLE_SEC * 1000;
  out.push({ time: after + 50, price: 12.787, volume: 20, side: 'buy' });
  for (let i = 1; i <= 40; i += 1) {
    out.push({
      time: after + 100 + i * 200,
      price: 12.787 + i * 0.0005,
      volume: 20,
      side: 'buy',
    });
  }
  return out;
}

/**
 * Long-вход без рампы к TP — для тестов trail / FLIP в открытой позиции.
 */
function buildLongEntryFlatPrints(): ReplayStrategyPrint[] {
  const out: ReplayStrategyPrint[] = [];
  out.push({ time: T0 + 100, price: 12.78, volume: 100, side: 'sell' });
  out.push({ time: T0 + 200, price: 12.785, volume: IMBALANCE_MIN_LOTS, side: 'buy' });
  out.push({ time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 50, price: 12.783, volume: 40, side: 'buy' });
  out.push({
    time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 2000,
    price: 12.786,
    volume: 40,
    side: 'buy',
  });
  out.push({
    time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 4500,
    price: 12.787,
    volume: 40,
    side: 'buy',
  });
  // держим цену ниже TP 12.80
  const after = T0 + 2 * IMBALANCE_CANDLE_SEC * 1000;
  out.push({ time: after + 50, price: 12.787, volume: 20, side: 'buy' });
  out.push({ time: after + 2_000, price: 12.788, volume: 20, side: 'buy' });
  out.push({ time: after + 4_000, price: 12.7875, volume: 20, side: 'sell' });
  return out;
}

/**
 * Свеча расширяет high, но close внутри — зона растёт, входа нет.
 */
function buildExpandNoBreakPrints(): ReplayStrategyPrint[] {
  const out: ReplayStrategyPrint[] = [];
  out.push({ time: T0 + 100, price: 12.78, volume: 100, side: 'sell' });
  out.push({ time: T0 + 200, price: 12.785, volume: IMBALANCE_MIN_LOTS, side: 'buy' });
  out.push({ time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 50, price: 12.783, volume: 40, side: 'buy' });
  // wick выше high, close внутри
  out.push({
    time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 1000,
    price: 12.788,
    volume: 40,
    side: 'buy',
  });
  out.push({
    time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 4000,
    price: 12.784,
    volume: 40,
    side: 'sell',
  });
  // ещё внутри расширенной зоны
  const bar2 = T0 + 2 * IMBALANCE_CANDLE_SEC * 1000;
  out.push({ time: bar2 + 100, price: 12.786, volume: 30, side: 'buy' });
  out.push({ time: bar2 + 4000, price: 12.785, volume: 30, side: 'sell' });
  return out;
}

describe('replay-strategy-imbalance', () => {
  it('тейк на ближайший круглый уровень 0.05', () => {
    expect(nearestImbalanceRoundTp('buy', 12.01)).toBeCloseTo(12.05, 10);
    expect(nearestImbalanceRoundTp('buy', 12.05)).toBeCloseTo(12.1, 10);
    expect(nearestImbalanceRoundTp('sell', 12.01)).toBeCloseTo(12.0, 10);
    expect(nearestImbalanceRoundTp('sell', 12.05)).toBeCloseTo(12.0, 10);

    const levels = calcImbalanceStopTp('buy', 12.787, 12.78, 12.785);
    expect(levels).not.toBeNull();
    expect(levels!.stop).toBeCloseTo(12.7785, 6);
    expect(levels!.tp).toBeCloseTo(12.8, 10);
  });

  it('расширяет зону при wick без close снаружи', () => {
    const state = createImbalanceState();
    const impulseSec = Math.floor(T0 / 1000 / IMBALANCE_CANDLE_SEC) * IMBALANCE_CANDLE_SEC;
    updateImbalanceCandle(state, T0 + 100, 12.78);
    updateImbalanceCandle(state, T0 + 200, 12.785);
    armImbalancePending(state, {
      startMs: T0,
      side: 'buy',
      qty: IMBALANCE_MIN_LOTS,
      minPrice: 12.78,
      maxPrice: 12.785,
      count: 1,
      endMs: T0 + 200,
    });
    expect(onImbalanceCandleClosed(state, impulseSec)).toBeNull();

    const next = impulseSec + IMBALANCE_CANDLE_SEC;
    updateImbalanceCandle(state, next * 1000 + 100, 12.788);
    updateImbalanceCandle(state, next * 1000 + 4000, 12.784);
    expect(onImbalanceCandleClosed(state, next)).toBeNull();
    expect(state.pending?.zoneHigh).toBeCloseTo(12.788, 6);
    expect(state.pending?.zoneLow).toBeCloseTo(12.78, 6);
    expect(state.zones[0]?.outcome).toBe('open');
  });

  it('Imbalance открывает LONG после close выше зоны', () => {
    const prints = buildLongBreakoutPrints();
    const engine = createReplayStrategyEngine(prints, 'imbalance');
    const after = advanceReplayStrategyEngine(
      engine,
      T0 + 2 * IMBALANCE_CANDLE_SEC * 1000 + 200,
    );
    expect(after.position).not.toBeNull();
    expect(after.position?.side).toBe('long');
    expect(after.position?.kind).toBe('LONG_IMB');
    expect(after.imbalanceZones.some((z) => z.outcome === 'long')).toBe(true);
    const boxes = mapImbalanceZonesToBoxes(after.imbalanceZones);
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes[0]!.barSec).toBe(IMBALANCE_CANDLE_SEC);

    const done = advanceReplayStrategyEngine(engine, T0 + 30_000);
    expect(done.closedTrades.length).toBeGreaterThanOrEqual(1);
    expect(done.closedTrades[0]?.exitReason).toBe('TP');
  });

  it('Imbalance не входит пока close внутри расширенной зоны', () => {
    const prints = buildExpandNoBreakPrints();
    const engine = createReplayStrategyEngine(prints, 'imbalance');
    const snap = advanceReplayStrategyEngine(engine, T0 + 20_000);
    expect(snap.position).toBeNull();
    expect(snap.imbalanceZones.some((z) => z.outcome === 'open')).toBe(true);
  });

  it('в позиции trail стопа по новому имбалансу по тренду', () => {
    // вход без рампы к TP — иначе позиция закроется до второго удара
    const prints = buildLongEntryFlatPrints();
    const t2 = T0 + 15_000;
    // зона выше первой (low≈12.788) → новый stop > 12.7785; цены < TP 12.80
    prints.push({ time: t2, price: 12.788, volume: 100, side: 'sell' });
    prints.push({ time: t2 + 100, price: 12.792, volume: IMBALANCE_MIN_LOTS, side: 'buy' });
    prints.push({
      time: t2 + IMBALANCE_CANDLE_SEC * 1000 + 50,
      price: 12.791,
      volume: 40,
      side: 'buy',
    });
    prints.push({
      time: t2 + IMBALANCE_CANDLE_SEC * 1000 + 2000,
      price: 12.793,
      volume: 40,
      side: 'buy',
    });
    prints.push({
      time: t2 + IMBALANCE_CANDLE_SEC * 1000 + 4500,
      price: 12.794,
      volume: 40,
      side: 'buy',
    });

    const engine = createReplayStrategyEngine(prints, 'imbalance');
    const afterEntry = advanceReplayStrategyEngine(
      engine,
      T0 + 2 * IMBALANCE_CANDLE_SEC * 1000 + 200,
    );
    expect(afterEntry.position).not.toBeNull();
    const stopBefore = afterEntry.position!.stopPrice;

    const afterTrail = advanceReplayStrategyEngine(
      engine,
      t2 + 2 * IMBALANCE_CANDLE_SEC * 1000 + 200,
    );
    expect(afterTrail.position).not.toBeNull();
    expect(afterTrail.position!.side).toBe('long');
    expect(afterTrail.position!.stopPrice).toBeGreaterThan(stopBefore);
  });

  it('calcImbalanceRr считает reward/risk', () => {
    // risk 10п, reward 80п → RR 8
    expect(calcImbalanceRr('buy', 12.76, 12.755, 12.8)).toBeCloseTo(8, 6);
    expect(IMBALANCE_MAX_RR).toBe(4);
  });

  it('Imbalance RR≤4 не входит при RR выше порога', () => {
    // entry далеко от круглого: TP 12.80 при риске ~10п → RR≫4
    const prints: ReplayStrategyPrint[] = [];
    prints.push({ time: T0 + 100, price: 12.755, volume: 100, side: 'sell' });
    prints.push({ time: T0 + 200, price: 12.76, volume: IMBALANCE_MIN_LOTS, side: 'buy' });
    prints.push({
      time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 50,
      price: 12.758,
      volume: 40,
      side: 'buy',
    });
    prints.push({
      time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 2000,
      price: 12.761,
      volume: 40,
      side: 'buy',
    });
    prints.push({
      time: T0 + IMBALANCE_CANDLE_SEC * 1000 + 4500,
      price: 12.762,
      volume: 40,
      side: 'buy',
    });
    const levels = calcImbalanceStopTp('buy', 12.762, 12.755, 12.76);
    expect(levels).not.toBeNull();
    const rr = calcImbalanceRr('buy', 12.762, levels!.stop, levels!.tp);
    expect(rr).not.toBeNull();
    expect(rr!).toBeGreaterThan(IMBALANCE_MAX_RR);

    const engine = createReplayStrategyEngine(prints, 'imbalanceRr');
    const snap = advanceReplayStrategyEngine(
      engine,
      T0 + 2 * IMBALANCE_CANDLE_SEC * 1000 + 200,
    );
    expect(snap.position).toBeNull();
    expect(snap.closedTrades.length).toBe(0);
  });

  it('Imbalance RR≤4 трейлит стоп и не делает FLIP', () => {
    const prints = buildLongEntryFlatPrints();
    const t2 = T0 + 15_000;
    // sell-удар против long — в RR-пресете игнорируется
    prints.push({ time: t2, price: 12.79, volume: 100, side: 'buy' });
    prints.push({ time: t2 + 100, price: 12.785, volume: IMBALANCE_MIN_LOTS, side: 'sell' });
    prints.push({
      time: t2 + IMBALANCE_CANDLE_SEC * 1000 + 50,
      price: 12.786,
      volume: 40,
      side: 'sell',
    });
    prints.push({
      time: t2 + IMBALANCE_CANDLE_SEC * 1000 + 2000,
      price: 12.7845,
      volume: 40,
      side: 'sell',
    });
    prints.push({
      time: t2 + IMBALANCE_CANDLE_SEC * 1000 + 4500,
      price: 12.784,
      volume: 40,
      side: 'sell',
    });

    const engine = createReplayStrategyEngine(prints, 'imbalanceRr');
    const afterEntry = advanceReplayStrategyEngine(
      engine,
      T0 + 2 * IMBALANCE_CANDLE_SEC * 1000 + 200,
    );
    expect(afterEntry.position?.side).toBe('long');
    const afterOpp = advanceReplayStrategyEngine(
      engine,
      t2 + 2 * IMBALANCE_CANDLE_SEC * 1000 + 200,
    );
    expect(afterOpp.closedTrades.some((t) => t.exitReason === 'FLIP')).toBe(false);
    expect(afterOpp.position?.side).toBe('long');
  });

  it('имбаланс против позиции закрывает FLIP и разворачивает', () => {
    const prints = buildLongEntryFlatPrints();
    const t2 = T0 + 15_000;
    // sell-удар: close ниже зоны, но выше long-стопа (~12.7785), иначе SL раньше FLIP
    prints.push({ time: t2, price: 12.79, volume: 100, side: 'buy' });
    prints.push({ time: t2 + 100, price: 12.785, volume: IMBALANCE_MIN_LOTS, side: 'sell' });
    prints.push({
      time: t2 + IMBALANCE_CANDLE_SEC * 1000 + 50,
      price: 12.786,
      volume: 40,
      side: 'sell',
    });
    prints.push({
      time: t2 + IMBALANCE_CANDLE_SEC * 1000 + 2000,
      price: 12.7845,
      volume: 40,
      side: 'sell',
    });
    prints.push({
      time: t2 + IMBALANCE_CANDLE_SEC * 1000 + 4500,
      price: 12.784,
      volume: 40,
      side: 'sell',
    });

    const engine = createReplayStrategyEngine(prints, 'imbalance');
    advanceReplayStrategyEngine(engine, T0 + 2 * IMBALANCE_CANDLE_SEC * 1000 + 200);
    const afterFlip = advanceReplayStrategyEngine(
      engine,
      t2 + 2 * IMBALANCE_CANDLE_SEC * 1000 + 200,
    );
    expect(afterFlip.closedTrades.some((t) => t.exitReason === 'FLIP')).toBe(true);
    expect(afterFlip.position?.side).toBe('short');
  });
});
