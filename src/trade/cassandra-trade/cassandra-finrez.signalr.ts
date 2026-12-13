import { loadCassandraAccessToken, loadCassandraEmail } from '../../api/cassandra.api';
import { cassandraFinRezStore } from './cassandra-finrez.store';
import type { CassandraHubFinRez } from './cassandra-finrez.types';
import { normalizeCassandraAccountNumber } from './cassandra-positions.signalr';
import type { CassandraSignalrInvocation } from './cassandra-positions.types';
import { buildCassandraHubWsUrl, createCassandraSignalrHub, negotiateCassandraHub } from './cassandra-signalr-shared';

/**
 * Фильтр строк финреза по счёту.
 */
export function filterCassandraFinRezByAccount(
  rows: readonly CassandraHubFinRez[],
  tradeAccountNumber?: string | null,
): CassandraHubFinRez[] {
  const wanted = normalizeCassandraAccountNumber(tradeAccountNumber);
  if (!wanted) {
    return rows as CassandraHubFinRez[];
  }
  return rows.filter((r) => normalizeCassandraAccountNumber(r.ta) === wanted);
}

/**
 * Агрегат по счёту: баланс (af) и финрез (rz).
 */
export function summarizeCassandraFinRez(rows: readonly CassandraHubFinRez[]): {
  /** Доступно (сумма af) */
  available: number;
  /** Всего (сумма tf) */
  total: number;
  /** Финрез (сумма rz) */
  finrez: number;
  /** Просадка (макс dd) */
  drawdown: number;
} {
  let available = 0;
  let total = 0;
  let finrez = 0;
  let drawdown = 0;
  for (const row of rows) {
    available += Number(row.af) || 0;
    total += Number(row.tf) || 0;
    finrez += Number(row.rz) || 0;
    drawdown = Math.max(drawdown, Number(row.dd) || 0);
  }
  return { available, total, finrez, drawdown };
}

/** Ячейка Spot/Futures: total / available. */
export interface CassandraBalanceMarketPart {
  /** Всего (tf) */
  total: number;
  /** Доступно (af) */
  available: number;
  /** Валюта */
  unit: string;
}

/** Строка таблицы баланса (как Cex/Cex: биржа × Spot/Futures). */
export interface CassandraBalanceTableRow {
  /** Нормализованный номер счёта */
  account: string;
  /** Подпись в колонке «Биржа» */
  label: string;
  /** Спот: board 0 (TQBR) + 2 (CETS) */
  spot: CassandraBalanceMarketPart | null;
  /** Фьючерс: board 1 (FORTS) */
  futures: CassandraBalanceMarketPart | null;
}

/** Карточка одной секции FinRez (счёт × board), без склейки с другими. */
export interface CassandraFinRezBalanceCard {
  /** Ключ строки (account:board:currency) */
  key: string;
  /** Нормализованный номер счёта */
  account: string;
  /** Короткая подпись счёта (без ведущих нулей) */
  accountLabel: string;
  /** Board: 0 TQBR, 1 FORTS, 2 CETS */
  board: number;
  /** Подпись секции из dn (Акции / FORTS / Валюта) */
  title: string;
  /** Валюта */
  unit: string;
  /** Доступно (af) */
  available: number;
  /** Всего (tf) */
  total: number;
  /** Финрез (rz) */
  finrez: number;
  /** Просадка (dd) */
  drawdown: number;
  /** Комиссия (cm) */
  commission: number;
  /** Маржа (mr) */
  margin: number;
}

/**
 * Подпись board для UI.
 */
export function cassandraFinRezBoardLabel(board: number): string {
  if (board === 1) {
    return 'FORTS';
  }
  if (board === 2) {
    return 'CETS';
  }
  return 'TQBR';
}

/**
 * FinRez → по одной карточке на секцию (без объединения boards/счетов).
 */
export function mapCassandraFinRezToBalanceCards(
  rows: readonly CassandraHubFinRez[],
): CassandraFinRezBalanceCard[] {
  return rows.map((row, index) => {
    const account = normalizeCassandraAccountNumber(row.ta) || String(row.ta ?? '').trim();
    const accountLabel = account.replace(/^0+/, '') || account || '—';
    const board = Number(row.br) || 0;
    const unit = String(row.cu || 'RUB').trim() || 'RUB';
    const dn = String(row.dn || '').trim();
    const title = dn || `${accountLabel} · ${cassandraFinRezBoardLabel(board)}`;
    return {
      key: `${account}:${board}:${unit}:${index}`,
      account,
      accountLabel,
      board,
      title,
      unit,
      available: Number(row.af) || 0,
      total: Number(row.tf) || 0,
      finrez: Number(row.rz) || 0,
      drawdown: Number(row.dd) || 0,
      commission: Number(row.cm) || 0,
      margin: Number(row.mr) || 0,
    };
  });
}

/**
 * FinRez → строки таблицы баланса: один счёт = одна строка, board → Spot/Futures.
 */
export function groupCassandraFinRezForBalanceTable(
  rows: readonly CassandraHubFinRez[],
): CassandraBalanceTableRow[] {
  const order: string[] = [];
  const map = new Map<
    string,
    {
      label: string;
      spot: { total: number; available: number; unit: string };
      futures: { total: number; available: number; unit: string };
      hasSpot: boolean;
      hasFutures: boolean;
    }
  >();

  for (const row of rows) {
    const account = normalizeCassandraAccountNumber(row.ta) || String(row.ta ?? '').trim();
    if (!account) {
      continue;
    }
    let entry = map.get(account);
    if (!entry) {
      const bare = account.replace(/^0+/, '') || account;
      entry = {
        label: bare,
        spot: { total: 0, available: 0, unit: String(row.cu || 'RUB').trim() || 'RUB' },
        futures: { total: 0, available: 0, unit: String(row.cu || 'RUB').trim() || 'RUB' },
        hasSpot: false,
        hasFutures: false,
      };
      map.set(account, entry);
      order.push(account);
    }
    const unit = String(row.cu || entry.spot.unit || 'RUB').trim() || 'RUB';
    const total = Number(row.tf) || 0;
    const available = Number(row.af) || 0;
    const board = Number(row.br) || 0;
    if (board === 1) {
      entry.futures.total += total;
      entry.futures.available += available;
      entry.futures.unit = unit;
      entry.hasFutures = true;
    } else {
      entry.spot.total += total;
      entry.spot.available += available;
      entry.spot.unit = unit;
      entry.hasSpot = true;
    }
  }

  return order.map((account) => {
    const entry = map.get(account)!;
    return {
      account,
      label: entry.label,
      spot: entry.hasSpot ? entry.spot : null,
      futures: entry.hasFutures ? entry.futures : null,
    };
  });
}

/**
 * URL WebSocket `/hubs/finrez`.
 */
export function buildCassandraFinRezWsUrl(params: {
  /** connectionToken */
  connectionToken: string;
  /** JWT */
  accessToken: string;
  /** Email */
  email: string;
  /** HTTP base */
  httpBase?: string;
}): string {
  return buildCassandraHubWsUrl({
    hubPath: 'finrez',
    connectionToken: params.connectionToken,
    accessToken: params.accessToken,
    email: params.email,
    httpBase: params.httpBase,
  });
}

/**
 * Negotiate `/hubs/finrez`.
 */
export async function negotiateCassandraFinRez(accessToken: string, email: string): Promise<string> {
  return negotiateCassandraHub('finrez', accessToken, email);
}

/**
 * Нормализует сырую строку FinRez (camel/Pascal).
 */
export function normalizeCassandraFinRez(raw: unknown): CassandraHubFinRez | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const row = raw as Record<string, unknown>;
  const pick = (...names: string[]): unknown => {
    for (const name of names) {
      if (Object.prototype.hasOwnProperty.call(row, name) && row[name] != null) {
        return row[name];
      }
    }
    return undefined;
  };
  const ta = String(pick('ta', 'Ta', 'tradeAccount', 'TradeAccount') ?? '').trim();
  if (!ta) {
    return null;
  }
  return {
    br: Number(pick('br', 'Br', 'board', 'Board') ?? 0) || 0,
    ta,
    cu: String(pick('cu', 'Cu', 'currency', 'Currency') ?? 'RUB').trim() || 'RUB',
    rz: Number(pick('rz', 'Rz') ?? 0) || 0,
    cm: Number(pick('cm', 'Cm') ?? 0) || 0,
    mr: Number(pick('mr', 'Mr') ?? 0) || 0,
    mru: Number(pick('mru', 'Mru') ?? 0) || 0,
    dd: Number(pick('dd', 'Dd') ?? 0) || 0,
    tf: Number(pick('tf', 'Tf') ?? 0) || 0,
    af: Number(pick('af', 'Af') ?? 0) || 0,
    dn: String(pick('dn', 'Dn') ?? '').trim(),
  };
}

/**
 * Собирает строки из arguments: массив, один объект или несколько аргументов.
 */
export function collectCassandraFinRezFromArguments(args: unknown): CassandraHubFinRez[] {
  if (!Array.isArray(args) || args.length === 0) {
    return [];
  }
  const out: CassandraHubFinRez[] = [];
  for (const arg of args) {
    if (Array.isArray(arg)) {
      for (const item of arg) {
        const row = normalizeCassandraFinRez(item);
        if (row) {
          out.push(row);
        }
      }
      continue;
    }
    const row = normalizeCassandraFinRez(arg);
    if (row) {
      out.push(row);
    }
  }
  return out;
}

/**
 * Invocation FinRez → store (upsert: хаб шлёт секции по одной).
 */
export function applyCassandraFinRezHubInvocation(message: CassandraSignalrInvocation): void {
  if (message.type !== 1 || message.target !== 'FinRez') {
    return;
  }
  const collected = collectCassandraFinRezFromArguments(message.arguments);
  if (collected.length === 0) {
    return;
  }
  cassandraFinRezStore.upsertRows(collected);
}

const finRezHub = createCassandraSignalrHub({
  hubPath: 'finrez',
  logLabel: 'finrez hub',
  loadAccessToken: loadCassandraAccessToken,
  loadEmail: loadCassandraEmail,
  setConnected: (value) => cassandraFinRezStore.setConnected(value),
  clearStore: () => cassandraFinRezStore.clear(),
  onInvocation: applyCassandraFinRezHubInvocation,
});

/**
 * Подписка на хаб finrez.
 */
export function subscribeCassandraFinRezHub(onUpdate?: () => void): () => void {
  return finRezHub.subscribe(onUpdate);
}

/**
 * Сброс хаба.
 */
export function resetCassandraFinRezHub(): void {
  finRezHub.reset();
}
