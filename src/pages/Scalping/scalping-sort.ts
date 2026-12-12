// @ts-nocheck
import type { ScalpingRow } from './scalping-ticker-rows';

/** Ключ сортировки таблицы тикеров скальпинга/скринера. */
export type ScalpingSortKey =
  | 'symbol'
  | 'lastPrice'
  | 'bid'
  | 'ask'
  | 'spreadBps'
  | 'natrPercent'
  | 'windowTurnoverUsdt'
  | 'windowTradeCount'
  | 'changePercent'
  | 'volume24hUsdt'
  | 'openInterest'
  | 'listingDateMs';

/** Направление сортировки. */
export type ScalpingSortDir = 'asc' | 'desc';

export const SCALPING_SORT_KEYS: readonly ScalpingSortKey[] = [
  'symbol',
  'lastPrice',
  'bid',
  'ask',
  'spreadBps',
  'natrPercent',
  'windowTurnoverUsdt',
  'windowTradeCount',
  'changePercent',
  'volume24hUsdt',
  'openInterest',
  'listingDateMs',
];

export const VALID_SCALPING_SORT_KEYS = new Set<string>(SCALPING_SORT_KEYS);

/**
 * Проверяет, что строка — допустимый ключ сортировки.
 */
export function isScalpingSortKey(raw: unknown): raw is ScalpingSortKey {
  return typeof raw === 'string' && VALID_SCALPING_SORT_KEYS.has(raw);
}

/**
 * Сортирует строки таблицы тикеров по колонке.
 */
export function sortScalpingRows(rows: ScalpingRow[], key: ScalpingSortKey, dir: ScalpingSortDir): ScalpingRow[] {
  const m = dir === 'asc' ? 1 : -1;
  const spreadSortVal = (bps: number) =>
    bps >= 0 && Number.isFinite(bps) ? bps : dir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  const optionalNumberSortVal = (v: number | undefined) =>
    v == null || !Number.isFinite(v) ? (dir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY) : v;
  const listingDateSortVal = (v: number | undefined) =>
    v == null || !Number.isFinite(v) || v <= 0 ? (dir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY) : v;
  return [...rows].sort((a, b) => {
    if (key === 'symbol') {
      const c = a.symbol.localeCompare(b.symbol);
      return c * m;
    }
    if (key === 'spreadBps') {
      const va = spreadSortVal(a.spreadBps);
      const vb = spreadSortVal(b.spreadBps);
      if (va === vb) return a.symbol.localeCompare(b.symbol);
      return va < vb ? -m : m;
    }
    if (key === 'natrPercent') {
      const va = optionalNumberSortVal(a.natrPercent);
      const vb = optionalNumberSortVal(b.natrPercent);
      if (va === vb) return a.symbol.localeCompare(b.symbol);
      return va < vb ? -m : m;
    }
    if (key === 'windowTurnoverUsdt') {
      const va = optionalNumberSortVal(a.windowTurnoverUsdt);
      const vb = optionalNumberSortVal(b.windowTurnoverUsdt);
      if (va === vb) return a.symbol.localeCompare(b.symbol);
      return va < vb ? -m : m;
    }
    if (key === 'windowTradeCount') {
      const va = optionalNumberSortVal(a.windowTradeCount);
      const vb = optionalNumberSortVal(b.windowTradeCount);
      if (va === vb) return a.symbol.localeCompare(b.symbol);
      return va < vb ? -m : m;
    }
    if (key === 'openInterest') {
      const va = optionalNumberSortVal(a.openInterest);
      const vb = optionalNumberSortVal(b.openInterest);
      if (va === vb) return a.symbol.localeCompare(b.symbol);
      return va < vb ? -m : m;
    }
    if (key === 'listingDateMs') {
      const va = listingDateSortVal(a.listingDateMs);
      const vb = listingDateSortVal(b.listingDateMs);
      if (va === vb) return a.symbol.localeCompare(b.symbol);
      return va < vb ? -m : m;
    }
    const va = a[key] as number;
    const vb = b[key] as number;
    if (va === vb) return a.symbol.localeCompare(b.symbol);
    return va < vb ? -m : m;
  });
}

/**
 * Следующее состояние сортировки при клике по заголовку.
 */
export function nextScalpingSortState(
  currentKey: ScalpingSortKey,
  currentDir: ScalpingSortDir,
  clickedKey: ScalpingSortKey,
): { sortKey: ScalpingSortKey; sortDir: ScalpingSortDir } {
  if (currentKey === clickedKey) {
    return { sortKey: currentKey, sortDir: currentDir === 'asc' ? 'desc' : 'asc' };
  }
  return { sortKey: clickedKey, sortDir: clickedKey === 'symbol' ? 'asc' : 'desc' };
}
