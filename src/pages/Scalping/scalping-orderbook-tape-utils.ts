// @ts-nocheck
import type {
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
  ScalpingOrderbookTradeSide,
} from './scalping-orderbook-types'

/** Окно агрегации сделок в шарик, мс. */
export const SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS = 200

/** Длительность плавной отрисовки ленты, мс. */
export const SCALPING_ORDERBOOK_SMOOTH_MS = 50

export const SCALPING_ORDERBOOK_MAX_CLUSTERS = 80

export type ScalpingOrderbookQtyFormat = 'compact' | 'exact'

/** Состояние анимации позиций шариков ленты. */
export interface ScalpingOrderbookTapeAnimState {
  positions: Map<string, { x: number; cy: number }>
  transitions: Map<
    string,
    { fromX: number; toX: number; fromCy: number; toCy: number; startMs: number }
  >
}

export function createScalpingOrderbookTapeAnimState(): ScalpingOrderbookTapeAnimState {
  return { positions: new Map(), transitions: new Map() }
}

function clusterKey(timeMs: number, side: ScalpingOrderbookTradeSide, aggregateMs: number): string {
  const bucket = Math.floor(timeMs / aggregateMs) * aggregateMs
  return `${bucket}|${side}`
}

/** Вмерживает сделки в кластеры по окну aggregateMs. */
export function mergeScalpingOrderbookTradeClusters(
  prev: readonly ScalpingOrderbookTradeCluster[],
  incoming: readonly ScalpingOrderbookTrade[],
  aggregateMs: number = SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS,
  maxClusters: number = SCALPING_ORDERBOOK_MAX_CLUSTERS,
): ScalpingOrderbookTradeCluster[] {
  const windowMs =
    Number.isFinite(aggregateMs) && aggregateMs >= 0
      ? aggregateMs === 0
        ? 1
        : aggregateMs
      : SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS
  const map = new Map<string, ScalpingOrderbookTradeCluster>()
  let nextOrd = 0
  for (const c of prev) {
    const firstTimeMs = c.firstTimeMs > 0 ? c.firstTimeMs : c.timeMs
    const firstOrd = c.firstOrd != null && Number.isFinite(c.firstOrd) ? c.firstOrd : nextOrd
    nextOrd = Math.max(nextOrd, firstOrd + 1)
    map.set(clusterKey(c.timeMs, c.side, windowMs), { ...c, firstTimeMs, firstOrd })
  }
  for (const t of incoming) {
    const key = clusterKey(t.timeMs, t.side, windowMs)
    const bucket = Math.floor(t.timeMs / windowMs) * windowMs
    const quoteQty = Number.isFinite(t.quoteQty) && t.quoteQty > 0 ? t.quoteQty : t.qty * t.price
    const existing = map.get(key)
    if (existing == null) {
      map.set(key, {
        timeMs: bucket,
        firstTimeMs: t.timeMs,
        firstOrd: nextOrd,
        side: t.side,
        qty: t.qty,
        quoteQty,
        minPrice: t.price,
        maxPrice: t.price,
        count: 1,
      })
      nextOrd += 1
      continue
    }
    existing.qty += t.qty
    existing.quoteQty += quoteQty
    existing.count += 1
    if (t.timeMs < existing.firstTimeMs) {
      existing.firstTimeMs = t.timeMs
      existing.firstOrd = nextOrd
      nextOrd += 1
    }
    if (t.price < existing.minPrice) existing.minPrice = t.price
    if (t.price > existing.maxPrice) existing.maxPrice = t.price
  }
  const sorted = [...map.values()].sort(compareScalpingOrderbookTapeClusters)
  if (!(maxClusters > 0)) return sorted
  return sorted.slice(-maxClusters)
}

export function compareScalpingOrderbookTapeClusters(
  a: ScalpingOrderbookTradeCluster,
  b: ScalpingOrderbookTradeCluster,
): number {
  const aFirst = a.firstTimeMs > 0 ? a.firstTimeMs : a.timeMs
  const bFirst = b.firstTimeMs > 0 ? b.firstTimeMs : b.timeMs
  if (aFirst !== bFirst) return aFirst - bFirst
  const aOrd = a.firstOrd != null && Number.isFinite(a.firstOrd) ? a.firstOrd : 0
  const bOrd = b.firstOrd != null && Number.isFinite(b.firstOrd) ? b.firstOrd : 0
  if (aOrd !== bOrd) return aOrd - bOrd
  if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs
  return a.side.localeCompare(b.side)
}

function trimZeros(s: string): string {
  return s.replace(/\.0+$/, '').replace(/(\.[0-9]*?)0+$/, '$1')
}

function formatScalpingOrderbookQty(qty: number): string {
  if (!(Number.isFinite(qty) && qty > 0)) return ''
  const abs = Math.floor(Math.abs(qty))
  if (abs >= 1_000_000) {
    const n = abs / 1_000_000
    return `${trimZeros(n >= 10 ? n.toFixed(0) : n.toFixed(1))}M`
  }
  if (abs >= 1_000) {
    const n = abs / 1_000
    return `${trimZeros(n >= 10 ? n.toFixed(0) : n.toFixed(1))}K`
  }
  return String(abs)
}

function formatScalpingOrderbookQtyExact(qty: number): string {
  if (!(Number.isFinite(qty) && qty > 0)) return ''
  const abs = Math.floor(Math.abs(qty))
  return abs > 0 ? String(abs) : ''
}

export function formatScalpingOrderbookQtyByMode(
  qty: number,
  mode: ScalpingOrderbookQtyFormat = 'compact',
): string {
  return mode === 'exact' ? formatScalpingOrderbookQtyExact(qty) : formatScalpingOrderbookQty(qty)
}