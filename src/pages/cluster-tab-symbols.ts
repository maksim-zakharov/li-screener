/**
 * Вкладки «Кластера»: квартальные 3.27, спот CNY и вечные USDRUBF / CNYRUBF.
 */
export const CLUSTER_TAB_SYMBOLS = [
  'SI-3.27',
  'CNY-3.27',
  'EU-3.27',
  'CNYRUB_TOM',
  'CNY000000TOD',
  'USDRUBF',
  'CNYRUBF',
] as const

export type ClusterTabSymbol = (typeof CLUSTER_TAB_SYMBOLS)[number]

const CLUSTER_TAB_SYMBOL_SET = new Set<string>(CLUSTER_TAB_SYMBOLS)

/** Экспирированные 12.26 → следующий квартал на вкладках кластеров. */
const CLUSTER_TAB_EXPIRED_MAP: Record<string, ClusterTabSymbol> = {
  'SI-12.26': 'SI-3.27',
  'CNY-12.26': 'CNY-3.27',
  'EU-12.26': 'EU-3.27',
}

/**
 * Тикер вкладки «Кластера»: актуальный пресет, иначе маппинг с 12.26, иначе первая вкладка.
 */
export function resolveClusterTabSymbol(raw: string | null | undefined): ClusterTabSymbol {
  const symbol = raw?.trim() ?? ''
  if (CLUSTER_TAB_SYMBOL_SET.has(symbol)) {
    return symbol as ClusterTabSymbol
  }
  return CLUSTER_TAB_EXPIRED_MAP[symbol] ?? CLUSTER_TAB_SYMBOLS[0]
}
