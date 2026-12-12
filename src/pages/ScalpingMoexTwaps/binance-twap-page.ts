// @ts-nocheck
import { createCexTwapFilterStorage, type CexTwapStoredFilters } from './cex-twap-filter-storage';

const filterStorage = createCexTwapFilterStorage('scalping-binance-twaps');

/**
 * Тикеры из сырых TWAP/sizes (без 24ч-статистики).
 * Список на странице берёт все тикеры биржи через buildCexTwapSymbolListRows.
 */
export function collectBinanceTwapSymbols(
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
 * Тикер графика Binance.
 */
export function binanceChartTicker(symbol: string): string {
  return `BINANCE:${symbol.trim().toUpperCase()}`;
}

/** Читает сохранённые фильтры Binance. */
export function readBinanceTwapFilters(): CexTwapStoredFilters {
  return filterStorage.read();
}

/** Сохраняет фильтры Binance. */
export function writeBinanceTwapFilters(filters: CexTwapStoredFilters): void {
  filterStorage.write(filters);
}

/** @deprecated используйте readBinanceTwapFilters */
export function readBinanceTwapMinVolume(): number {
  return filterStorage.read().minVolume;
}

/** @deprecated используйте writeBinanceTwapFilters */
export function writeBinanceTwapMinVolume(value: number): void {
  writeBinanceTwapFilters({ ...filterStorage.read(), minVolume: value });
}

/** @deprecated используйте readBinanceTwapFilters */
export function readBinanceTwapMinDurationSec(): number {
  return filterStorage.read().minDurationSec;
}

/** @deprecated используйте writeBinanceTwapFilters */
export function writeBinanceTwapMinDurationSec(value: number): void {
  writeBinanceTwapFilters({ ...filterStorage.read(), minDurationSec: value });
}

/** @deprecated используйте readBinanceTwapFilters */
export function readBinanceSizeMinUsdt(): number {
  return filterStorage.read().minSizeUsdt;
}

/** @deprecated используйте writeBinanceTwapFilters */
export function writeBinanceSizeMinUsdt(value: number): void {
  writeBinanceTwapFilters({ ...filterStorage.read(), minSizeUsdt: value });
}

/** @deprecated используйте readBinanceTwapFilters */
export function readBinanceListMinTwapCount(): number {
  return filterStorage.read().minListTwapCount;
}

/** @deprecated используйте writeBinanceTwapFilters */
export function writeBinanceListMinTwapCount(value: number): void {
  writeBinanceTwapFilters({ ...filterStorage.read(), minListTwapCount: value });
}

/** @deprecated используйте readBinanceTwapFilters */
export function readBinanceListMinTurnoverUsdt(): number {
  return filterStorage.read().minListTurnoverUsdt;
}

/** @deprecated используйте writeBinanceTwapFilters */
export function writeBinanceListMinTurnoverUsdt(value: number): void {
  writeBinanceTwapFilters({ ...filterStorage.read(), minListTurnoverUsdt: value });
}

/** @deprecated используйте readBinanceTwapFilters */
export function readBinanceListMaxTurnoverUsdt(): number {
  return filterStorage.read().maxListTurnoverUsdt;
}

/** @deprecated используйте writeBinanceTwapFilters */
export function writeBinanceListMaxTurnoverUsdt(value: number): void {
  writeBinanceTwapFilters({ ...filterStorage.read(), maxListTurnoverUsdt: value });
}
