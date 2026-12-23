/** Ключ localStorage высоты панели позиций под графиком. */
export const ARB_POSITIONS_PANEL_HEIGHT_STORAGE_KEY = 'li-screener-arb-positions-panel-height'

/** Высота по умолчанию, px. */
export const ARB_POSITIONS_PANEL_HEIGHT_DEFAULT = 220

/** Минимальная высота панели, px. */
export const ARB_POSITIONS_PANEL_HEIGHT_MIN = 120

/**
 * Ограничивает высоту панели позиций.
 */
export function clampArbPositionsPanelHeight(height: number, maxHeight?: number): number {
  const min = ARB_POSITIONS_PANEL_HEIGHT_MIN
  const max =
    maxHeight != null && Number.isFinite(maxHeight)
      ? Math.max(min, Math.floor(maxHeight))
      : Number.POSITIVE_INFINITY
  if (!Number.isFinite(height)) {
    return ARB_POSITIONS_PANEL_HEIGHT_DEFAULT
  }
  return Math.min(max, Math.max(min, Math.round(height)))
}

/**
 * Читает высоту панели позиций из localStorage.
 */
export function loadArbPositionsPanelHeight(): number {
  try {
    const raw = localStorage.getItem(ARB_POSITIONS_PANEL_HEIGHT_STORAGE_KEY)
    if (!raw) {
      return ARB_POSITIONS_PANEL_HEIGHT_DEFAULT
    }
    return clampArbPositionsPanelHeight(Number(raw))
  } catch {
    return ARB_POSITIONS_PANEL_HEIGHT_DEFAULT
  }
}

/**
 * Сохраняет высоту панели позиций.
 */
export function saveArbPositionsPanelHeight(height: number): void {
  try {
    localStorage.setItem(
      ARB_POSITIONS_PANEL_HEIGHT_STORAGE_KEY,
      String(clampArbPositionsPanelHeight(height)),
    )
  } catch {
    // ignore quota / private mode
  }
}
