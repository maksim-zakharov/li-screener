import { loadCassandraAccessToken, loadCassandraEmail } from '../../api/cassandra.api';
import { cassandraOrdersStore } from './cassandra-orders.store';
import type {
  CassandraHubGroupOrder,
  CassandraHubOrder,
  CassandraHubRoundTrip,
} from './cassandra-orders.types';
import type { CassandraSignalrInvocation } from './cassandra-positions.types';
import { buildCassandraHubWsUrl, createCassandraSignalrHub, negotiateCassandraHub } from './cassandra-signalr-shared';
import { normalizeCassandraAccountNumber } from './cassandra-positions.signalr';

/** scale в query WS/negotiate (как в терминале) */
export const CASSANDRA_ORDER_HUB_SCALE = '1';

/**
 * Цена заявки Cassandra: priceOrder / 10^decimals.
 * Если значение уже дробное (человеческая цена) — не делим повторно.
 */
export function cassandraOrderPrice(priceOrder: number, decimals: number): number {
  const raw = Number(priceOrder);
  if (!Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  const d = Number.isFinite(decimals) ? Math.max(0, Math.floor(Number(decimals))) : 0;
  if (d > 0 && !Number.isInteger(raw)) {
    return raw;
  }
  return raw / 10 ** d;
}

/**
 * Подпись стороны заявки.
 */
export function cassandraOrderSideLabel(side: number): 'buy' | 'sell' {
  return Number(side) === 1 ? 'sell' : 'buy';
}

/**
 * Реальная дата в хабе (не sentinel `0001-01-01`).
 */
export function isCassandraHubTimestampSet(value: string | null | undefined): boolean {
  const raw = String(value ?? '').trim();
  if (!raw || raw.startsWith('0001-01-01')) {
    return false;
  }
  const ms = Date.parse(raw);
  return Number.isFinite(ms) && ms > 0;
}

/**
 * Остаток заявки: volumeActive, иначе volumeInitial − volumeExecuted.
 */
export function cassandraHubOrderRemainingQty(
  row: Pick<CassandraHubOrder, 'volumeActive' | 'volumeInitial' | 'volumeExecuted'>,
): number {
  const active = Math.abs(Number(row.volumeActive) || 0);
  if (active > 0) {
    return active;
  }
  const initial = Math.abs(Number(row.volumeInitial) || 0);
  const executed = Math.abs(Number(row.volumeExecuted) || 0);
  const left = initial - executed;
  return left > 0 ? left : 0;
}

/**
 * Рабочая (ещё на бирже) заявка для графика/стакана/таблицы.
 * Критерий: остаток > 0 и нет реального timeCancel.
 */
export function isCassandraHubOrderWorking(
  row: Pick<CassandraHubOrder, 'volumeActive' | 'volumeInitial' | 'volumeExecuted' | 'timeCancel'>,
): boolean {
  if (!(cassandraHubOrderRemainingQty(row) > 0)) {
    return false;
  }
  if (isCassandraHubTimestampSet(row.timeCancel)) {
    return false;
  }
  return true;
}

/**
 * Фильтр заявок по торговому счёту.
 * Заявки без tradeAccount не отбрасываем (хаб иногда шлёт пустой счёт).
 */
export function filterCassandraOrdersByAccount(
  orders: readonly CassandraHubOrder[],
  tradeAccountNumber?: string | null,
): CassandraHubOrder[] {
  const wanted = normalizeCassandraAccountNumber(tradeAccountNumber);
  if (!wanted) {
    return orders as CassandraHubOrder[];
  }
  return orders.filter((o) => {
    const acc = normalizeCassandraAccountNumber(o.tradeAccount);
    if (!acc) {
      return true;
    }
    return acc === wanted;
  });
}

/**
 * Фильтр GroupOrders по счёту.
 */
export function filterCassandraGroupOrdersByAccount(
  orders: readonly CassandraHubGroupOrder[],
  tradeAccountNumber?: string | null,
): CassandraHubGroupOrder[] {
  const wanted = normalizeCassandraAccountNumber(tradeAccountNumber);
  if (!wanted) {
    return orders as CassandraHubGroupOrder[];
  }
  return orders.filter((o) => {
    const acc = normalizeCassandraAccountNumber(o.tradeAccount);
    if (!acc) {
      return true;
    }
    return acc === wanted;
  });
}

/**
 * URL WebSocket `/hubs/order`.
 */
export function buildCassandraOrderWsUrl(params: {
  /** connectionToken */
  connectionToken: string;
  /** JWT */
  accessToken: string;
  /** Email */
  email: string;
  /** scale */
  scale?: string;
  /** HTTP base */
  httpBase?: string;
}): string {
  return buildCassandraHubWsUrl({
    hubPath: 'order',
    connectionToken: params.connectionToken,
    accessToken: params.accessToken,
    email: params.email,
    extraQuery: { scale: params.scale ?? CASSANDRA_ORDER_HUB_SCALE },
    httpBase: params.httpBase,
  });
}

/**
 * Negotiate `/hubs/order`.
 */
export async function negotiateCassandraOrder(accessToken: string, email: string): Promise<string> {
  return negotiateCassandraHub('order', accessToken, email, { scale: CASSANDRA_ORDER_HUB_SCALE });
}

/**
 * Достаёт первое найденное поле из списка имён (camel / Pascal / алиасы).
 */
function pickHubField(row: Record<string, unknown>, ...names: string[]): unknown {
  for (const name of names) {
    if (Object.prototype.hasOwnProperty.call(row, name) && row[name] != null) {
      return row[name];
    }
  }
  return undefined;
}

/**
 * Нормализует заявку хаба Order (camel / Pascal / алиасы).
 */
export function normalizeCassandraHubOrder(raw: unknown): CassandraHubOrder | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const row = raw as Record<string, unknown>;
  const id = String(pickHubField(row, 'id', 'Id') ?? '').trim();
  const securityId = String(
    pickHubField(row, 'securityId', 'SecurityId', 'secId', 'SecId', 'symbol', 'Symbol') ?? '',
  ).trim();
  const secIsin = String(pickHubField(row, 'secIsin', 'SecIsin', 'isin', 'Isin') ?? '').trim();
  if (!id && !securityId && !secIsin) {
    return null;
  }
  const volumeActiveRaw = pickHubField(
    row,
    'volumeActive',
    'VolumeActive',
    'remainingVolume',
    'RemainingVolume',
    'leavesQty',
    'LeavesQty',
    'quantity',
    'Quantity',
    'qty',
    'Qty',
    'volume',
    'Volume',
  );
  const volumeInitial =
    Number(
      pickHubField(row, 'volumeInitial', 'VolumeInitial', 'initialVolume', 'InitialVolume') ?? 0,
    ) || 0;
  const volumeExecuted =
    Number(
      pickHubField(row, 'volumeExecuted', 'VolumeExecuted', 'filledVolume', 'FilledVolume') ?? 0,
    ) || 0;
  let volumeActive = Number(volumeActiveRaw ?? 0) || 0;
  if (!(volumeActive > 0) && volumeInitial > volumeExecuted) {
    volumeActive = volumeInitial - volumeExecuted;
  }
  const priceOrder =
    Number(pickHubField(row, 'priceOrder', 'PriceOrder', 'price', 'Price') ?? 0) || 0;
  return {
    id,
    userId: String(pickHubField(row, 'userId', 'UserId') ?? ''),
    personalCode: String(pickHubField(row, 'personalCode', 'PersonalCode') ?? ''),
    tradeAccount: String(pickHubField(row, 'tradeAccount', 'TradeAccount', 'account', 'Account') ?? ''),
    board: Number(pickHubField(row, 'board', 'Board') ?? 0) || 0,
    securityId,
    secIsin,
    numberUserOrderId: Number(pickHubField(row, 'numberUserOrderId', 'NumberUserOrderId') ?? 0) || 0,
    exchangeOrderId: String(pickHubField(row, 'exchangeOrderId', 'ExchangeOrderId') ?? ''),
    side: Number(pickHubField(row, 'side', 'Side') ?? 0) || 0,
    priceOrder,
    volumeActive,
    error: String(pickHubField(row, 'error', 'Error') ?? ''),
    volumeInitial,
    volumeExecuted,
    decimals: Number(pickHubField(row, 'decimals', 'Decimals') ?? 0) || 0,
    state: Number(pickHubField(row, 'state', 'State') ?? 0) || 0,
    timeCreate: String(pickHubField(row, 'timeCreate', 'TimeCreate') ?? ''),
    timeRoundTrip: String(pickHubField(row, 'timeRoundTrip', 'TimeRoundTrip') ?? ''),
    timeDone: String(pickHubField(row, 'timeDone', 'TimeDone') ?? ''),
    timeCancel: String(pickHubField(row, 'timeCancel', 'TimeCancel') ?? ''),
  };
}

/**
 * Нормализует GroupOrder.
 */
export function normalizeCassandraHubGroupOrder(raw: unknown): CassandraHubGroupOrder | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const row = raw as Record<string, unknown>;
  const securityId = String(
    pickHubField(row, 'securityId', 'SecurityId', 'secId', 'SecId') ?? '',
  ).trim();
  if (!securityId) {
    return null;
  }
  return {
    email: String(pickHubField(row, 'email', 'Email') ?? ''),
    securityId,
    side: Number(pickHubField(row, 'side', 'Side') ?? 0) || 0,
    volume: Number(pickHubField(row, 'volume', 'Volume') ?? 0) || 0,
    price: Number(pickHubField(row, 'price', 'Price', 'priceOrder', 'PriceOrder') ?? 0) || 0,
    tradeAccount: String(pickHubField(row, 'tradeAccount', 'TradeAccount') ?? ''),
    decimals: Number(pickHubField(row, 'decimals', 'Decimals') ?? 0) || 0,
  };
}

/**
 * Аргументы хаба Order → список raw-заявок.
 * Поддерживает `[[...]]`, `[...]` и один объект.
 */
export function resolveCassandraOrderHubPayload(args: unknown): unknown[] {
  if (!Array.isArray(args) || args.length === 0) {
    return [];
  }
  const first = args[0];
  if (Array.isArray(first)) {
    return first;
  }
  if (first != null && typeof first === 'object' && args.length > 1) {
    return args;
  }
  if (first == null) {
    return [];
  }
  return [first];
}

/**
 * Нормализует список заявок из аргумента хаба (массив или один объект).
 */
export function normalizeCassandraHubOrderList(payload: unknown): CassandraHubOrder[] {
  const list = Array.isArray(payload) ? payload : payload != null ? [payload] : [];
  const out: CassandraHubOrder[] = [];
  for (const item of list) {
    const normalized = normalizeCassandraHubOrder(item);
    if (normalized) {
      out.push(normalized);
    }
  }
  return out;
}

/**
 * Ключ заявки для merge дельт хаба Order.
 */
export function cassandraHubOrderKey(
  row: Pick<CassandraHubOrder, 'id' | 'numberUserOrderId'>,
): string {
  const id = String(row.id ?? '').trim();
  if (id) {
    return `id:${id}`;
  }
  const n = Number(row.numberUserOrderId);
  if (Number.isFinite(n) && n !== 0) {
    return `n:${n}`;
  }
  return '';
}

/**
 * Хаб Order: `[]` — полный clear; один объект — upsert/remove; несколько — снимок.
 * Иначе каждая дельта затирала бы остальные лимитки в store.
 */
export function mergeCassandraHubOrderSnapshot(
  prev: readonly CassandraHubOrder[],
  incoming: readonly CassandraHubOrder[],
): CassandraHubOrder[] {
  if (incoming.length === 0) {
    return [];
  }
  if (incoming.length > 1) {
    return [...incoming];
  }
  const row = incoming[0];
  if (!row) {
    return [...prev];
  }
  const key = cassandraHubOrderKey(row);
  if (!key) {
    return [...prev];
  }
  const without = prev.filter((item) => cassandraHubOrderKey(item) !== key);
  if (!isCassandraHubOrderWorking(row)) {
    return without;
  }
  return [...without, row];
}

/**
 * Invocation → store заявок.
 */
export function applyCassandraOrderHubInvocation(message: CassandraSignalrInvocation): void {
  if (message.type !== 1 || !message.target) {
    return;
  }
  const target = String(message.target);
  const args = message.arguments;
  switch (target) {
    case 'Order': {
      const incoming = normalizeCassandraHubOrderList(resolveCassandraOrderHubPayload(args));
      cassandraOrdersStore.setOrders(
        mergeCassandraHubOrderSnapshot(cassandraOrdersStore.getOrders(), incoming),
      );
      break;
    }
    case 'GroupOrders': {
      const list = resolveCassandraOrderHubPayload(args);
      const normalized: CassandraHubGroupOrder[] = [];
      for (const item of list) {
        const row = normalizeCassandraHubGroupOrder(item);
        if (row) {
          normalized.push(row);
        }
      }
      cassandraOrdersStore.setGroupOrders(normalized);
      break;
    }
    case 'RoundTrip': {
      const payload = Array.isArray(args) ? args[0] : undefined;
      cassandraOrdersStore.setRoundTrip(payload as CassandraHubRoundTrip);
      break;
    }
    default:
      break;
  }
}

const orderHub = createCassandraSignalrHub({
  hubPath: 'order',
  logLabel: 'order hub',
  negotiateExtraQuery: { scale: CASSANDRA_ORDER_HUB_SCALE },
  wsExtraQuery: { scale: CASSANDRA_ORDER_HUB_SCALE },
  loadAccessToken: loadCassandraAccessToken,
  loadEmail: loadCassandraEmail,
  setConnected: (value) => cassandraOrdersStore.setConnected(value),
  clearStore: () => cassandraOrdersStore.clear(),
  onInvocation: applyCassandraOrderHubInvocation,
});

/**
 * Подписка на хаб Order.
 */
export function subscribeCassandraOrderHub(onUpdate?: () => void): () => void {
  return orderHub.subscribe(onUpdate);
}

/**
 * Сброс хаба заявок.
 */
export function resetCassandraOrderHub(): void {
  orderHub.reset();
}
