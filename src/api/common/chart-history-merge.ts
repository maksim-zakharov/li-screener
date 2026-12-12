import type { HistoryObject } from 'alor-api'

/**
 * Нормализует ответ getChartData / REST: массив свечей или `{ history }`.
 */
export function normalizeChartHistoryPayload(result: unknown): HistoryObject[] {
  if (Array.isArray(result)) {
    return result as HistoryObject[]
  }
  if (result != null && typeof result === 'object') {
    const history = (result as { history?: unknown }).history
    if (Array.isArray(history)) {
      return history as HistoryObject[]
    }
  }
  return []
}
