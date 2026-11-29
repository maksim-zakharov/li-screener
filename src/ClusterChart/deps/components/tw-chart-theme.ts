import { readCssVar } from '@/ClusterChart/deps/lib/css-color'

/** Цвета темы графика. */
export interface TwChartThemeColors {
  background: string
  scaleText: string
  grid: string
  separator: string
  crosshair: string
  primary: string
  success: string
  destructive: string
}

export const TW_CHART_THEME_COLORS: TwChartThemeColors = {
  background: 'rgb(16, 16, 20)',
  scaleText: 'rgb(139, 139, 142)',
  grid: 'rgb(32, 33, 36)',
  separator: 'rgb(48, 48, 48)',
  crosshair: 'rgb(152, 152, 152)',
  primary: '#ff9c2e',
  success: '#24ae64',
  destructive: '#e04040',
}

/** Палитра графика из CSS (`--primary` / `--success` / `--destructive`). */
export function resolveTwChartThemeColors(
  base: TwChartThemeColors = TW_CHART_THEME_COLORS,
): TwChartThemeColors {
  return {
    ...base,
    primary: readCssVar('--primary', base.primary),
    success: readCssVar('--success', base.success),
    destructive: readCssVar('--destructive', base.destructive),
  }
}

/** Переводит цвет в `rgba(..., alpha)`. */
export function withAlpha(color: string, alpha: number): string {
  const rgbComma = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(color)
  if (rgbComma) {
    return `rgba(${rgbComma[1]}, ${rgbComma[2]}, ${rgbComma[3]}, ${alpha})`
  }
  const rgbSpace = /^rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)/.exec(color)
  if (rgbSpace) {
    return `rgba(${rgbSpace[1]}, ${rgbSpace[2]}, ${rgbSpace[3]}, ${alpha})`
  }
  const hexMatch = /^#([0-9a-f]{6})$/i.exec(color)
  if (hexMatch) {
    const hex = hexMatch[1]
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  return color
}