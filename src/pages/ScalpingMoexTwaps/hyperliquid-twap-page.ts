// @ts-nocheck
import { createCexTwapFilterStorage, type CexTwapStoredFilters } from './cex-twap-filter-storage';

const filterStorage = createCexTwapFilterStorage('scalping-hyperliquid-twaps');

/**
 * Тикер графика Hyperliquid (`BTC` → `HYPERLIQUID:BTC`).
 */
export function hyperliquidChartTicker(symbol: string): string {
  return `HYPERLIQUID:${symbol.trim().toUpperCase()}`;
}

/** Читает сохранённые фильтры Hyperliquid. */
export function readHyperliquidTwapFilters(): CexTwapStoredFilters {
  return filterStorage.read();
}

/** Сохраняет фильтры Hyperliquid. */
export function writeHyperliquidTwapFilters(filters: CexTwapStoredFilters): void {
  filterStorage.write(filters);
}

/** @deprecated используйте readHyperliquidTwapFilters */
export function readHyperliquidTwapMinVolume(): number {
  return filterStorage.read().minVolume;
}

/** @deprecated используйте writeHyperliquidTwapFilters */
export function writeHyperliquidTwapMinVolume(value: number): void {
  writeHyperliquidTwapFilters({ ...filterStorage.read(), minVolume: value });
}

/** @deprecated используйте readHyperliquidTwapFilters */
export function readHyperliquidTwapMinDurationSec(): number {
  return filterStorage.read().minDurationSec;
}

/** @deprecated используйте writeHyperliquidTwapFilters */
export function writeHyperliquidTwapMinDurationSec(value: number): void {
  writeHyperliquidTwapFilters({ ...filterStorage.read(), minDurationSec: value });
}

/** @deprecated используйте readHyperliquidTwapFilters */
export function readHyperliquidSizeMinUsdt(): number {
  return filterStorage.read().minSizeUsdt;
}

/** @deprecated используйте writeHyperliquidTwapFilters */
export function writeHyperliquidSizeMinUsdt(value: number): void {
  writeHyperliquidTwapFilters({ ...filterStorage.read(), minSizeUsdt: value });
}

/** @deprecated используйте readHyperliquidTwapFilters */
export function readHyperliquidListMinTwapCount(): number {
  return filterStorage.read().minListTwapCount;
}

/** @deprecated используйте writeHyperliquidTwapFilters */
export function writeHyperliquidListMinTwapCount(value: number): void {
  writeHyperliquidTwapFilters({ ...filterStorage.read(), minListTwapCount: value });
}

/** @deprecated используйте readHyperliquidTwapFilters */
export function readHyperliquidListMinTurnoverUsdt(): number {
  return filterStorage.read().minListTurnoverUsdt;
}

/** @deprecated используйте writeHyperliquidTwapFilters */
export function writeHyperliquidListMinTurnoverUsdt(value: number): void {
  writeHyperliquidTwapFilters({ ...filterStorage.read(), minListTurnoverUsdt: value });
}

/** @deprecated используйте readHyperliquidTwapFilters */
export function readHyperliquidListMaxTurnoverUsdt(): number {
  return filterStorage.read().maxListTurnoverUsdt;
}

/** @deprecated используйте writeHyperliquidTwapFilters */
export function writeHyperliquidListMaxTurnoverUsdt(value: number): void {
  writeHyperliquidTwapFilters({ ...filterStorage.read(), maxListTurnoverUsdt: value });
}
