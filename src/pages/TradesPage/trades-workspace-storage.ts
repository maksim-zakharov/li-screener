import type { GridSize } from '@/components/GridSizeSelector'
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
const GRID_SIZE_KEY = 'li-screener-trades-grid-size'

/** Сетка по умолчанию. */
export const TRADES_DEFAULT_GRID_SIZE: GridSize = { rows: 2, cols: 2 }

/**
 * Ограничивает размер сетки 1…10.
 */
export function clampTradesGridSize(size: GridSize): GridSize {
  const rows =
    typeof size.rows === 'number' && Number.isFinite(size.rows)
      ? Math.min(10, Math.max(1, Math.floor(size.rows)))
      : TRADES_DEFAULT_GRID_SIZE.rows
  const cols =
    typeof size.cols === 'number' && Number.isFinite(size.cols)
      ? Math.min(10, Math.max(1, Math.floor(size.cols)))
      : TRADES_DEFAULT_GRID_SIZE.cols
  return { rows, cols }
}

/**
 * Загружает размер сетки карточек.
 */
export function loadTradesGridSize(): GridSize {
  try {
    const raw = localStorage.getItem(GRID_SIZE_KEY)
    if (!raw) return { ...TRADES_DEFAULT_GRID_SIZE }
    const parsed = JSON.parse(raw) as Partial<GridSize>
    return clampTradesGridSize({
      rows: typeof parsed.rows === 'number' ? parsed.rows : TRADES_DEFAULT_GRID_SIZE.rows,
      cols: typeof parsed.cols === 'number' ? parsed.cols : TRADES_DEFAULT_GRID_SIZE.cols,
    })
  } catch {
    return { ...TRADES_DEFAULT_GRID_SIZE }
  }
}

/**
 * Сохраняет размер сетки карточек.
 */
export function saveTradesGridSize(size: GridSize): void {
  localStorage.setItem(GRID_SIZE_KEY, JSON.stringify(clampTradesGridSize(size)))
}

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
