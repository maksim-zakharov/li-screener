import { loadCassandraAccessToken, loadCassandraEmail } from '../../api/cassandra.api';
import { cassandraPositionsStore } from './cassandra-positions.store';
import type {
  CassandraHubOrderBookPosition,
  CassandraHubPosition,
  CassandraSignalrInvocation,
} from './cassandra-positions.types';
import {
  buildCassandraHubWsUrl,
  buildCassandraWsOrigin,
  createCassandraSignalrHub,
  negotiateCassandraHub,
  SIGNALR_RECORD_SEPARATOR,
  splitSignalrRecords,
} from './cassandra-signalr-shared';

export {
  buildCassandraWsOrigin,
  SIGNALR_RECORD_SEPARATOR,
  splitSignalrRecords,
};

/**
 * Нормализует номер счёта (00494 → 494).
 */
export function normalizeCassandraAccountNumber(value: string | null | undefined): string {
  const raw = String(value ?? '').trim();
  if (!raw) {
    return '';
  }
  const asNum = Number(raw);
  if (Number.isFinite(asNum)) {
    return String(asNum);
  }
  return raw.replace(/^0+/, '') || '0';
}

/**
 * Знаковый объём: d=1 → short.
 */
export function cassandraSignedVolume(position: Pick<CassandraHubPosition, 'v' | 'd'>): number {
  const abs = Math.abs(Number(position.v) || 0);
  return Number(position.d) === 1 ? -abs : abs;
}

/**
 * URL WebSocket `/hubs/positions` (для тестов / отладки).
 */
export function buildCassandraPositionsWsUrl(params: {
  /** connectionToken из negotiate */
  connectionToken: string;
  /** JWT */
  accessToken: string;
  /** Email */
  email: string;
  /** HTTP base */
  httpBase?: string;
}): string {
  return buildCassandraHubWsUrl({
    hubPath: 'positions',
    connectionToken: params.connectionToken,
    accessToken: params.accessToken,
    email: params.email,
    httpBase: params.httpBase,
  });
}

/**
 * Применяет Invocation target → store позиций.
 */
export function applyCassandraHubInvocation(message: CassandraSignalrInvocation): void {
  if (message.type !== 1 || !message.target) {
    return;
  }
  const payload = Array.isArray(message.arguments) ? message.arguments[0] : undefined;
  switch (message.target) {
    case 'Positions':
      cassandraPositionsStore.setPositions(payload as CassandraHubPosition[]);
      break;
    case 'OrderBookPositions':
      cassandraPositionsStore.setOrderBookPositions(payload as CassandraHubOrderBookPosition[]);
      break;
    case 'ClosePositions':
      cassandraPositionsStore.setClosePositions(payload as unknown[]);
      break;
    default:
      break;
  }
}

/**
 * Negotiate SignalR для `/hubs/positions`.
 */
export async function negotiateCassandraPositions(accessToken: string, email: string): Promise<string> {
  return negotiateCassandraHub('positions', accessToken, email);
}

const positionsHub = createCassandraSignalrHub({
  hubPath: 'positions',
  logLabel: 'positions hub',
  loadAccessToken: loadCassandraAccessToken,
  loadEmail: loadCassandraEmail,
  setConnected: (value) => cassandraPositionsStore.setConnected(value),
  clearStore: () => cassandraPositionsStore.clear(),
  onInvocation: applyCassandraHubInvocation,
});

/**
 * Подписка на хаб Positions (refCount).
 */
export function subscribeCassandraPositionsHub(onUpdate?: () => void): () => void {
  return positionsHub.subscribe(onUpdate);
}

/**
 * Принудительный сброс хаба позиций.
 */
export function resetCassandraPositionsHub(): void {
  positionsHub.reset();
}
