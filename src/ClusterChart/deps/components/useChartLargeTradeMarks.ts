import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types'

/** Фильтр server sizes по тикеру и мин. объёму. */
export function filterSizesForChartTicker(
  sizes: readonly AlorServerSizeHit[],
  ticker: string,
  minVolume: number,
): AlorServerSizeHit[] {
  const sym = ticker.trim().toUpperCase()
  if (!sym) return []
  return sizes.filter((hit) => {
    if (hit.symbol.trim().toUpperCase() !== sym) return false
    if (minVolume > 0 && !(hit.qty >= minVolume)) return false
    return hit.qty > 0
  })
}