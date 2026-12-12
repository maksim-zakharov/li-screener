// @ts-nocheck
import type { ScalpingOrderbookLadderSide } from '../Scalping/scalping-orderbook-draw';
import type { ScalpingOrderbookTrade } from '../Scalping/scalping-orderbook-types';
import type { ReplayTimelineEvent } from './replay-api';
import { mapReplayTradeToScalping, replayEventTimeMs } from './replay-map';
import {
  resolveReplayPnlScale,
  type ReplayMoexPnlScale,
} from './replay-strategy-engine';

/** Сторона ордера. */
export type ReplayVirtualOrderSide = 'buy' | 'sell';

/** Тип исполнения. */
export type ReplayVirtualOrderKind = 'limit' | 'market';

/** Кнопка мыши на стакане. */
export type ReplayVirtualClickButton = 'left' | 'right';

/** Действие по клику на ячейку цены. */
export interface ReplayVirtualClickAction {
  /** Купить / продать */
  orderSide: ReplayVirtualOrderSide;
  /** Лимит / рынок */
  kind: ReplayVirtualOrderKind;
}

/**
 * Маппинг клика по стороне стакана → действие.
 * Бид: ЛКМ лимит buy, ПКМ рынок sell.
 * Аск: ЛКМ рынок buy, ПКМ лимит sell.
 * Пусто (спред): ЛКМ лимит buy, ПКМ лимит sell.
 */
export function resolveReplayVirtualClickAction(
  side: ScalpingOrderbookLadderSide,
  button: ReplayVirtualClickButton,
): ReplayVirtualClickAction {
  if (side === 'bid') {
    return button === 'left'
      ? { orderSide: 'buy', kind: 'limit' }
      : { orderSide: 'sell', kind: 'market' };
  }
  if (side === 'ask') {
    return button === 'left'
      ? { orderSide: 'buy', kind: 'market' }
      : { orderSide: 'sell', kind: 'limit' };
  }
  return button === 'left'
    ? { orderSide: 'buy', kind: 'limit' }
    : { orderSide: 'sell', kind: 'limit' };
}

/** Размещение (клик пользователя на playhead). */
export interface ReplayVirtualPlacement {
  /** id */
  id: string;
  /** Время playhead при клике, ms */
  atMs: number;
  /** Сторона */
  side: ReplayVirtualOrderSide;
  /** Лимит / рынок */
  kind: ReplayVirtualOrderKind;
  /** Цена (лимит или цена клика для рынка) */
  price: number;
  /** Объём, лоты */
  qty: number;
}

/** Рабочая лимитка. */
export interface ReplayVirtualWorkingOrder {
  /** id размещения */
  id: string;
  /** Сторона */
  side: ReplayVirtualOrderSide;
  /** Цена */
  price: number;
  /** Остаток лотов */
  qty: number;
  /** Время постановки */
  atMs: number;
}

/** Исполнение. */
export interface ReplayVirtualFill {
  /** id */
  id: string;
  /** id размещения */
  placementId: string;
  /** Сторона */
  side: ReplayVirtualOrderSide;
  /** Лимит / рынок */
  kind: ReplayVirtualOrderKind;
  /** Цена исполнения */
  price: number;
  /** Объём */
  qty: number;
  /** Время */
  timeMs: number;
}

/** Открытая позиция (нетто). */
export interface ReplayVirtualPosition {
  /** Знак: >0 long, <0 short */
  qty: number;
  /** Средняя цена входа */
  avgPrice: number;
}

/** Снимок для UI. */
export interface ReplayVirtualTradeSnapshot {
  /** Рабочие лимитки */
  workingOrders: readonly ReplayVirtualWorkingOrder[];
  /** Позиция или null */
  position: ReplayVirtualPosition | null;
  /** Реализованный PnL в Δцены × лоты */
  realizedPnl: number;
  /** Исполнения до playhead */
  fills: readonly ReplayVirtualFill[];
}

/** Состояние движка. */
export interface ReplayVirtualTradeEngine {
  /** История кликов */
  placements: ReplayVirtualPlacement[];
  /** Сделки дня (хронологически); обновляется при догрузке */
  trades: ScalpingOrderbookTrade[];
}

let placementSeq = 0;

/**
 * Собирает сделки дня для виртуальной торговли.
 */
export function collectReplayVirtualTrades(
  events: readonly ReplayTimelineEvent[],
): ScalpingOrderbookTrade[] {
  const out: ScalpingOrderbookTrade[] = [];
  for (const event of events) {
    if (event.kind !== 'trade' || !event.trade) continue;
    const timeMs = replayEventTimeMs(event);
    if (!(timeMs > 0)) continue;
    const trade = mapReplayTradeToScalping(event.trade, timeMs);
    if (!(trade.price > 0) || !(trade.qty > 0)) continue;
    out.push(trade);
  }
  return out;
}

/**
 * Создаёт пустой движок виртуальной торговли.
 */
export function createReplayVirtualTradeEngine(
  trades: readonly ScalpingOrderbookTrade[] = [],
): ReplayVirtualTradeEngine {
  return { placements: [], trades: [...trades] };
}

/**
 * Пустой снимок.
 */
export function emptyReplayVirtualTradeSnapshot(): ReplayVirtualTradeSnapshot {
  return {
    workingOrders: [],
    position: null,
    realizedPnl: 0,
    fills: [],
  };
}

/**
 * Снимает рабочую лимитку по цене и стороне (клик ✕).
 */
export function cancelReplayVirtualLimitOrder(
  engine: ReplayVirtualTradeEngine,
  opts: {
    /** Playhead */
    atMs: number;
    /** Цена */
    price: number;
    /** Сторона */
    side: ReplayVirtualOrderSide;
  },
): ReplayVirtualTradeSnapshot {
  const { atMs, price, side } = opts;
  const before = rebuildReplayVirtualTradeSnapshot(engine, atMs);
  const working = before.workingOrders.find(
    (o) => o.side === side && Math.abs(o.price - price) < 1e-12,
  );
  if (!working) return before;
  engine.placements = engine.placements.filter((p) => p.id !== working.id);
  return rebuildReplayVirtualTradeSnapshot(engine, atMs);
}

/**
 * Переносит рабочую лимитку на новую цену (drag бейджа на графике).
 */
export function moveReplayVirtualLimitOrder(
  engine: ReplayVirtualTradeEngine,
  opts: {
    /** Playhead */
    atMs: number;
    /** id рабочей заявки */
    orderId: string;
    /** Новая цена */
    price: number;
  },
): ReplayVirtualTradeSnapshot {
  const { atMs, orderId, price } = opts;
  const before = rebuildReplayVirtualTradeSnapshot(engine, atMs);
  if (!(price > 0) || !orderId) return before;
  const working = before.workingOrders.find((order) => order.id === orderId);
  if (!working) return before;
  if (Math.abs(working.price - price) < 1e-12) return before;
  const placement = engine.placements.find(
    (item) => item.id === orderId && item.kind === 'limit',
  );
  if (!placement) return before;
  placement.price = price;
  return rebuildReplayVirtualTradeSnapshot(engine, atMs);
}

/**
 * Добавляет размещение (клик).
 * Повторный лимит на той же цене+стороне суммирует объём; снятие — только через ✕.
 */
export function placeReplayVirtualOrder(
  engine: ReplayVirtualTradeEngine,
  opts: {
    /** Playhead */
    atMs: number;
    /** Сторона */
    side: ReplayVirtualOrderSide;
    /** Тип */
    kind: ReplayVirtualOrderKind;
    /** Цена */
    price: number;
    /** Объём */
    qty: number;
  },
): ReplayVirtualTradeSnapshot {
  const { atMs, side, kind, price, qty } = opts;
  if (!(price > 0) || !(qty > 0) || !Number.isFinite(atMs)) {
    return rebuildReplayVirtualTradeSnapshot(engine, atMs);
  }

  if (kind === 'limit') {
    const before = rebuildReplayVirtualTradeSnapshot(engine, atMs);
    const existingWorking = before.workingOrders.find(
      (order) => order.side === side && Math.abs(order.price - price) < 1e-12,
    );
    if (existingWorking) {
      const placement = engine.placements.find((item) => item.id === existingWorking.id);
      if (placement) {
        placement.qty += qty;
        return rebuildReplayVirtualTradeSnapshot(engine, atMs);
      }
    }
  }

  placementSeq += 1;
  engine.placements.push({
    id: `vt-${placementSeq}`,
    atMs,
    side,
    kind,
    price,
    qty,
  });
  return rebuildReplayVirtualTradeSnapshot(engine, atMs);
}

/**
 * Пересчитывает снимок на playhead (seek / тик).
 */
export function rebuildReplayVirtualTradeSnapshot(
  engine: ReplayVirtualTradeEngine,
  playheadMs: number,
): ReplayVirtualTradeSnapshot {
  const placements = engine.placements
    .filter((p) => p.atMs <= playheadMs)
    .slice()
    .sort((a, b) => a.atMs - b.atMs || a.id.localeCompare(b.id));

  let position: ReplayVirtualPosition | null = null;
  let realizedPnl = 0;
  const fills: ReplayVirtualFill[] = [];
  const working = new Map<string, ReplayVirtualWorkingOrder>();

  let tradeIdx = 0;
  const trades = engine.trades;

  const applyFill = (
    side: ReplayVirtualOrderSide,
    kind: ReplayVirtualOrderKind,
    price: number,
    qty: number,
    timeMs: number,
    placementId: string,
  ) => {
    if (!(qty > 0) || !(price > 0)) return;
    fills.push({
      id: `${placementId}-f${fills.length + 1}`,
      placementId,
      side,
      kind,
      price,
      qty,
      timeMs,
    });
    const signed = side === 'buy' ? qty : -qty;
    if (!position || position.qty === 0) {
      position = { qty: signed, avgPrice: price };
      return;
    }
    const sameDir = Math.sign(position.qty) === Math.sign(signed);
    if (sameDir) {
      const newQty = position.qty + signed;
      const absOld = Math.abs(position.qty);
      const absAdd = Math.abs(signed);
      position = {
        qty: newQty,
        avgPrice: (position.avgPrice * absOld + price * absAdd) / (absOld + absAdd),
      };
      return;
    }
    const closeQty = Math.min(Math.abs(position.qty), Math.abs(signed));
    const dir = Math.sign(position.qty);
    // long: sell → pnl = (exit - avg) * qty; short: buy → pnl = (avg - exit) * qty
    const pnlPerLot = dir > 0 ? price - position.avgPrice : position.avgPrice - price;
    realizedPnl += pnlPerLot * closeQty;
    const remain = position.qty + signed;
    if (Math.abs(remain) < 1e-12) {
      position = null;
    } else if (Math.sign(remain) === dir) {
      position = { qty: remain, avgPrice: position.avgPrice };
    } else {
      position = { qty: remain, avgPrice: price };
    }
  };

  const advanceTradesTo = (untilMs: number) => {
    while (tradeIdx < trades.length) {
      const t = trades[tradeIdx];
      if (!t || t.timeMs > untilMs) break;
      tradeIdx += 1;
      if (!(t.price > 0) || !(t.qty > 0)) continue;
      // Fill working limits against this print
      const toRemove: string[] = [];
      for (const [id, order] of working) {
        const hit =
          order.side === 'buy'
            ? t.price <= order.price + 1e-12
            : t.price >= order.price - 1e-12;
        if (!hit) continue;
        const fillQty = Math.min(order.qty, t.qty);
        applyFill(order.side, 'limit', order.price, fillQty, t.timeMs, id);
        const left = order.qty - fillQty;
        if (left > 1e-12) {
          working.set(id, { ...order, qty: left });
        } else {
          toRemove.push(id);
        }
      }
      for (const id of toRemove) working.delete(id);
    }
  };

  for (const p of placements) {
    advanceTradesTo(p.atMs);
    if (p.kind === 'market') {
      applyFill(p.side, 'market', p.price, p.qty, p.atMs, p.id);
      continue;
    }
    // limit: снятие только через cancelReplayVirtualLimitOrder; суммирование — в place
    working.set(p.id, {
      id: p.id,
      side: p.side,
      price: p.price,
      qty: p.qty,
      atMs: p.atMs,
    });
  }
  advanceTradesTo(playheadMs);

  const workingOrders = [...working.values()].sort(
    (a, b) => b.price - a.price || a.atMs - b.atMs,
  );

  return {
    workingOrders,
    position,
    realizedPnl,
    fills,
  };
}

/**
 * Диапазон PnL для подсветки лестницы (avg ↔ mark).
 */
export function resolveReplayVirtualPositionPnlBand(
  position: ReplayVirtualPosition | null,
  markPrice: number | null | undefined,
): { lowPrice: number; highPrice: number; tone: 'profit' | 'loss' } | null {
  if (!position || !(position.qty !== 0) || !(position.avgPrice > 0)) return null;
  if (markPrice == null || !(markPrice > 0)) return null;
  const lowPrice = Math.min(position.avgPrice, markPrice);
  const highPrice = Math.max(position.avgPrice, markPrice);
  const unrealized =
    position.qty > 0
      ? markPrice - position.avgPrice
      : position.avgPrice - markPrice;
  return {
    lowPrice,
    highPrice,
    tone: unrealized >= 0 ? 'profit' : 'loss',
  };
}

/**
 * Нереализованный PnL как Σ(Δцены × лоты).
 */
export function replayVirtualUnrealizedPnl(
  position: ReplayVirtualPosition | null,
  markPrice: number | null | undefined,
): number {
  if (!position || markPrice == null || !(markPrice > 0)) return 0;
  const perLot =
    position.qty > 0 ? markPrice - position.avgPrice : position.avgPrice - markPrice;
  return perLot * Math.abs(position.qty);
}

/**
 * Σ(Δцены × лоты) → пункты (лот-взвешенные) и рубли по масштабу инструмента.
 * Дефолт — CNYRUB: 1п = 0.0005, на 1 лоте 1п = 0.5 ₽.
 * SI: 1п = 1, stepPrice = 1 ₽/лот.
 */
export function replayVirtualPnlToPointsAndRub(
  priceLotsProduct: number,
  scale?: ReplayMoexPnlScale | null,
): {
  points: number;
  rub: number;
} {
  if (!Number.isFinite(priceLotsProduct)) return { points: 0, rub: 0 };
  const { priceStep, stepPrice } = resolveReplayPnlScale(scale);
  const points = priceLotsProduct / priceStep;
  const rub = points * stepPrice;
  return { points, rub };
}

/**
 * Best bid / ask из книги (для mark).
 */
export function resolveReplayVirtualMarkPrice(
  book: { bids: readonly { price: number }[]; asks: readonly { price: number }[] } | null,
): number | null {
  if (!book) return null;
  const bid = book.bids[0]?.price;
  const ask = book.asks[0]?.price;
  if (bid != null && bid > 0 && ask != null && ask > 0) return (bid + ask) / 2;
  if (bid != null && bid > 0) return bid;
  if (ask != null && ask > 0) return ask;
  return null;
}

/** Лимит просадки за день, ₽. */
export const REPLAY_VIRTUAL_DRAWDOWN_RUB = 5000;

/**
 * PnL за день в рублях (реализ. + нереализ.).
 */
export function replayVirtualDayPnlRub(
  snapshot: ReplayVirtualTradeSnapshot,
  markPrice: number | null | undefined,
  scale?: ReplayMoexPnlScale | null,
): number {
  const unreal = replayVirtualUnrealizedPnl(snapshot.position, markPrice);
  return replayVirtualPnlToPointsAndRub(snapshot.realizedPnl + unreal, scale).rub;
}

/**
 * Профит за сегодня упал ниже −просадки.
 */
export function isReplayVirtualDrawdownBreached(
  dayPnlRub: number,
  limitRub: number = REPLAY_VIRTUAL_DRAWDOWN_RUB,
): boolean {
  const limit = Math.abs(limitRub);
  return Number.isFinite(dayPnlRub) && dayPnlRub <= -limit;
}

/**
 * Снимает все рабочие лимитки и закрывает позицию маркетом (автостоп по просадке).
 */
export function flattenReplayVirtualSession(
  engine: ReplayVirtualTradeEngine,
  opts: {
    /** Playhead */
    atMs: number;
    /** Цена закрытия */
    markPrice: number;
  },
): ReplayVirtualTradeSnapshot {
  const { atMs, markPrice } = opts;
  const before = rebuildReplayVirtualTradeSnapshot(engine, atMs);
  const workingIds = new Set(before.workingOrders.map((order) => order.id));
  if (workingIds.size > 0) {
    engine.placements = engine.placements.filter((placement) => !workingIds.has(placement.id));
  }

  const mid = rebuildReplayVirtualTradeSnapshot(engine, atMs);
  const pos = mid.position;
  if (pos && pos.qty !== 0) {
    const price = markPrice > 0 ? markPrice : pos.avgPrice;
    if (price > 0) {
      placeReplayVirtualOrder(engine, {
        atMs,
        side: pos.qty > 0 ? 'sell' : 'buy',
        kind: 'market',
        price,
        qty: Math.abs(pos.qty),
      });
    }
  }
  return rebuildReplayVirtualTradeSnapshot(engine, atMs);
}

/**
 * Сброс сессии виртуальной торговли (кнопка «обновить»).
 */
export function clearReplayVirtualTradePlacements(engine: ReplayVirtualTradeEngine): void {
  engine.placements = [];
}
