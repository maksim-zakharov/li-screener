import type { AlorServerTwapPattern, AlorServerTwapUpdate } from '@/ClusterChart/alor-moex-types'

/**
 * Сливает обновление по символу в общий список.
 */
export function mergeTwapUpdate(
  prev: readonly AlorServerTwapPattern[],
  update: AlorServerTwapUpdate,
): AlorServerTwapPattern[] {
  const others = prev.filter((item) => item.symbol !== update.symbol)
  const next = [...others, ...update.items.map((item) => ({ ...item, symbol: update.symbol }))]
  next.sort((a, b) => a.startTime - b.startTime || a.symbol.localeCompare(b.symbol))
  return next
}
