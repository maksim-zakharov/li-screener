import {
  isScalpNarrowOverlayKind,
  isScalpOverlayKind,
  type ScalpChartDockSide,
  type ScalpChartFloatLayout,
  type ScalpChartLayout,
  type ScalpWidget,
} from '@/pages/ScalpPage/scalp-workspace-storage'

/** Минимальная ширина окна графика. */
export const SCALP_CHART_MIN_W = 180
/** Минимальная высота окна графика. */
export const SCALP_CHART_MIN_H = 180
/** Ширина нового плавающего окна. */
export const SCALP_CHART_DEFAULT_W = 520
/** Высота нового плавающего окна. */
export const SCALP_CHART_DEFAULT_H = 340
/** Ширина графика слева/справа от стакана. */
export const SCALP_CHART_DOCK_SIDE_SIZE = 420
/** Высота графика сверху/снизу от стакана. */
export const SCALP_CHART_DOCK_STACK_SIZE = 260
/** Минимальная ширина окна TWAP. */
export const SCALP_TWAP_MIN_W = 160
/** Минимальная высота окна TWAP. */
export const SCALP_TWAP_MIN_H = 160
/** Ширина нового окна TWAP. */
export const SCALP_TWAP_DEFAULT_W = 320
/** Высота нового окна TWAP. */
export const SCALP_TWAP_DEFAULT_H = 360
/** z-index пристыкованного графика: ниже плавающих окон. */
export const SCALP_DOCKED_CHART_Z = 1

/** Размер холста вкладки. */
export interface ScalpWorkspaceSize {
  /** Ширина */
  width: number
  /** Высота */
  height: number
}

/**
 * Стартовая раскладка нового графика: каскад поверх холста.
 */
export function createDefaultScalpChartFloatLayout(
  existingChartCount: number,
  z: number,
): ScalpChartFloatLayout {
  const offset = (existingChartCount % 6) * 24
  return {
    mode: 'float',
    x: 72 + offset,
    y: 56 + offset,
    w: SCALP_CHART_DEFAULT_W,
    h: SCALP_CHART_DEFAULT_H,
    z,
  }
}

/**
 * Стартовая раскладка нового окна TWAP.
 */
export function createDefaultScalpTwapFloatLayout(
  existingWindowCount: number,
  z: number,
): ScalpChartFloatLayout {
  const offset = (existingWindowCount % 6) * 24
  return {
    mode: 'float',
    x: 96 + offset,
    y: 72 + offset,
    w: SCALP_TWAP_DEFAULT_W,
    h: SCALP_TWAP_DEFAULT_H,
    z,
  }
}

/**
 * Следующий z-index поверх остальных плавающих окон.
 */
export function nextScalpChartZ(widgets: readonly ScalpWidget[]): number {
  let maxZ = 1
  for (const widget of widgets) {
    if (!isScalpOverlayKind(widget.kind)) continue
    const layout = widget.chartLayout
    if (layout?.mode === 'float' && layout.z > maxZ) maxZ = layout.z
  }
  return maxZ + 1
}

/**
 * Держит плавающее окно в пределах холста, шапка остаётся доступной.
 */
export function clampScalpChartFloatLayout(
  layout: ScalpChartFloatLayout,
  size: ScalpWorkspaceSize,
  minW = SCALP_CHART_MIN_W,
  minH = SCALP_CHART_MIN_H,
): ScalpChartFloatLayout {
  const width = Math.max(0, size.width)
  const height = Math.max(0, size.height)
  const w = clamp(layout.w, minW, Math.max(minW, width))
  const h = clamp(layout.h, minH, Math.max(minH, height))
  const maxX = Math.max(0, width - 80)
  const maxY = Math.max(0, height - 32)
  return {
    mode: 'float',
    x: clamp(layout.x, 0, maxX),
    y: clamp(layout.y, 0, maxY),
    w,
    h,
    z: layout.z,
  }
}

/**
 * Размер пристыковки по умолчанию.
 */
export function defaultScalpChartDockSize(side: ScalpChartDockSide): number {
  return side === 'left' || side === 'right' ? SCALP_CHART_DOCK_SIDE_SIZE : SCALP_CHART_DOCK_STACK_SIZE
}

/**
 * Размер пристыковки TWAP и ленты: уже графика, как плавающее окно.
 */
export function defaultScalpTwapDockSize(side: ScalpChartDockSide): number {
  return side === 'left' || side === 'right' ? SCALP_TWAP_DEFAULT_W : SCALP_CHART_DOCK_STACK_SIZE
}

/**
 * Графики, TWAP и лента, пристыкованные к стакану с указанной стороны.
 */
export function listDockedScalpCharts(
  widgets: readonly ScalpWidget[],
  orderbookId: string,
  side: ScalpChartDockSide,
  draggingChartId: string | null,
): ScalpWidget[] {
  return widgets.filter((widget) => {
    if (!isScalpOverlayKind(widget.kind) || widget.id === draggingChartId) return false
    const layout = widget.chartLayout
    return layout?.mode === 'dock' && layout.orderbookId === orderbookId && layout.side === side
  })
}

/**
 * Плавающие графики и тот, который сейчас тащат.
 */
export function listFloatingScalpCharts(
  widgets: readonly ScalpWidget[],
  draggingChartId: string | null,
): ScalpWidget[] {
  return widgets.filter((widget) => {
    if (widget.kind !== 'chart') return false
    if (widget.id === draggingChartId) return true
    return widget.chartLayout?.mode !== 'dock'
  })
}

/**
 * Если стакан закрыли — график, TWAP или лента снова становится плавающим.
 */
export function undockChartsForMissingOrderbooks(widgets: readonly ScalpWidget[]): ScalpWidget[] {
  const orderbookIds = new Set(widgets.filter((widget) => widget.kind === 'orderbook').map((widget) => widget.id))
  let overlayIndex = 0
  return widgets.map((widget) => {
    if (!isScalpOverlayKind(widget.kind)) return widget
    const layout = widget.chartLayout
    if (layout?.mode === 'dock' && !orderbookIds.has(layout.orderbookId)) {
      const next = isScalpNarrowOverlayKind(widget.kind)
        ? createDefaultScalpTwapFloatLayout(overlayIndex, overlayIndex + 2)
        : createDefaultScalpChartFloatLayout(overlayIndex, overlayIndex + 2)
      overlayIndex += 1
      return { ...widget, chartLayout: next }
    }
    overlayIndex += 1
    return widget
  })
}

/**
 * Раскладка графика или плавающее окно по умолчанию.
 */
export function resolveScalpChartLayout(widget: ScalpWidget, fallbackZ: number): ScalpChartLayout {
  return widget.chartLayout ?? createDefaultScalpChartFloatLayout(0, fallbackZ)
}

/**
 * Namespace layout скальп-графика: отдельно от общего TV и свой на тикер.
 */
export function scalpChartLayoutNamespace(symbol: string): string {
  const normalized = symbol.trim().toUpperCase().replace(/[^A-Z0-9._-]+/g, '_')
  return `scalp-${normalized || 'UNKNOWN'}`
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

const DOCK_SIDES: readonly ScalpChartDockSide[] = ['left', 'right', 'top', 'bottom']

/** Читает цель пристыковки из элемента под курсором. */
export function readScalpDockTarget(
  clientX: number,
  clientY: number,
): { orderbookId: string; side: ScalpChartDockSide } | null {
  const node = document.elementFromPoint(clientX, clientY)
  if (!(node instanceof Element)) return null
  const button = node.closest('[data-scalp-dock-side]')
  if (!(button instanceof HTMLElement)) return null
  const orderbookId = button.dataset.scalpDockOrderbook?.trim() ?? ''
  const side = button.dataset.scalpDockSide
  if (!orderbookId || !isDockSide(side)) return null
  return { orderbookId, side }
}

function isDockSide(value: string | undefined): value is ScalpChartDockSide {
  return value != null && (DOCK_SIDES as readonly string[]).includes(value)
}
