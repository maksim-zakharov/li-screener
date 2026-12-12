// @ts-nocheck
import type { AlorServerSizeHit, AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import type { FuturesDayStat } from './futures-day-stats';
import { isServerTwapLive } from './server-twap-live';
import { passesTwapMinDuration } from './twap-filters';

/** Фильтры страницы Aster/Binance TWAP для списка тикеров. */
export interface CexTwapSymbolListFilters {
  /** Мин. номинал клипа TWAP, USDT (после map на фронте). 0 — без фильтра. */
  minVolume: number;
  /** Мин. длительность серии, сек. 0 — без фильтра. */
  minDurationSec: number;
  /** Мин. номинал крупной сделки, USDT. 0 — серверный порог. */
  minSizeUsdt: number;
}

/** Строка левого списка тикеров. */
export interface CexTwapSymbolListRow {
  /** Тикер UPPER. */
  symbol: string;
  /** Число TWAP после фильтров. */
  twapCount: number;
  /** Число крупных сделок после фильтров. */
  sizeCount: number;
  /** Есть живой TWAP. */
  live: boolean;
  /** Последняя цена. */
  lastPrice: number | null;
  /** Изменение цены за 24 часа, %. */
  changePercent: number | null;
  /** Оборот за 24 часа в USDT. */
  turnoverUsdt: number | null;
}

/** Вход для полного пересчёта списка. */
export interface BuildCexTwapSymbolListInput {
  /** Сырые TWAP. */
  items: readonly AlorServerTwapPattern[];
  /** Сырые крупные сделки. */
  sizes: readonly AlorServerSizeHit[];
  /** Фильтры страницы. */
  filters: CexTwapSymbolListFilters;
  /** 24ч статистика по символу. */
  stats: ReadonlyMap<string, FuturesDayStat>;
  /** Сейчас, ms. */
  nowMs: number;
}

/**
 * Собирает строки списка тикеров: все тикеры биржи из 24ч-статистики
 * плюс любые символы из TWAP/sizes (если stats ещё нет), счётчики после фильтров,
 * live и 24ч. Тикеры по алфавиту.
 */
export function buildCexTwapSymbolListRows(input: BuildCexTwapSymbolListInput): CexTwapSymbolListRow[] {
  const { items, sizes, filters, stats, nowMs } = input;
  const symbols = new Set<string>();
  const twapCounts = new Map<string, number>();
  const sizeCounts = new Map<string, number>();
  const liveSymbols = new Set<string>();

  for (const symbol of stats.keys()) {
    if (symbol) symbols.add(symbol);
  }

  for (const item of items) {
    const symbol = item.symbol.trim().toUpperCase();
    if (!symbol) continue;
    symbols.add(symbol);
    if (filters.minVolume > 0 && !(item.volume >= filters.minVolume)) continue;
    if (!passesTwapMinDuration(item.startTime, item.lastTime, filters.minDurationSec)) continue;
    twapCounts.set(symbol, (twapCounts.get(symbol) ?? 0) + 1);
    if (isServerTwapLive(item, nowMs)) liveSymbols.add(symbol);
  }

  for (const hit of sizes) {
    const symbol = hit.symbol.trim().toUpperCase();
    if (!symbol) continue;
    symbols.add(symbol);
    if (filters.minSizeUsdt > 0 && !(hit.qty >= filters.minSizeUsdt)) continue;
    sizeCounts.set(symbol, (sizeCounts.get(symbol) ?? 0) + 1);
  }

  const sorted = [...symbols].sort((left, right) => left.localeCompare(right));
  return sorted.map((symbol) => {
    const stat = stats.get(symbol);
    return {
      symbol,
      twapCount: twapCounts.get(symbol) ?? 0,
      sizeCount: sizeCounts.get(symbol) ?? 0,
      live: liveSymbols.has(symbol),
      lastPrice: stat?.lastPrice ?? null,
      changePercent: stat?.changePercent ?? null,
      turnoverUsdt: stat?.turnoverUsdt ?? null,
    };
  });
}

/**
 * Фильтр левого списка по подстроке тикера (без учёта регистра).
 */
export function filterTwapSymbolRowsByQuery(
  rows: readonly CexTwapSymbolListRow[],
  query: string,
): CexTwapSymbolListRow[] {
  const needle = query.trim().toUpperCase();
  if (!needle) return [...rows];
  return rows.filter((row) => row.symbol.toUpperCase().includes(needle));
}

/**
 * Обновляет только флаги live у уже собранных строк.
 * Возвращает прежний массив, если ничего не изменилось.
 */
export function refreshCexTwapSymbolListLive(
  rows: readonly CexTwapSymbolListRow[],
  items: readonly AlorServerTwapPattern[],
  filters: CexTwapSymbolListFilters,
  nowMs: number,
): readonly CexTwapSymbolListRow[] {
  const liveSymbols = new Set<string>();
  for (const item of items) {
    const symbol = item.symbol.trim().toUpperCase();
    if (!symbol) continue;
    if (filters.minVolume > 0 && !(item.volume >= filters.minVolume)) continue;
    if (!passesTwapMinDuration(item.startTime, item.lastTime, filters.minDurationSec)) continue;
    if (isServerTwapLive(item, nowMs)) liveSymbols.add(symbol);
  }

  let changed = false;
  const next = rows.map((row) => {
    const live = liveSymbols.has(row.symbol);
    if (row.live === live) return row;
    changed = true;
    return { ...row, live };
  });
  return changed ? next : rows;
}

/** Сравнивает два снимка строк для стабильного getSnapshot. */
export function cexTwapSymbolListRowsEqual(
  left: readonly CexTwapSymbolListRow[],
  right: readonly CexTwapSymbolListRow[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i];
    const b = right[i];
    if (!a || !b) return false;
    if (
      a.symbol !== b.symbol ||
      a.twapCount !== b.twapCount ||
      a.sizeCount !== b.sizeCount ||
      a.live !== b.live ||
      a.lastPrice !== b.lastPrice ||
      a.changePercent !== b.changePercent ||
      a.turnoverUsdt !== b.turnoverUsdt
    ) {
      return false;
    }
  }
  return true;
}
