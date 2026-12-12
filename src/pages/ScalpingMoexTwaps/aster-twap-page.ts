// @ts-nocheck
import { createCexTwapFilterStorage, type CexTwapStoredFilters } from './cex-twap-filter-storage';

const filterStorage = createCexTwapFilterStorage('scalping-aster-twaps');

/**
 * Тикеры из сырых TWAP/sizes (без 24ч-статистики).
 * Список на странице берёт все тикеры биржи через buildCexTwapSymbolListRows.
 */
export function collectAsterTwapSymbols(
  items: readonly { symbol: string }[],
  sizes: readonly { symbol: string }[],
): string[] {
  const symbols = new Set<string>();
  for (const item of items) {
    const symbol = item.symbol.trim().toUpperCase();
    if (symbol) symbols.add(symbol);
  }
  for (const hit of sizes) {
    const symbol = hit.symbol.trim().toUpperCase();
    if (symbol) symbols.add(symbol);
  }
  return [...symbols].sort((left, right) => left.localeCompare(right));
}

/**
 * Тикер графика Aster.
 */
export function asterChartTicker(symbol: string): string {
  return `ASTER:${symbol.trim().toUpperCase()}`;
}

/** Читает сохранённые фильтры Aster. */
export function readAsterTwapFilters(): CexTwapStoredFilters {
  return filterStorage.read();
}

/** Сохраняет фильтры Aster. */
export function writeAsterTwapFilters(filters: CexTwapStoredFilters): void {
  filterStorage.write(filters);
}

/** @deprecated используйте readAsterTwapFilters */
export function readAsterTwapMinVolume(): number {
  return filterStorage.read().minVolume;
}

/** @deprecated используйте writeAsterTwapFilters */
export function writeAsterTwapMinVolume(value: number): void {
  writeAsterTwapFilters({ ...filterStorage.read(), minVolume: value });
}

/** @deprecated используйте readAsterTwapFilters */
export function readAsterTwapMinDurationSec(): number {
  return filterStorage.read().minDurationSec;
}

/** @deprecated используйте writeAsterTwapFilters */
export function writeAsterTwapMinDurationSec(value: number): void {
  writeAsterTwapFilters({ ...filterStorage.read(), minDurationSec: value });
}

/** @deprecated используйте readAsterTwapFilters */
export function readAsterSizeMinUsdt(): number {
  return filterStorage.read().minSizeUsdt;
}

/** @deprecated используйте writeAsterTwapFilters */
export function writeAsterSizeMinUsdt(value: number): void {
  writeAsterTwapFilters({ ...filterStorage.read(), minSizeUsdt: value });
}

/** @deprecated используйте readAsterTwapFilters */
export function readAsterListMinTwapCount(): number {
  return filterStorage.read().minListTwapCount;
}

/** @deprecated используйте writeAsterTwapFilters */
export function writeAsterListMinTwapCount(value: number): void {
  writeAsterTwapFilters({ ...filterStorage.read(), minListTwapCount: value });
}

/** @deprecated используйте readAsterTwapFilters */
export function readAsterListMinTurnoverUsdt(): number {
  return filterStorage.read().minListTurnoverUsdt;
}

/** @deprecated используйте writeAsterTwapFilters */
export function writeAsterListMinTurnoverUsdt(value: number): void {
  writeAsterTwapFilters({ ...filterStorage.read(), minListTurnoverUsdt: value });
}

/** @deprecated используйте readAsterTwapFilters */
export function readAsterListMaxTurnoverUsdt(): number {
  return filterStorage.read().maxListTurnoverUsdt;
}

/** @deprecated используйте writeAsterTwapFilters */
export function writeAsterListMaxTurnoverUsdt(value: number): void {
  writeAsterTwapFilters({ ...filterStorage.read(), maxListTurnoverUsdt: value });
}
