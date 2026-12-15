import {
  DEFAULT_TRADE_CARD_FILTERS,
  normalizeTradeCardFilters,
  type TradeCardFilters,
} from '@/pages/TradesPage/trade-filters'

/** Карточка в рабочем пространстве «Сделки». */
export interface TradesWorkspaceItem {
  /** Тикер */
  symbol: string
  /** Подпись */
  title: string
  /** Фильтры ленты */
  filters: TradeCardFilters
}

const STORAGE_KEY = 'li-screener-trades-workspace'

/**
 * Загружает карточки рабочего пространства из localStorage.
 */
export function loadTradesWorkspace(): TradesWorkspaceItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []

    const out: TradesWorkspaceItem[] = []
    const seen = new Set<string>()
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      if (typeof record.symbol !== 'string') continue
      const symbol = record.symbol.trim()
      if (!symbol) continue
      const key = symbol.toUpperCase()
      if (seen.has(key)) continue
      seen.add(key)
      const title =
        typeof record.title === 'string' && record.title.trim()
          ? record.title.trim()
          : symbol
      out.push({
        symbol,
        title,
        filters: normalizeTradeCardFilters(record.filters),
      })
    }
    return out
  } catch {
    return []
  }
}

/**
 * Сохраняет карточки рабочего пространства.
 */
export function saveTradesWorkspace(items: readonly TradesWorkspaceItem[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
}

/**
 * Фильтры по умолчанию для новой карточки.
 */
export function createDefaultTradeFilters(): TradeCardFilters {
  return { ...DEFAULT_TRADE_CARD_FILTERS }
}
