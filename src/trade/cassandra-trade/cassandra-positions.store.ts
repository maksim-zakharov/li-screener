import type { CassandraHubOrderBookPosition, CassandraHubPosition } from './cassandra-positions.types';

type Listener = () => void;

let positions: CassandraHubPosition[] = [];
let orderBookPositions: CassandraHubOrderBookPosition[] = [];
let closePositions: unknown[] = [];
let connected = false;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Live-снимок позиций Cassandra из SignalR `/hubs/positions`.
 */
export const cassandraPositionsStore = {
  /**
   * Подписка на изменения.
   */
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Открытые позиции */
  getPositions(): readonly CassandraHubPosition[] {
    return positions;
  },

  /** OrderBookPositions */
  getOrderBookPositions(): readonly CassandraHubOrderBookPosition[] {
    return orderBookPositions;
  },

  /** ClosePositions (как прислал хаб) */
  getClosePositions(): readonly unknown[] {
    return closePositions;
  },

  /** Есть ли активное WS-соединение */
  isConnected(): boolean {
    return connected;
  },

  /**
   * Ставит флаг подключения.
   */
  setConnected(value: boolean): void {
    if (connected === value) {
      return;
    }
    connected = value;
    emit();
  },

  /**
   * Полная замена списка Positions.
   */
  setPositions(next: readonly CassandraHubPosition[] | null | undefined): void {
    positions = Array.isArray(next) ? [...next] : [];
    emit();
  },

  /**
   * Полная замена OrderBookPositions.
   */
  setOrderBookPositions(next: readonly CassandraHubOrderBookPosition[] | null | undefined): void {
    orderBookPositions = Array.isArray(next) ? [...next] : [];
    emit();
  },

  /**
   * Полная замена ClosePositions.
   */
  setClosePositions(next: readonly unknown[] | null | undefined): void {
    closePositions = Array.isArray(next) ? [...next] : [];
    emit();
  },

  /** Сброс при logout / disconnect */
  clear(): void {
    const hadData = positions.length > 0 || orderBookPositions.length > 0 || closePositions.length > 0 || connected;
    positions = [];
    orderBookPositions = [];
    closePositions = [];
    connected = false;
    if (hadData) {
      emit();
    }
  },
};
