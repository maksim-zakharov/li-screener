/** Ключ localStorage высоты карточки инфо под списком. */
export const ARB_DETAILS_CARD_HEIGHT_STORAGE_KEY = 'li-screener-arb-details-card-height'

/** Высота по умолчанию, px. */
export const ARB_DETAILS_CARD_HEIGHT_DEFAULT = 340

/** Минимальная высота карточки, px. */
export const ARB_DETAILS_CARD_HEIGHT_MIN = 160

/**
 * Ограничивает высоту карточки.
 */
export function clampArbDetailsCardHeight(height: number, maxHeight?: number): number {
  const min = ARB_DETAILS_CARD_HEIGHT_MIN
  const max =
    maxHeight != null && Number.isFinite(maxHeight)
      ? Math.max(min, Math.floor(maxHeight))
      : Number.POSITIVE_INFINITY
  if (!Number.isFinite(height)) {
    return ARB_DETAILS_CARD_HEIGHT_DEFAULT
  }
  return Math.min(max, Math.max(min, Math.round(height)))
}

/**
 * Читает высоту карточки из localStorage.
 */
export function loadArbDetailsCardHeight(): number {
  try {
    const raw = localStorage.getItem(ARB_DETAILS_CARD_HEIGHT_STORAGE_KEY)
    if (!raw) {
      return ARB_DETAILS_CARD_HEIGHT_DEFAULT
    }
    return clampArbDetailsCardHeight(Number(raw))
  } catch {
    return ARB_DETAILS_CARD_HEIGHT_DEFAULT
  }
}

/**
 * Сохраняет высоту карточки.
 */
export function saveArbDetailsCardHeight(height: number): void {
  try {
    localStorage.setItem(
      ARB_DETAILS_CARD_HEIGHT_STORAGE_KEY,
      String(clampArbDetailsCardHeight(height)),
    )
  } catch {
    // ignore quota / private mode
  }
}
