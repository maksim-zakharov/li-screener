import type { MoexPnlScale } from '@/ClusterChart/cluster-chart-pnl-scale'
import type { ScalpingOrderbookCanvasPositionPnlBand } from '@/pages/Scalping/ScalpingOrderbookCanvas'
import type { ScalpingOrderbookPositionBar } from '@/pages/Scalping/scalping-orderbook-draw'
import type { ScalpingOrderbookBook } from '@/pages/Scalping/scalping-orderbook-types'
import {
  cassandraSecurityIdToBare,
  normalizeCassandraBareTicker,
} from '@/trade/cassandra-trade/cassandra-broker-symbol'
import { cassandraSignedVolume } from '@/trade/cassandra-trade/cassandra-positions.signalr'
import type { CassandraHubPosition } from '@/trade/cassandra-trade/cassandra-positions.types'

/** Позиция Cassandra для футера скальп-стакана. */
export interface ScalpCassandraBookPosition {
  /** Короткий тикер */
  symbol: string
  /** Сторона: buy = long, sell = short */
  side: 'buy' | 'sell'
  /** Объём, лоты */
  qty: number
  /** Средняя цена входа */
  avgPrice: number | null
}

/**
 * Позиция Cassandra для текущего тикера стакана.
 */
export function resolveScalpCassandraBookPosition(
  positions: readonly CassandraHubPosition[],
  symbol: string,
): ScalpCassandraBookPosition | null {
  const watch = normalizeCassandraBareTicker(symbol)
  if (!watch) {
    return null
  }
  for (const row of positions) {
    const bare = normalizeCassandraBareTicker(row.sn) || cassandraSecurityIdToBare(row.s)
    if (bare !== watch) {
      continue
    }
    const signed = cassandraSignedVolume(row)
    const qty = Math.abs(signed)
    if (!(qty > 0)) {
      continue
    }
    const avg = Number(row.p)
    return {
      symbol: bare,
      side: signed < 0 ? 'sell' : 'buy',
      qty,
      avgPrice: Number.isFinite(avg) && avg > 0 ? avg : null,
    }
  }
  return null
}

/**
 * Маркировочная цена: long → best bid, short → best ask.
 */
function resolveMarkPrice(
  side: 'buy' | 'sell',
  book: ScalpingOrderbookBook | null,
): number | null {
  const mark = side === 'buy' ? book?.bids[0]?.price : book?.asks[0]?.price
  if (mark == null || !Number.isFinite(mark) || !(mark > 0)) {
    return null
  }
  return mark
}

/**
 * Нереализованный PnL по средней и mark.
 */
function computeMoneyPnl(
  position: ScalpCassandraBookPosition,
  mark: number | null,
  pnlScale: MoexPnlScale | null,
): number | null {
  if (!(position.qty > 0) || position.avgPrice == null || !(position.avgPrice > 0) || mark == null) {
    return null
  }
  const priceDiff = position.side === 'buy' ? mark - position.avgPrice : position.avgPrice - mark
  if (pnlScale != null && pnlScale.priceStep > 0 && pnlScale.stepPrice > 0) {
    return (priceDiff / pnlScale.priceStep) * pnlScale.stepPrice * position.qty
  }
  return priceDiff * position.qty
}

const pnlFormatter = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
})

/**
 * Нижняя полоса позиции: средняя / лоты / PnL от текущего стакана.
 */
export function buildScalpCassandraPositionBar(
  position: ScalpCassandraBookPosition | null,
  book: ScalpingOrderbookBook | null,
  pnlScale: MoexPnlScale | null,
): ScalpingOrderbookPositionBar | null {
  if (!position || !(position.qty > 0)) {
    return null
  }
  const mark = resolveMarkPrice(position.side, book)
  const moneyPnl = computeMoneyPnl(position, mark, pnlScale)
  return {
    avgPrice: position.avgPrice != null && position.avgPrice > 0 ? position.avgPrice : 0,
    qty: position.side === 'sell' ? -position.qty : position.qty,
    pnl: moneyPnl ?? 0,
    pnlLabel: moneyPnl == null || !Number.isFinite(moneyPnl) ? '—' : pnlFormatter.format(moneyPnl),
  }
}

/**
 * Заливка лестницы от средней до mark.
 */
export function buildScalpCassandraPnlBand(
  position: ScalpCassandraBookPosition | null,
  book: ScalpingOrderbookBook | null,
): ScalpingOrderbookCanvasPositionPnlBand | null {
  if (!position || position.avgPrice == null || !(position.avgPrice > 0)) {
    return null
  }
  const mark = resolveMarkPrice(position.side, book)
  if (mark == null) {
    return null
  }
  const priceDiff = position.side === 'buy' ? mark - position.avgPrice : position.avgPrice - mark
  if (!Number.isFinite(priceDiff) || priceDiff === 0) {
    return null
  }
  return {
    lowPrice: Math.min(position.avgPrice, mark),
    highPrice: Math.max(position.avgPrice, mark),
    tone: priceDiff > 0 ? 'profit' : 'loss',
  }
}
