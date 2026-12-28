import type {
  CassandraHubGroupOrder,
  CassandraHubOrder,
  CassandraHubRoundTrip,
} from './cassandra-orders.types';

type Listener = () => void;

/** Сколько не пускать в store заявку после REST `data: false` (хаб всё равно шлёт id). */
const REJECTED_PLACE_TTL_MS = 60_000;

let orders: CassandraHubOrder[] = [];
let groupOrders: CassandraHubGroupOrder[] = [];
let lastRoundTrip: CassandraHubRoundTrip | null = null;
let connected = false;
/**
 * Пришёл ли хотя бы один кадр Order (в т.ч. пустой).
 * Пустой Order после cancel с другого терминала — authoritative;
 * GroupOrders fallback тогда не используем (иначе sticky-призраки).
 */
let hasOrdersSnapshot = false;
/** numberUserOrderId / uuid → expiry ms */
const rejectedOrderIds = new Map<string, number>();
/** `${securityId}|${side}|${priceSteps}` → expiry ms */
const rejectedGroupKeys = new Map<string, number>();
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Чистит просроченные suppress после отказа place.
 */
function pruneRejectedPlaceSuppress(now = Date.now()): void {
  for (const [key, until] of rejectedOrderIds) {
    if (until <= now) {
      rejectedOrderIds.delete(key);
    }
  }
  for (const [key, until] of rejectedGroupKeys) {
    if (until <= now) {
      rejectedGroupKeys.delete(key);
    }
  }
}

/**
 * Ключ GroupOrders для suppress отказа place.
 */
function cassandraRejectedGroupKey(
  securityId: string,
  side: number,
  priceSteps: number,
): string {
  return `${String(securityId ?? '')
    .trim()
    .toUpperCase()}|${Number(side) === 1 ? 1 : 0}|${Math.trunc(Number(priceSteps))}`;
}

/**
 * Заявка попала в suppress после `data: false`.
 */
function isCassandraOrderPlaceRejected(row: CassandraHubOrder): boolean {
  pruneRejectedPlaceSuppress();
  const numberId = String(row.numberUserOrderId ?? '').trim();
  if (numberId && numberId !== '0' && rejectedOrderIds.has(numberId)) {
    return true;
  }
  const id = String(row.id ?? '').trim();
  return Boolean(id && rejectedOrderIds.has(id));
}

/**
 * GroupOrders-строка подавлена после отказа place.
 */
function isCassandraGroupPlaceRejected(row: CassandraHubGroupOrder): boolean {
  pruneRejectedPlaceSuppress();
  const key = cassandraRejectedGroupKey(row.securityId, row.side, row.price);
  return rejectedGroupKeys.has(key);
}

/**
 * Фильтрует хаб-снимок от отклонённых place.
 */
function filterRejectedOrders(list: readonly CassandraHubOrder[]): CassandraHubOrder[] {
  return list.filter((row) => !isCassandraOrderPlaceRejected(row));
}

/**
 * Фильтрует GroupOrders от отклонённых place.
 */
function filterRejectedGroupOrders(
  list: readonly CassandraHubGroupOrder[],
): CassandraHubGroupOrder[] {
  return list.filter((row) => !isCassandraGroupPlaceRejected(row));
}

/**
 * Live-снимок заявок Cassandra из SignalR `/hubs/order`.
 */
export const cassandraOrdersStore = {
  /**
   * Подписка на изменения.
   */
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Активные заявки */
  getOrders(): readonly CassandraHubOrder[] {
    return orders;
  },

  /** GroupOrders */
  getGroupOrders(): readonly CassandraHubGroupOrder[] {
    return groupOrders;
  },

  /**
   * Был ли кадр Order (пустой тоже считается).
   * false → UI может fallback на GroupOrders до первого Order.
   */
  hasOrdersSnapshot(): boolean {
    return hasOrdersSnapshot;
  },

  /** Последний RoundTrip */
  getLastRoundTrip(): CassandraHubRoundTrip | null {
    return lastRoundTrip;
  },

  /** WS connected */
  isConnected(): boolean {
    return connected;
  },

  /**
   * Флаг подключения.
   */
  setConnected(value: boolean): void {
    if (connected === value) {
      return;
    }
    connected = value;
    emit();
  },

  /**
   * Полная замена Order[] (в т.ч. пустой снимок с хаба — сносит устаревшие).
   * Заявки после REST `data: false` отфильтровываются (хаб всё равно шлёт id).
   */
  setOrders(next: readonly CassandraHubOrder[] | null | undefined): void {
    const arr = filterRejectedOrders(Array.isArray(next) ? next : []);
    const firstSnapshot = !hasOrdersSnapshot;
    hasOrdersSnapshot = true;
    if (arr.length === 0 && orders.length === 0) {
      if (firstSnapshot) {
        emit();
      }
      return;
    }
    orders = arr;
    emit();
  },

  /**
   * Полная замена GroupOrders (пустой снимок тоже применяется).
   */
  setGroupOrders(next: readonly CassandraHubGroupOrder[] | null | undefined): void {
    const arr = filterRejectedGroupOrders(Array.isArray(next) ? next : []);
    if (arr.length === 0 && groupOrders.length === 0) {
      return;
    }
    groupOrders = arr;
    emit();
  },

  /**
   * После POST /Order с `data: false`: не показывать phantom с хаба.
   * API часто отдаёт numberOrderId даже при отказе («Не достаточно средств…»).
   */
  rejectFailedPlace(params: {
    /** numberOrderId из responseObject */
    numberOrderId?: string | number | null;
    /** SBER@TQBR */
    securityId?: string | null;
    /** 0 buy / 1 sell */
    side?: number | null;
    /** Цена в шагах (как в теле Order) */
    priceSteps?: number | null;
  }): void {
    const until = Date.now() + REJECTED_PLACE_TTL_MS;
    const numberId = String(params.numberOrderId ?? '').trim();
    if (numberId && numberId !== '0') {
      rejectedOrderIds.set(numberId, until);
    }
    const securityId = String(params.securityId ?? '').trim();
    const priceSteps = Math.trunc(Number(params.priceSteps));
    const side = Number(params.side) === 1 ? 1 : 0;
    if (securityId && priceSteps > 0) {
      rejectedGroupKeys.set(cassandraRejectedGroupKey(securityId, side, priceSteps), until);
    }
    const nextOrders = filterRejectedOrders(orders);
    const nextGroups = filterRejectedGroupOrders(groupOrders);
    const changed =
      nextOrders.length !== orders.length || nextGroups.length !== groupOrders.length;
    orders = nextOrders;
    groupOrders = nextGroups;
    hasOrdersSnapshot = true;
    if (changed || numberId || (securityId && priceSteps > 0)) {
      emit();
    }
  },

  /**
   * Optimistic: убрать заявки после cancel-all, не трогая connected.
   * hasOrdersSnapshot=true — пустой Order authoritative (без GroupOrders fallback).
   */
  clearWorkingOrders(): void {
    const hadData = orders.length > 0 || groupOrders.length > 0 || !hasOrdersSnapshot;
    orders = [];
    groupOrders = [];
    hasOrdersSnapshot = true;
    if (hadData) {
      emit();
    }
  },

  /**
   * Optimistic: снять заявки по SecId и цене в шагах (cancelbysecuritybyprice).
   */
  removeBySecurityAndPriceSteps(securityId: string, priceSteps: number): void {
    const sid = String(securityId ?? '')
      .trim()
      .toUpperCase();
    const steps = Math.trunc(Number(priceSteps));
    if (!sid || !(steps > 0)) {
      return;
    }
    const nextOrders = orders.filter((row) => {
      if (String(row.securityId ?? '').trim().toUpperCase() !== sid) {
        return true;
      }
      return Number(row.priceOrder) !== steps;
    });
    const nextGroups = groupOrders.filter((row) => {
      if (String(row.securityId ?? '').trim().toUpperCase() !== sid) {
        return true;
      }
      return Number(row.price) !== steps;
    });
    if (nextOrders.length === orders.length && nextGroups.length === groupOrders.length) {
      return;
    }
    orders = nextOrders;
    groupOrders = nextGroups;
    hasOrdersSnapshot = true;
    emit();
  },

  /**
   * RoundTrip.
   */
  setRoundTrip(next: CassandraHubRoundTrip | null | undefined): void {
    lastRoundTrip = next ?? null;
    emit();
  },

  /** Сброс */
  clear(): void {
    const hadData =
      orders.length > 0 ||
      groupOrders.length > 0 ||
      lastRoundTrip != null ||
      connected ||
      hasOrdersSnapshot ||
      rejectedOrderIds.size > 0 ||
      rejectedGroupKeys.size > 0;
    orders = [];
    groupOrders = [];
    lastRoundTrip = null;
    connected = false;
    hasOrdersSnapshot = false;
    rejectedOrderIds.clear();
    rejectedGroupKeys.clear();
    if (hadData) {
      emit();
    }
  },
};
