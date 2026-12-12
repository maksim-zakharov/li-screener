// @ts-nocheck
import Decimal from 'decimal.js';
import { OrderType, Side } from '../../assets/charting_library';
import { normalizeFsrBareTicker } from '../../trade/fsr-trade/fsr-broker-symbol';
import {
  buildFsrAggregateOrderId,
  fsrOrderPriceKey,
} from '../../trade/fsr-trade/fsr-order-aggregate';
import type { FsrOrderDto } from '../../trade/fsr-trade/fsr-trade.types';
import type { ScalpingOrderbookWorkingOrderMarker } from '../Scalping/scalping-orderbook-draw';
import { moexScalpingPositionMatchesSymbol } from './moex-scalping-positions';

/** Черновик группы заявок на одной цене/стороне/типе. */
interface WorkingOrderAggregateGroup {
  /** Цена */
  price: number;
  /** Сумма лотов */
  qty: number;
  /** Сторона */
  side: 'buy' | 'sell';
  /** limit | stop */
  kind: 'limit' | 'stop';
  /** Сырые orderId */
  memberIds: string[];
}

/**
 * FSR-заявка → маркер рельса стакана (limit и stop).
 */
export function mapFsrOrderToWorkingMarker(
  row: FsrOrderDto,
  watchSymbol: string,
): ScalpingOrderbookWorkingOrderMarker | null {
  const bare = normalizeFsrBareTicker(row.ticker);
  if (!bare || !moexScalpingPositionMatchesSymbol(bare, watchSymbol)) {
    return null;
  }
  const qty = Math.abs(Number(row.qty));
  const price = Number(row.price);
  if (!(qty > 0) || !(price > 0)) return null;
  const id = String(row.orderId ?? '').trim();
  if (!id) return null;
  return {
    id,
    price,
    qty,
    side: String(row.side).toLowerCase() === 'sell' ? 'sell' : 'buy',
  };
}

/**
 * Список FSR-заявок → маркеры стакана по тикеру.
 * Несколько limit/stop на одной цене+стороне схлопываются в один объём.
 */
export function mapFsrOrdersToWorkingMarkers(
  orders: readonly FsrOrderDto[],
  watchSymbol: string,
): ScalpingOrderbookWorkingOrderMarker[] {
  const bareWatch = normalizeFsrBareTicker(watchSymbol) || watchSymbol;
  const groups = new Map<string, WorkingOrderAggregateGroup>();

  for (const row of orders) {
    const bare = normalizeFsrBareTicker(row.ticker);
    if (!bare || !moexScalpingPositionMatchesSymbol(bare, watchSymbol)) {
      continue;
    }
    const qty = Math.abs(Number(row.qty));
    const price = Number(row.price);
    if (!(qty > 0) || !(price > 0)) continue;
    const id = String(row.orderId ?? '').trim();
    if (!id) continue;
    const side: 'buy' | 'sell' =
      String(row.side).toLowerCase() === 'sell' ? 'sell' : 'buy';
    const kind: 'limit' | 'stop' =
      String(row.kind ?? 'limit').trim().toLowerCase() === 'stop' ? 'stop' : 'limit';
    const key = `${side}|${fsrOrderPriceKey(price)}|${kind}`;
    const existing = groups.get(key);
    if (existing) {
      existing.qty += qty;
      existing.memberIds.push(id);
      continue;
    }
    groups.set(key, {
      price,
      qty,
      side,
      kind,
      memberIds: [id],
    });
  }

  const out: ScalpingOrderbookWorkingOrderMarker[] = [];
  for (const group of groups.values()) {
    const aggregateId = buildFsrAggregateOrderId({
      symbol: bareWatch,
      side: group.side === 'sell' ? Side.Sell : Side.Buy,
      price: group.price,
      type: group.kind === 'stop' ? OrderType.Stop : OrderType.Limit,
    });
    out.push({
      id: aggregateId,
      price: group.price,
      qty: group.qty,
      side: group.side,
      memberIds: group.memberIds,
    });
  }
  return out;
}

/**
 * Сырые orderId для отмены маркера (агрегат → все участники).
 */
export function resolveWorkingOrderCancelIds(
  order: ScalpingOrderbookWorkingOrderMarker,
): string[] {
  if (order.memberIds && order.memberIds.length > 0) {
    return [...order.memberIds];
  }
  const id = String(order.id ?? '').trim();
  return id ? [id] : [];
}

/**
 * Цена/тик → Decimal без бинарного шума Number (строка из shortest round-trip).
 */
function moexPriceToDecimal(value: number): Decimal {
  return new Decimal(String(value));
}

/**
 * Округление цены вниз к шагу (tick) через decimal.js.
 */
export function floorMoexOrderbookPriceToTick(price: number, tick: number | null | undefined): number {
  if (!(Number.isFinite(price) && price > 0)) return 0;
  if (!(tick != null && Number.isFinite(tick) && tick > 0)) return price;
  const t = moexPriceToDecimal(tick);
  const p = moexPriceToDecimal(price);
  const steps = p.div(t).toDecimalPlaces(0, Decimal.ROUND_FLOOR);
  return steps.mul(t).toNumber();
}

/**
 * Округление цены к ближайшему шагу (tick) через decimal.js.
 * Для клика по строке лестницы — сохраняет отображаемую цену.
 */
export function roundMoexOrderbookPriceToTick(price: number, tick: number | null | undefined): number {
  if (!(Number.isFinite(price) && price > 0)) return 0;
  if (!(tick != null && Number.isFinite(tick) && tick > 0)) return price;
  const t = moexPriceToDecimal(tick);
  const p = moexPriceToDecimal(price);
  const steps = p.div(t).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return steps.mul(t).toNumber();
}

/**
 * Число знаков после запятой у шага цены.
 */
export function countMoexPriceTickDecimals(tick: number): number {
  if (!(Number.isFinite(tick) && tick > 0)) return 0;
  if (tick >= 1) return 0;
  return Math.max(0, moexPriceToDecimal(tick).decimalPlaces());
}
