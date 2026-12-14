/** Статические MOEX-тикеры с клиентской TWAP-детекцией на кластерах. */
const MOEX_TWAP_STATIC_SYMBOLS = new Set([
  'CNYRUB_TOM',
  'CNY000000TOD',
  'USDRUBF',
  'EURRUBF',
  'CNYRUBF',
  'SBER',
  'GAZR',
  'LKOH',
]);

/** Квартальные валютные фьючи CNY/SI/EU (любая экспирация). */
const MOEX_TWAP_FX_FUTURE_RE = /^(CNY|SI|EU)-\d{1,2}\.\d{2}$/;

function normalizeBareTicker(ticker: string): string {
  const part = ticker.split('/')[0] ?? ticker;
  const colon = part.lastIndexOf(':');
  const bare = colon >= 0 ? part.slice(colon + 1) : part;
  return bare.trim().toUpperCase();
}

/**
 * Тикер с локальной TWAP-детекцией на кластерном графике.
 */
export function isClusterChartTwapSymbol(ticker: string | null | undefined): boolean {
  const bare = normalizeBareTicker(String(ticker ?? ''));
  if (!bare) return false;
  return MOEX_TWAP_STATIC_SYMBOLS.has(bare) || MOEX_TWAP_FX_FUTURE_RE.test(bare);
}

export function resolveTwapSymbolsForChart(
  ticker: string,
  _compareTicker?: string,
): string[] {
  const bare = normalizeBareTicker(ticker);
  if (!bare || !isClusterChartTwapSymbol(bare)) return [];
  return [bare];
}

export function chartTickerSupportsTwap(ticker: string | null | undefined): boolean {
  if (!ticker?.trim()) return false;
  return resolveTwapSymbolsForChart(ticker).length > 0;
}
