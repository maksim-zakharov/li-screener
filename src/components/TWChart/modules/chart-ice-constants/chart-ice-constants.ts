// @ts-nocheck
import {
  MOEX_SCREEN_ICE_SYMBOLS,
  MOEX_SCREEN_IMOEX_STOCKS,
} from '../../../../pages/ScalpingMoexTwaps/moex-screen-symbols';

/** Тикеры, по которым бэкенд отдаёт ice (паритет screensymbols.IceSymbols). */
export const CHART_ICE_BACKEND_SYMBOLS: readonly string[] = MOEX_SCREEN_ICE_SYMBOLS;

/** @deprecated используйте CHART_ICE_BACKEND_SYMBOLS */
export const CHART_ICE_BACKEND_SYMBOL = CHART_ICE_BACKEND_SYMBOLS[0] ?? 'SI-12.26';

/** Серверный порог ice по умолчанию (SI / металлы / фьючерсы), лоты. */
export const SERVER_ICE_MIN_VOLUME_SI = 100;

/**
 * Дефолт фильтра ice на графике для SI / металлов / фьючерсов (лоты).
 * Выше серверного порога: на графике по умолчанию не шумим мелкими айсами.
 */
export const DEFAULT_CHART_ICE_MIN_VOLUME_SI = 1000;

/** Серверный порог ice для акций IMOEX, ₽ (volume × lotsize × price). */
export const SERVER_ICE_MIN_NOTIONAL_STOCK_RUB = 5_000_000;

/** Серверный порог ice CNY / CNYRUBF (лоты, book). */
export const SERVER_ICE_MIN_VOLUME_CNY = 20_000;

/** Серверный/локальный порог tape-ice CNYRUB_TOM и CNY000000TOD (лоты, лента). */
export const SERVER_ICE_MIN_VOLUME_TAPE_CNYRUB_TOM = 10_000;

/** Серверный порог ice USDRUBF (лоты). */
export const SERVER_ICE_MIN_VOLUME_USDRUBF = 5_000;

const IMOEX_STOCK_SET = new Set<string>(MOEX_SCREEN_IMOEX_STOCKS.map((s) => s.toUpperCase()));

/** Ice-символы бэкенда в upper-case (`Eu-12.26` → `EU-12.26`). */
const ICE_BACKEND_SET = new Set<string>(
  CHART_ICE_BACKEND_SYMBOLS.map((symbol) => symbol.trim().toUpperCase()).filter(Boolean),
);

/**
 * Bare-символ из тикера графика (`MOEX:SI-12.26` → `SI-12.26`).
 * Без зависимости от round-levels / store.
 */
export function resolveChartIceBareSymbol(ticker: string | null | undefined): string | null {
  if (!ticker?.trim()) return null;
  const trimmed = ticker.trim().toUpperCase();
  if (trimmed.includes('/')) return null;
  const bare = trimmed.includes(':') ? trimmed.slice(trimmed.lastIndexOf(':') + 1) : trimmed;
  return bare || null;
}

/**
 * Акции IMOEX: порог ice/size в рублях (объём × лотность × цена), не в лотах.
 */
export function usesStockNotionalRUB(ticker: string | null | undefined): boolean {
  const bare = resolveChartIceBareSymbol(ticker) ?? String(ticker ?? '').trim().toUpperCase();
  return IMOEX_STOCK_SET.has(bare);
}

/**
 * Серверный порог ice по тикеру.
 * Акции → 5 000 000 ₽, CNYRUB_TOM / CNY000000TOD → 10 000 (tape), CNY/CNYRUBF → 20 000,
 * USDRUBF → 5 000, остальное → 100 лотов.
 */
export function serverIceMinVolume(ticker: string | null | undefined): number {
  const bare = resolveChartIceBareSymbol(ticker) ?? String(ticker ?? '').trim().toUpperCase();
  if (IMOEX_STOCK_SET.has(bare)) return SERVER_ICE_MIN_NOTIONAL_STOCK_RUB;
  if (bare === 'CNYRUB_TOM' || bare === 'CNY000000TOD') return SERVER_ICE_MIN_VOLUME_TAPE_CNYRUB_TOM;
  if (bare === 'USDRUBF') return SERVER_ICE_MIN_VOLUME_USDRUBF;
  if (bare.startsWith('CNY') || bare.includes('CNYRUB')) return SERVER_ICE_MIN_VOLUME_CNY;
  return SERVER_ICE_MIN_VOLUME_SI;
}

/**
 * Тикер поддерживается серверным ice.
 * Сравнение case-insensitive: Board `EU-12.26` ↔ screensymbols `Eu-12.26`.
 */
export function chartTickerSupportsIce(ticker: string | null | undefined): boolean {
  const bare = resolveChartIceBareSymbol(ticker);
  return bare != null && ICE_BACKEND_SET.has(bare);
}
