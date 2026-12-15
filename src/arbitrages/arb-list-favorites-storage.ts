/** Ключ localStorage избранных спредов. */
export const ARB_LIST_FAVORITES_STORAGE_KEY = 'li-screener-arb-list-favorites'

/**
 * Читает тикеры избранного из localStorage.
 */
export function loadArbListFavorites(): string[] {
  try {
    const raw = localStorage.getItem(ARB_LIST_FAVORITES_STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) {
      return []
    }
    const out: string[] = []
    const seen = new Set<string>()
    for (const value of parsed) {
      if (typeof value !== 'string') {
        continue
      }
      const ticker = value.trim()
      if (!ticker || seen.has(ticker)) {
        continue
      }
      seen.add(ticker)
      out.push(ticker)
    }
    return out
  } catch {
    return []
  }
}

/**
 * Сохраняет тикеры избранного.
 */
export function saveArbListFavorites(tickers: readonly string[]): void {
  try {
    localStorage.setItem(ARB_LIST_FAVORITES_STORAGE_KEY, JSON.stringify([...tickers]))
  } catch {
    // ignore quota / private mode
  }
}
