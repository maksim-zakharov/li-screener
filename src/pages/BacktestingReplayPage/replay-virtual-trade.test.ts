import type { ScalpingOrderbookTrade } from '../Scalping/scalping-orderbook-types';
import {
  cancelReplayVirtualLimitOrder,
  clearReplayVirtualTradePlacements,
  createReplayVirtualTradeEngine,
  flattenReplayVirtualSession,
  isReplayVirtualDrawdownBreached,
  moveReplayVirtualLimitOrder,
  placeReplayVirtualOrder,
  rebuildReplayVirtualTradeSnapshot,
  resolveReplayVirtualClickAction,
  resolveReplayVirtualPositionPnlBand,
  replayVirtualDayPnlRub,
  replayVirtualPnlToPointsAndRub,
  replayVirtualUnrealizedPnl,
  REPLAY_VIRTUAL_DRAWDOWN_RUB,
} from './replay-virtual-trade';

describe('resolveReplayVirtualClickAction', () => {
  it('бид: ЛКМ лимит buy, ПКМ рынок sell', () => {
    expect(resolveReplayVirtualClickAction('bid', 'left')).toEqual({
      orderSide: 'buy',
      kind: 'limit',
    });
    expect(resolveReplayVirtualClickAction('bid', 'right')).toEqual({
      orderSide: 'sell',
      kind: 'market',
    });
  });

  it('аск: ЛКМ рынок buy, ПКМ лимит sell', () => {
    expect(resolveReplayVirtualClickAction('ask', 'left')).toEqual({
      orderSide: 'buy',
      kind: 'market',
    });
    expect(resolveReplayVirtualClickAction('ask', 'right')).toEqual({
      orderSide: 'sell',
      kind: 'limit',
    });
  });

  it('пусто: ЛКМ/ПКМ лимитки', () => {
    expect(resolveReplayVirtualClickAction('empty', 'left')).toEqual({
      orderSide: 'buy',
      kind: 'limit',
    });
    expect(resolveReplayVirtualClickAction('empty', 'right')).toEqual({
      orderSide: 'sell',
      kind: 'limit',
    });
  });
});

describe('ReplayVirtualTradeEngine', () => {
  const trades: ScalpingOrderbookTrade[] = [
    { timeMs: 1_000, price: 10.02, qty: 50, quoteQty: 0, side: 'sell' },
    { timeMs: 2_000, price: 10.0, qty: 100, quoteQty: 0, side: 'sell' },
    { timeMs: 3_000, price: 10.05, qty: 80, quoteQty: 0, side: 'buy' },
  ];

  it('рыночная покупка сразу открывает long', () => {
    const engine = createReplayVirtualTradeEngine(trades);
    const snap = placeReplayVirtualOrder(engine, {
      atMs: 500,
      side: 'buy',
      kind: 'market',
      price: 10.01,
      qty: 100,
    });
    expect(snap.position).toEqual({ qty: 100, avgPrice: 10.01 });
    expect(snap.workingOrders).toHaveLength(0);
    expect(snap.fills).toHaveLength(1);
  });

  it('лимитка buy исполняется при принте ≤ цены', () => {
    const engine = createReplayVirtualTradeEngine(trades);
    placeReplayVirtualOrder(engine, {
      atMs: 500,
      side: 'buy',
      kind: 'limit',
      price: 10.0,
      qty: 100,
    });
    const before = rebuildReplayVirtualTradeSnapshot(engine, 1_500);
    expect(before.workingOrders).toHaveLength(1);
    expect(before.position).toBeNull();

    const after = rebuildReplayVirtualTradeSnapshot(engine, 2_500);
    expect(after.workingOrders).toHaveLength(0);
    expect(after.position).toEqual({ qty: 100, avgPrice: 10.0 });
  });

  it('повторный клик по той же лимитке суммирует объём', () => {
    const engine = createReplayVirtualTradeEngine(trades);
    placeReplayVirtualOrder(engine, {
      atMs: 500,
      side: 'buy',
      kind: 'limit',
      price: 9.5,
      qty: 50,
    });
    const added = placeReplayVirtualOrder(engine, {
      atMs: 800,
      side: 'buy',
      kind: 'limit',
      price: 9.5,
      qty: 30,
    });
    expect(added.workingOrders).toHaveLength(1);
    expect(added.workingOrders[0]?.qty).toBe(80);
    expect(added.workingOrders[0]?.price).toBe(9.5);
  });

  it('cancelReplayVirtualLimitOrder снимает лимитку по ✕', () => {
    const engine = createReplayVirtualTradeEngine(trades);
    placeReplayVirtualOrder(engine, {
      atMs: 500,
      side: 'sell',
      kind: 'limit',
      price: 10.2,
      qty: 40,
    });
    const snap = cancelReplayVirtualLimitOrder(engine, {
      atMs: 900,
      price: 10.2,
      side: 'sell',
    });
    expect(snap.workingOrders).toHaveLength(0);
  });

  it('moveReplayVirtualLimitOrder меняет цену лимитки', () => {
    const engine = createReplayVirtualTradeEngine(trades);
    placeReplayVirtualOrder(engine, {
      atMs: 500,
      side: 'buy',
      kind: 'limit',
      price: 9.5,
      qty: 25,
    });
    const before = rebuildReplayVirtualTradeSnapshot(engine, 900);
    const orderId = before.workingOrders[0]?.id;
    expect(orderId).toBeTruthy();
    const snap = moveReplayVirtualLimitOrder(engine, {
      atMs: 900,
      orderId: orderId!,
      price: 9.7,
    });
    expect(snap.workingOrders).toHaveLength(1);
    expect(snap.workingOrders[0]?.price).toBe(9.7);
    expect(snap.workingOrders[0]?.qty).toBe(25);
    expect(snap.workingOrders[0]?.side).toBe('buy');
  });

  it('закрытие long считает realized PnL', () => {
    const engine = createReplayVirtualTradeEngine([]);
    placeReplayVirtualOrder(engine, {
      atMs: 100,
      side: 'buy',
      kind: 'market',
      price: 10,
      qty: 100,
    });
    const snap = placeReplayVirtualOrder(engine, {
      atMs: 200,
      side: 'sell',
      kind: 'market',
      price: 10.5,
      qty: 100,
    });
    expect(snap.position).toBeNull();
    expect(snap.realizedPnl).toBeCloseTo(50, 6);
  });

  it('PnL band и unrealized', () => {
    const pos = { qty: 100, avgPrice: 10 };
    const band = resolveReplayVirtualPositionPnlBand(pos, 10.2);
    expect(band).toEqual({ lowPrice: 10, highPrice: 10.2, tone: 'profit' });
    expect(replayVirtualUnrealizedPnl(pos, 10.2)).toBeCloseTo(20, 6);
  });

  it('SI: Σ(Δцены×лоты) → рубли 1:1 (не копейки CNYRUB)', () => {
    const si = { priceStep: 1, stepPrice: 1 };
    // +50 пунктов на 10 лотах = 500 ₽
    expect(replayVirtualPnlToPointsAndRub(50 * 10, si)).toEqual({ points: 500, rub: 500 });
    // дефолт CNYRUB раздул бы до сотен тысяч
    expect(replayVirtualPnlToPointsAndRub(500).rub).toBeGreaterThan(10_000);
  });

  it('isReplayVirtualDrawdownBreached при убытке ≥ просадки', () => {
    expect(isReplayVirtualDrawdownBreached(-REPLAY_VIRTUAL_DRAWDOWN_RUB)).toBe(true);
    expect(isReplayVirtualDrawdownBreached(-REPLAY_VIRTUAL_DRAWDOWN_RUB - 1)).toBe(true);
    expect(isReplayVirtualDrawdownBreached(-REPLAY_VIRTUAL_DRAWDOWN_RUB + 1)).toBe(false);
    expect(isReplayVirtualDrawdownBreached(100)).toBe(false);
  });

  it('flattenReplayVirtualSession снимает лимитки и закрывает позицию', () => {
    const engine = createReplayVirtualTradeEngine([]);
    placeReplayVirtualOrder(engine, {
      atMs: 100,
      side: 'buy',
      kind: 'market',
      price: 10,
      qty: 100,
    });
    placeReplayVirtualOrder(engine, {
      atMs: 150,
      side: 'buy',
      kind: 'limit',
      price: 9.5,
      qty: 50,
    });
    const flat = flattenReplayVirtualSession(engine, { atMs: 200, markPrice: 9.9 });
    expect(flat.workingOrders).toHaveLength(0);
    expect(flat.position).toBeNull();
    expect(flat.fills.length).toBeGreaterThanOrEqual(2);
  });

  it('clearReplayVirtualTradePlacements обнуляет сессию', () => {
    const engine = createReplayVirtualTradeEngine([]);
    placeReplayVirtualOrder(engine, {
      atMs: 100,
      side: 'buy',
      kind: 'market',
      price: 10,
      qty: 10,
    });
    clearReplayVirtualTradePlacements(engine);
    const snap = rebuildReplayVirtualTradeSnapshot(engine, 200);
    expect(snap.fills).toHaveLength(0);
    expect(snap.position).toBeNull();
    expect(replayVirtualDayPnlRub(snap, 10)).toBe(0);
  });
});
