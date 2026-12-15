import type { AggregatedTradeRow, TradeSide } from '@/pages/TradesPage/aggregate-trades'

/** Фильтр стороны в ленте. */
export type TradeSideFilter = 'all' | TradeSide

/** Фильтры сделок карточки. */
export interface TradeCardFilters {
  /** Сторона: все / buy / sell */
  side: TradeSideFilter
  /** Мин. объём агрегата (0 — без фильтра) */
  minQty: number
}

export const DEFAULT_TRADE_CARD_FILTERS: TradeCardFilters = {
  side: 'all',
  minQty: 0,
}

/**
 * Нормализует фильтры из storage / UI.
 */
export function normalizeTradeCardFilters(raw: unknown): TradeCardFilters {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_TRADE_CARD_FILTERS }
  }
  const record = raw as Record<string, unknown>
  const sideRaw = String(record.side ?? 'all').toLowerCase()
  const side: TradeSideFilter =
    sideRaw === 'buy' || sideRaw === 'sell' ? sideRaw : 'all'
  const minQtyRaw =
    typeof record.minQty === 'number' ? record.minQty : Number.parseFloat(String(record.minQty ?? ''))
  const minQty = Number.isFinite(minQtyRaw) && minQtyRaw > 0 ? minQtyRaw : 0
  return { side, minQty }
}

/**
 * Есть ли активные фильтры (не дефолт).
 */
export function hasActiveTradeFilters(filters: TradeCardFilters): boolean {
  return filters.side !== 'all' || filters.minQty > 0
}

/**
 * Применяет фильтры к агрегированным строкам.
 */
export function applyTradeCardFilters(
  rows: readonly AggregatedTradeRow[],
  filters: TradeCardFilters,
): AggregatedTradeRow[] {
  const minQty = filters.minQty > 0 ? filters.minQty : 0
  const side = filters.side
  if (side === 'all' && !(minQty > 0)) {
    return rows.slice()
  }
  return rows.filter((row) => {
    if (side !== 'all' && row.side !== side) return false
    if (minQty > 0 && row.qty < minQty) return false
    return true
  })
}
