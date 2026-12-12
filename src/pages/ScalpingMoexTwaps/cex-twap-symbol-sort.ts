// @ts-nocheck
import type { CexTwapSymbolListRow } from './cex-twap-symbol-list';
import type { TwapStatsExchange } from './futures-day-stats';

/** Фильтры левого списка тикеров. 0 / null — без ограничения. */
export interface CexTwapListViewFilter {
  /** Мин. число TWAP. */
  minTwapCount: number;
  /** Мин. оборот USDT. */
  minTurnoverUsdt: number;
  /** Макс. оборот USDT. */
  maxTurnoverUsdt: number;
  /** Мин. изменение цены за 24ч, %. `null` / `undefined` — без фильтра. */
  minChangePercent?: number | null;
  /** Макс. изменение цены за 24ч, %. `null` / `undefined` — без фильтра. */
  maxChangePercent?: number | null;
}

/**
 * Оставляет строки списка по мин. TWAP, обороту 24ч и 24ч %.
 * Без данных оборота/изменения при активном соответствующем фильтре строка скрывается.
 */
export function filterCexTwapSymbolListRows(
  rows: readonly CexTwapSymbolListRow[],
  filter: CexTwapListViewFilter,
): CexTwapSymbolListRow[] {
  const minTwap = filter.minTwapCount > 0 ? filter.minTwapCount : null;
  const minTurnover = filter.minTurnoverUsdt > 0 ? filter.minTurnoverUsdt : null;
  const maxTurnover = filter.maxTurnoverUsdt > 0 ? filter.maxTurnoverUsdt : null;
  const minChange =
    filter.minChangePercent != null && Number.isFinite(filter.minChangePercent)
      ? filter.minChangePercent
      : null;
  const maxChange =
    filter.maxChangePercent != null && Number.isFinite(filter.maxChangePercent)
      ? filter.maxChangePercent
      : null;
  if (
    minTwap == null &&
    minTurnover == null &&
    maxTurnover == null &&
    minChange == null &&
    maxChange == null
  ) {
    return [...rows];
  }
  return rows.filter((row) => {
    if (minTwap != null && row.twapCount < minTwap) return false;
    if (minTurnover != null || maxTurnover != null) {
      const value = row.turnoverUsdt;
      if (value == null || !Number.isFinite(value)) return false;
      if (minTurnover != null && value < minTurnover) return false;
      if (maxTurnover != null && value > maxTurnover) return false;
    }
    if (minChange != null || maxChange != null) {
      const value = row.changePercent;
      if (value == null || !Number.isFinite(value)) return false;
      if (minChange != null && value < minChange) return false;
      if (maxChange != null && value > maxChange) return false;
    }
    return true;
  });
}


/** Колонки сортировки левого списка Aster/Binance TWAP. */
export type CexTwapSymbolSortKey =
  | 'symbol'
  | 'twapCount'
  | 'sizeCount'
  | 'lastPrice'
  | 'changePercent'
  | 'turnoverUsdt';

/** Направление сортировки. */
export type CexTwapSymbolSortDir = 'asc' | 'desc';

/** Состояние сортировки списка. */
export interface CexTwapSymbolSortState {
  /** Активная колонка. */
  sortKey: CexTwapSymbolSortKey;
  /** Направление. */
  sortDir: CexTwapSymbolSortDir;
}

const SORT_KEYS: readonly CexTwapSymbolSortKey[] = [
  'symbol',
  'twapCount',
  'sizeCount',
  'lastPrice',
  'changePercent',
  'turnoverUsdt',
];

const SORT_KEY_SET = new Set<string>(SORT_KEYS);

/** Дефолт: по названию по возрастанию. */
export const DEFAULT_CEX_TWAP_SYMBOL_SORT: CexTwapSymbolSortState = {
  sortKey: 'symbol',
  sortDir: 'asc',
};

/**
 * Следующее состояние при клике по заголовку:
 * новая колонка → desc; desc → asc; asc → сброс на сортировку по названию.
 */
export function nextCexTwapSymbolSortState(
  current: CexTwapSymbolSortState,
  clickedKey: CexTwapSymbolSortKey,
): CexTwapSymbolSortState {
  if (current.sortKey !== clickedKey) {
    return { sortKey: clickedKey, sortDir: 'desc' };
  }
  if (current.sortDir === 'desc') {
    return { sortKey: clickedKey, sortDir: 'asc' };
  }
  return { ...DEFAULT_CEX_TWAP_SYMBOL_SORT };
}

/** Ключ localStorage сортировки для страницы биржи. */
export function cexTwapSymbolSortStorageKey(exchange: TwapStatsExchange): string {
  switch (exchange) {
    case 'BINANCE':
      return 'scalping-binance-twaps-symbol-sort';
    case 'BYBIT':
      return 'scalping-bybit-twaps-symbol-sort';
    case 'BYBIT_SPOT':
      return 'scalping-bybit-spot-twaps-symbol-sort';
    case 'GATE':
      return 'scalping-gate-twaps-symbol-sort';
    case 'GATE_SPOT':
      return 'scalping-gate-spot-twaps-symbol-sort';
    case 'BITGET':
      return 'scalping-bitget-twaps-symbol-sort';
    case 'BITGET_SPOT':
      return 'scalping-bitget-spot-twaps-symbol-sort';
    case 'HYPERLIQUID':
      return 'scalping-hyperliquid-twaps-symbol-sort';
    case 'ASTER':
    default:
      return 'scalping-aster-twaps-symbol-sort';
  }
}

/** Читает сортировку из LS; битое значение → дефолт. */
export function readCexTwapSymbolSort(exchange: TwapStatsExchange): CexTwapSymbolSortState {
  try {
    const raw = localStorage.getItem(cexTwapSymbolSortStorageKey(exchange));
    if (!raw) return { ...DEFAULT_CEX_TWAP_SYMBOL_SORT };
    const parsed = JSON.parse(raw) as Partial<CexTwapSymbolSortState>;
    const sortKey = typeof parsed.sortKey === 'string' && SORT_KEY_SET.has(parsed.sortKey)
      ? (parsed.sortKey as CexTwapSymbolSortKey)
      : DEFAULT_CEX_TWAP_SYMBOL_SORT.sortKey;
    const sortDir = parsed.sortDir === 'asc' || parsed.sortDir === 'desc'
      ? parsed.sortDir
      : DEFAULT_CEX_TWAP_SYMBOL_SORT.sortDir;
    return { sortKey, sortDir };
  } catch {
    return { ...DEFAULT_CEX_TWAP_SYMBOL_SORT };
  }
}

/** Пишет сортировку в LS. */
export function writeCexTwapSymbolSort(exchange: TwapStatsExchange, state: CexTwapSymbolSortState): void {
  try {
    localStorage.setItem(cexTwapSymbolSortStorageKey(exchange), JSON.stringify(state));
  } catch {
    // ignore
  }
}

/**
 * Сортирует строки списка. Null в числовых колонках — в конец.
 * При равенстве — по символу.
 */
export function sortCexTwapSymbolRows(
  rows: readonly CexTwapSymbolListRow[],
  state: CexTwapSymbolSortState,
): CexTwapSymbolListRow[] {
  const { sortKey, sortDir } = state;
  const m = sortDir === 'asc' ? 1 : -1;
  return [...rows].sort((left, right) => {
    if (sortKey === 'symbol') {
      return left.symbol.localeCompare(right.symbol) * m;
    }
    const va = numericSortValue(left, sortKey, sortDir);
    const vb = numericSortValue(right, sortKey, sortDir);
    if (va === vb) return left.symbol.localeCompare(right.symbol);
    return va < vb ? -m : m;
  });
}

function numericSortValue(
  row: CexTwapSymbolListRow,
  key: Exclude<CexTwapSymbolSortKey, 'symbol'>,
  dir: CexTwapSymbolSortDir,
): number {
  const raw =
    key === 'twapCount'
      ? row.twapCount
      : key === 'sizeCount'
        ? row.sizeCount
        : key === 'lastPrice'
          ? row.lastPrice
          : key === 'changePercent'
            ? row.changePercent
            : row.turnoverUsdt;
  if (raw == null || !Number.isFinite(raw)) {
    return dir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  }
  return raw;
}
