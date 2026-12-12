// @ts-nocheck
/**
 * Единое окно склейки принтов ленты и крупных сделок, ms.
 * Бакет: `floor(timeMs / N) * N` × сторона (buy/sell не смешиваются).
 */
export const SCALPING_PRINT_AGGREGATE_MS = 200;
