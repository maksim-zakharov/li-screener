/** Ширина (px): ниже — портретный мобильный вид, как `useIsMobile`. */
export const PERPDEX_COMPACT_MAX_WIDTH = 768

/** Высота (px): ландшафт телефона, включая новые iPhone. */
export const PERPDEX_PHONE_LANDSCAPE_MAX_HEIGHT = 520

/** Ширина (px): верхняя граница ландшафта телефона (iPhone Pro Max ~956). */
export const PERPDEX_PHONE_LANDSCAPE_MAX_WIDTH = 1100

/**
 * Компактный layout PerpDex: портрет до 768px или ландшафт телефона.
 * Десктопный ряд «список 360 + график + стаканы 320» на айфоне не помещается.
 */
export function isPerpDexCompactLayout(width: number, height: number): boolean {
  if (width < PERPDEX_COMPACT_MAX_WIDTH) {
    return true
  }
  return height < PERPDEX_PHONE_LANDSCAPE_MAX_HEIGHT && width < PERPDEX_PHONE_LANDSCAPE_MAX_WIDTH
}

/**
 * Ландшафт компактного layout: стаканы удобнее рядом, а не столбиком.
 */
export function isPerpDexCompactLandscape(width: number, height: number): boolean {
  return isPerpDexCompactLayout(width, height) && width > height
}
