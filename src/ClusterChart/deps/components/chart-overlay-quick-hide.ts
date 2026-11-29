import { create } from 'zustand'

/** Быстрое скрытие оверлеев (упрощённо для кластеров). */
interface ChartOverlayQuickHideStore {
  byTicker: Record<string, Partial<Record<string, boolean>>>
}

export const useChartOverlayQuickHideStore = create<ChartOverlayQuickHideStore>()(() => ({
  byTicker: {},
}))

/** Скрыт ли оверлей для тикера. */
export function isChartOverlayQuickHidden(
  _byTicker: ChartOverlayQuickHideStore['byTicker'],
  _ticker: string,
  _id: string,
): boolean {
  return false
}