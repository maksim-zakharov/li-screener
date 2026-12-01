import type { Orderbook } from 'alor-api'
import type { MoexIcebergOrderbookLevel } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-iceberg-detection'

/** Глубина стакана для детекции айсберга. */
export const MOEX_SCALPING_ORDERBOOK_DEPTH = 50

/** Собирает уровни стакана Alor с указанием стороны. */
export function mapAlorBookToIcebergLevels(book: Orderbook): MoexIcebergOrderbookLevel[] {
  const levels: MoexIcebergOrderbookLevel[] = []
  for (const row of book.bids ?? []) {
    const price = row?.price
    const volume = row?.volume
    if (typeof price === 'number' && Number.isFinite(price) && typeof volume === 'number' && Number.isFinite(volume)) {
      levels.push({ price, volume, side: 'bid' })
    }
  }
  for (const row of book.asks ?? []) {
    const price = row?.price
    const volume = row?.volume
    if (typeof price === 'number' && Number.isFinite(price) && typeof volume === 'number' && Number.isFinite(volume)) {
      levels.push({ price, volume, side: 'ask' })
    }
  }
  return levels
}
