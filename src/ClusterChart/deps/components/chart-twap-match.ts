/** MOEX-тикеры с клиентской TWAP-детекцией на кластерах. */
const MOEX_TWAP_SYMBOLS = new Set([
  'CNYRUB_TOM',
  'CNY000000TOD',
  'SI-12.26',
  'SI-3.27',
  'EU-12.26',
  'EU-3.27',
  'USDRUBF',
  'EURRUBF',
  'CNYRUBF',
  'SBER',
  'GAZR',
  'LKOH',
])

function normalizeBareTicker(ticker: string): string {
  const part = ticker.split('/')[0] ?? ticker
  const colon = part.lastIndexOf(':')
  const bare = colon >= 0 ? part.slice(colon + 1) : part
  return bare.trim().toUpperCase()
}

export function resolveTwapSymbolsForChart(
  ticker: string,
  _compareTicker?: string,
): string[] {
  const bare = normalizeBareTicker(ticker)
  if (!bare) return []
  return MOEX_TWAP_SYMBOLS.has(bare) ? [bare] : []
}

export function chartTickerSupportsTwap(ticker: string | null | undefined): boolean {
  if (!ticker?.trim()) return false
  return resolveTwapSymbolsForChart(ticker).length > 0
}