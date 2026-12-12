/**
 * Вкладки «Кластера» — те же инструменты, что `/scalping-si` на crypto-spreads.
 */
export const CLUSTER_TAB_SYMBOLS = [
  'SI-12.26',
  'SI-3.27',
  'CNY-12.26',
  'CNY-3.27',
  'EU-12.26',
  'EU-3.27',
  'CNYRUB_TOM',
  'CNY000000TOD',
  'USDRUBF',
  'CNYRUBF',
] as const

export type ClusterTabSymbol = (typeof CLUSTER_TAB_SYMBOLS)[number]
