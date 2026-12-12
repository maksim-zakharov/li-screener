// @ts-nocheck
import type { ScalpingOrderbookWorkingOrderMarker } from '../Scalping/scalping-orderbook-draw';
import {
  cassandraOrderBareTicker,
  cassandraOrderMatchesWatchSymbol,
  cassandraSecurityIdToBare,
  normalizeCassandraBareTicker,
} from '../../trade/cassandra-trade/cassandra-broker-symbol';
import {
  cassandraOrderPrice,
  cassandraOrderSideLabel,
  isCassandraHubOrderWorking,
} from '../../trade/cassandra-trade/cassandra-orders.signalr';
import type {
  CassandraHubGroupOrder,
  CassandraHubOrder,
} from '../../trade/cassandra-trade/cassandra-orders.types';
import { cassandraSignedVolume } from '../../trade/cassandra-trade/cassandra-positions.signalr';
import type { CassandraHubPosition } from '../../trade/cassandra-trade/cassandra-positions.types';
import { buildCassandraBrokerOrderId } from '../../trade/cassandra-trade/cassandra-trade.storage';
import {
  moexScalpingPositionMatchesSymbol,
  type MoexScalpingBookPosition,
} from './moex-scalping-positions';

/**
 * Позиция Cassandra → футер стакана.
 */
export function mapCassandraPositionToMoexScalpingBook(
  row: CassandraHubPosition,
  watchSymbol: string,
): MoexScalpingBookPosition | null {
  const bare =
    normalizeCassandraBareTicker(row.sn) || cassandraSecurityIdToBare(row.s);
  if (!bare || !moexScalpingPositionMatchesSymbol(bare, watchSymbol)) {
    return null;
  }
  const qty = Math.abs(cassandraSignedVolume(row));
  if (!(qty > 0)) {
    return null;
  }
  const avg = Number(row.p);
  return {
    symbol: bare,
    side: Number(row.d) === 1 ? 'sell' : 'buy',
    qty,
    avgPrice: Number.isFinite(avg) && avg > 0 ? avg : null,
    moexScale: null,
    asset: 'RUB',
  };
}

/**
 * Первая позиция Cassandra по тикеру стакана.
 */
export function findCassandraBookPositionForSymbol(
  positions: readonly CassandraHubPosition[],
  watchSymbol: string,
): MoexScalpingBookPosition | null {
  for (const row of positions) {
    const mapped = mapCassandraPositionToMoexScalpingBook(row, watchSymbol);
    if (mapped) {
      return mapped;
    }
  }
  return null;
}

/**
 * Сравнивает маркеры стакана по id/price/qty/side (без учёта порядка).
 */
export function moexScalpingWorkingMarkersEqual(
  a: readonly ScalpingOrderbookWorkingOrderMarker[],
  b: readonly ScalpingOrderbookWorkingOrderMarker[],
): boolean {
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  const key = (m: ScalpingOrderbookWorkingOrderMarker) =>
    `${m.id}|${m.side}|${m.price}|${m.qty}|${m.draft ? 1 : 0}`;
  const left = a.map(key).sort();
  const right = b.map(key).sort();
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Заявки Cassandra → маркеры рельса стакана.
 */
export function mapCassandraOrdersToWorkingMarkers(
  orders: readonly CassandraHubOrder[],
  watchSymbol: string,
): ScalpingOrderbookWorkingOrderMarker[] {
  const out: ScalpingOrderbookWorkingOrderMarker[] = [];
  for (const row of orders) {
    if (!isCassandraHubOrderWorking(row)) {
      continue;
    }
    if (!cassandraOrderMatchesWatchSymbol(row, watchSymbol)) {
      continue;
    }
    const bare = cassandraOrderBareTicker(row);
    if (!bare) {
      continue;
    }
    const qty = Math.abs(Number(row.volumeActive));
    const price = cassandraOrderPrice(row.priceOrder, row.decimals);
    if (!(qty > 0) || !(price > 0)) {
      continue;
    }
    const idRaw = String(row.numberUserOrderId || row.id || '').trim();
    if (!idRaw || idRaw === '0') {
      continue;
    }
    out.push({
      id: buildCassandraBrokerOrderId(idRaw),
      price,
      qty,
      side: cassandraOrderSideLabel(row.side),
    });
  }
  return out;
}

/**
 * GroupOrders Cassandra → маркеры рельса (fallback, если Order[] пуст/не матчится).
 */
export function mapCassandraGroupOrdersToWorkingMarkers(
  groups: readonly CassandraHubGroupOrder[],
  watchSymbol: string,
): ScalpingOrderbookWorkingOrderMarker[] {
  const out: ScalpingOrderbookWorkingOrderMarker[] = [];
  for (const row of groups) {
    if (!cassandraOrderMatchesWatchSymbol({ securityId: row.securityId, secIsin: '' }, watchSymbol)) {
      continue;
    }
    const bare = cassandraSecurityIdToBare(row.securityId);
    const qty = Math.abs(Number(row.volume));
    const price = cassandraOrderPrice(row.price, row.decimals);
    if (!bare || !(qty > 0) || !(price > 0)) {
      continue;
    }
    const side = cassandraOrderSideLabel(row.side);
    const idRaw = `grp:${bare}:${side}:${price}`;
    out.push({
      id: buildCassandraBrokerOrderId(idRaw),
      price,
      qty,
      side,
    });
  }
  return out;
}

/**
 * Order[] предпочтительнее, но если GroupOrders шире (дельта Order
 * ещё не догнала) — берём агрегат по ценам.
 * Пустой кадр Order (hasOrdersSnapshot) — без fallback на GroupOrders
 * (иначе sticky остаётся после cancel с другого терминала).
 */
export function mapCassandraLiveOrdersToWorkingMarkers(
  orders: readonly CassandraHubOrder[],
  groups: readonly CassandraHubGroupOrder[],
  watchSymbol: string,
  options?: {
    /** Был ли кадр Order (в т.ч. пустой) */
    hasOrdersSnapshot?: boolean;
  },
): ScalpingOrderbookWorkingOrderMarker[] {
  const fromOrders = mapCassandraOrdersToWorkingMarkers(orders, watchSymbol);
  const fromGroups = mapCassandraGroupOrdersToWorkingMarkers(groups, watchSymbol);
  if (fromOrders.length > 0) {
    if (fromGroups.length > fromOrders.length) {
      return fromGroups;
    }
    return fromOrders;
  }
  if (options?.hasOrdersSnapshot) {
    return [];
  }
  return fromGroups;
}

/**
 * Снимок хаба → confirmed-маркеры стакана.
 * Пустой store после cancel не должен оставлять sticky «за пределами».
 * Place из стакана не пишет optimistic в confirmed (иначе дубль с WS:
 * `caso_<numberOrderId>` + `caso_grp:…`); черновик держится до кадра хаба.
 */
export function resolveCassandraConfirmedWorkingOrders(params: {
  /** Текущие маркеры на стакане */
  prev: readonly ScalpingOrderbookWorkingOrderMarker[];
  /** Смапленные из live Order/GroupOrders */
  mapped: readonly ScalpingOrderbookWorkingOrderMarker[];
}): ScalpingOrderbookWorkingOrderMarker[] {
  const { prev, mapped } = params;
  if (moexScalpingWorkingMarkersEqual(prev, mapped)) {
    return prev as ScalpingOrderbookWorkingOrderMarker[];
  }
  return mapped as ScalpingOrderbookWorkingOrderMarker[];
}
