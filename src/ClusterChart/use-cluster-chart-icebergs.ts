import type { ClusterChartTrade } from '@/ClusterChart/cluster-chart-types'

/** Уровень айсберга для подсветки кластеров. */
export interface ClusterChartIcebergLevel {
  price: number
  volume: number
  side?: 'bid' | 'ask'
  sweepVolume?: number
  sweepMinPrice?: number
  sweepMaxPrice?: number
  fromMs?: number
  toMs?: number
}

/** Маркер подсветки ячейки. */
export interface ClusterChartIcebergMark {
  price: number
  side?: 'bid' | 'ask'
  volume?: number
  sweepVolume?: number
  sweepMinPrice?: number
  sweepMaxPrice?: number
  fromMs?: number
  toMs?: number
}

/** Live ice по стакану — в li-screener пока выключено. */
export function useClusterChartIcebergLevels(_opts: {
  symbol: string
  enabled: boolean
}): readonly ClusterChartIcebergLevel[] {
  return []
}

export function useClusterChartIcebergPrices(opts: {
  symbol: string
  enabled: boolean
  minVolume: number
}): number[] {
  const levels = useClusterChartIcebergLevels({ symbol: opts.symbol, enabled: opts.enabled })
  return filterClusterChartIcebergLevels(levels, opts.minVolume).map((l) => l.price)
}

export function filterClusterChartIcebergLevels(
  levels: readonly ClusterChartIcebergLevel[],
  minVolume: number,
): ClusterChartIcebergLevel[] {
  if (minVolume <= 0) return [...levels]
  return levels.filter((l) => l.volume >= minVolume)
}

export function mapClusterChartIcebergLevelsToMarks(
  levels: readonly ClusterChartIcebergLevel[],
): ClusterChartIcebergMark[] {
  return levels.map((l) => ({
    price: l.price,
    side: l.side,
    volume: l.volume,
    sweepVolume: l.sweepVolume,
    sweepMinPrice: l.sweepMinPrice,
    sweepMaxPrice: l.sweepMaxPrice,
    fromMs: l.fromMs,
    toMs: l.toMs,
  }))
}

export function collectClusterChartTapeIcebergLevels(
  _symbol: string,
  _trades: readonly ClusterChartTrade[],
): ClusterChartIcebergLevel[] {
  return []
}

export function collectClusterChartIcebergLevelsFromDetections(): ClusterChartIcebergLevel[] {
  return []
}