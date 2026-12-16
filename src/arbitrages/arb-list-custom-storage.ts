/** Ключ localStorage кастомных спредов. */
export const ARB_LIST_CUSTOM_STORAGE_KEY = 'li-screener-arb-list-custom'

/**
 * Читает тикеры кастомных спредов из localStorage.
 */
export function loadArbListCustom(): string[] {
  try {
    const raw = localStorage.getItem(ARB_LIST_CUSTOM_STORAGE_KEY)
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
 * Сохраняет тикеры кастомных спредов.
 */
export function saveArbListCustom(tickers: readonly string[]): void {
  try {
    const out: string[] = []
    const seen = new Set<string>()
    for (const value of tickers) {
      const ticker = value.trim()
      if (!ticker || seen.has(ticker)) {
        continue
      }
      seen.add(ticker)
      out.push(ticker)
    }
    localStorage.setItem(ARB_LIST_CUSTOM_STORAGE_KEY, JSON.stringify(out))
  } catch {
    // ignore quota / private mode
  }
}

/**
 * Добавляет тикер в кастомные (без дублей). Возвращает новый список.
 */
export function addArbListCustom(tickers: readonly string[], ticker: string): string[] {
  const next = [...tickers]
  const trimmed = ticker.trim()
  if (!trimmed || next.includes(trimmed)) {
    return next
  }
  next.push(trimmed)
  saveArbListCustom(next)
  return next
}

/**
 * Удаляет тикер из кастомных. Возвращает новый список.
 */
export function removeArbListCustom(tickers: readonly string[], ticker: string): string[] {
  const trimmed = ticker.trim()
  const next = tickers.filter((item) => item !== trimmed)
  if (next.length === tickers.length) {
    return [...tickers]
  }
  saveArbListCustom(next)
  return next
}
