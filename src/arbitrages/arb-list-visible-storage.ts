/** Ключ localStorage видимости списка арбитражей на десктопе. */
export const ARB_LIST_VISIBLE_STORAGE_KEY = 'li-screener-arb-list-visible'

/**
 * Читает видимость списка. По умолчанию список открыт.
 */
export function loadArbListVisible(): boolean {
  try {
    const raw = localStorage.getItem(ARB_LIST_VISIBLE_STORAGE_KEY)
    if (raw == null) {
      return true
    }
    return raw !== '0'
  } catch {
    return true
  }
}

/**
 * Сохраняет видимость списка.
 */
export function saveArbListVisible(visible: boolean): void {
  try {
    localStorage.setItem(ARB_LIST_VISIBLE_STORAGE_KEY, visible ? '1' : '0')
  } catch {
    // ignore quota / private mode
  }
}
