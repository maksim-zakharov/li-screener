import type { CassandraHubFinRez } from './cassandra-finrez.types';

type Listener = () => void;

let rows: CassandraHubFinRez[] = [];
let connected = false;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Live-снимок финреза Cassandra из `/hubs/finrez`.
 */
export const cassandraFinRezStore = {
  /**
   * Подписка.
   */
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Строки FinRez */
  getRows(): readonly CassandraHubFinRez[] {
    return rows;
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
   * Полная замена списка FinRez.
   */
  setRows(next: readonly CassandraHubFinRez[] | null | undefined): void {
    rows = Array.isArray(next) ? [...next] : [];
    emit();
  },

  /**
   * Upsert по ключу счёт+board+валюта.
   * Хаб часто шлёт по одной секции за invocation — replace затирал остальные.
   */
  upsertRows(incoming: readonly CassandraHubFinRez[]): void {
    if (!incoming.length) {
      return;
    }
    const map = new Map<string, CassandraHubFinRez>();
    for (const row of rows) {
      map.set(cassandraFinRezRowKey(row), row);
    }
    for (const row of incoming) {
      map.set(cassandraFinRezRowKey(row), row);
    }
    rows = [...map.values()];
    emit();
  },

  /** Сброс */
  clear(): void {
    const hadData = rows.length > 0 || connected;
    rows = [];
    connected = false;
    if (hadData) {
      emit();
    }
  },
};

/**
 * Ключ строки FinRez: счёт + board + валюта.
 */
export function cassandraFinRezRowKey(row: Pick<CassandraHubFinRez, 'ta' | 'br' | 'cu'>): string {
  const ta = String(row.ta ?? '').trim();
  const br = Number(row.br) || 0;
  const cu = String(row.cu ?? '').trim().toUpperCase() || 'RUB';
  return `${ta}|${br}|${cu}`;
}
