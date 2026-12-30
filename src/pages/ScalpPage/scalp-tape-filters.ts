import {
  DEFAULT_TRADE_CARD_FILTERS,
  normalizeTradeCardFilters,
  type TradeCardFilters,
} from '@/pages/TradesPage/trade-filters'

export const SCALP_TAPE_FILTERS_STORAGE_KEY = 'li-screener-scalp-tape-filters'

/** Событие в том же окне после сохранения фильтров ленты. */
export const SCALP_TAPE_FILTERS_CHANGE_EVENT = 'li-screener-scalp-tape-filters-change'

/**
 * Читает фильтры ленты тикера из localStorage.
 */
export function readScalpTapeFilters(symbol: string): TradeCardFilters {
  const key = symbolKey(symbol)
  if (!key) return { ...DEFAULT_TRADE_CARD_FILTERS }
  try {
    const raw = localStorage.getItem(SCALP_TAPE_FILTERS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_TRADE_CARD_FILTERS }
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return normalizeTradeCardFilters(parsed[key])
  } catch {
    return { ...DEFAULT_TRADE_CARD_FILTERS }
  }
}

/**
 * Сохраняет фильтры ленты тикера.
 */
export function writeScalpTapeFilters(symbol: string, filters: TradeCardFilters): TradeCardFilters {
  const key = symbolKey(symbol)
  const next = normalizeTradeCardFilters(filters)
  if (!key) return next
  const map = readAll()
  map[key] = next
  localStorage.setItem(SCALP_TAPE_FILTERS_STORAGE_KEY, JSON.stringify(map))
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SCALP_TAPE_FILTERS_CHANGE_EVENT))
  }
  return next
}

function readAll(): Record<string, TradeCardFilters> {
  try {
    const raw = localStorage.getItem(SCALP_TAPE_FILTERS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, TradeCardFilters> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (!key.trim()) continue
      out[key] = normalizeTradeCardFilters(value)
    }
    return out
  } catch {
    return {}
  }
}

function symbolKey(symbol: string): string {
  return symbol.trim().toUpperCase()
}
