/** Ключ localStorage: TWAP SI на графиках арбитражей. */
export const ARB_SI_TWAP_SETTINGS_STORAGE_KEY = 'li-screener-arb-si-twap'

/** Событие смены настройки TWAP SI. */
export const ARB_SI_TWAP_SETTINGS_CHANGED_EVENT = 'li-screener-arb-si-twap-changed'

/**
 * Включена ли подгрузка TWAP SI на графиках арбитражей.
 * По умолчанию выключено.
 */
export function loadArbSiTwapEnabled(): boolean {
  try {
    return localStorage.getItem(ARB_SI_TWAP_SETTINGS_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Сохраняет флаг TWAP SI и уведомляет графики.
 */
export function saveArbSiTwapEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(ARB_SI_TWAP_SETTINGS_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // ignore quota / private mode
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ARB_SI_TWAP_SETTINGS_CHANGED_EVENT))
  }
}
