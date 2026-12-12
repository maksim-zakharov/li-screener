import type {
  ContextMenuOptions,
  IChartingLibraryWidget,
  PlusClickParams,
} from '@/assets/charting_library'
import {
  alertsStoreApi,
  canonicalizeAlertChartTicker,
} from '@/stores/alerts'

/**
 * Открывает «Настройки тикера» (уведомления) по цене с плюсика шкалы.
 */
export function openTickerSettingsFromPlusClick(
  params: PlusClickParams,
  fallbackSymbol: string,
  widget?: IChartingLibraryWidget | null,
): void {
  let rawSymbol = params.symbol?.trim() || ''
  if (!rawSymbol && widget) {
    try {
      rawSymbol = widget.activeChart()?.symbol?.()?.trim() || ''
    } catch {
      // ignore
    }
  }
  const fallback = fallbackSymbol.trim()
  const alertTicker = canonicalizeAlertChartTicker(rawSymbol, fallback ? [fallback] : undefined, fallback)
  if (!alertTicker) {
    return
  }
  alertsStoreApi.openAlertDialog({
    ticker: alertTicker,
    price: Number(params.price.toFixed(5)),
  })
}

/**
 * context_menu: глушим CrosshairMenuView (линия / Buy Limit / Stop).
 * Настройки открываются через onPlusClick.
 */
export function createPlusClickContextMenu(): ContextMenuOptions {
  return {
    items_processor: async (_items, _actionsFactory, params) => {
      if (params.menuName !== 'CrosshairMenuView') {
        return _items
      }
      // Пустой список — меню с лимиткой/стопом / «горизонтальная линия» не показывается.
      return []
    },
  }
}
