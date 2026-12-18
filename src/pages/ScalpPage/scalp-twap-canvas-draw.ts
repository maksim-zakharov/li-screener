import { readCssVar } from '@/lib/css-color'
import { resolveOrderbookSideColors } from '@/pages/Scalping/orderbook-side-colors'
import {
  formatScalpTwapQty,
  formatScalpTwapStep,
  formatScalpTwapTime,
  type ScalpTwapFlatRow,
} from '@/pages/ScalpPage/scalp-twap-table'
import {
  prepareScalpingOrderbookCanvasContext,
  syncScalpingOrderbookCanvasSize,
} from '@/pages/Scalping/scalping-orderbook-draw'

/** Высота шапки таблицы, px. */
export const SCALP_TWAP_HEADER_H = 18
/** Высота строки робота, px. */
export const SCALP_TWAP_ROW_H = 16
/** Горизонтальный padding ячейки, px. */
export const SCALP_TWAP_PAD_X = 6

/** Тема canvas-таблицы TWAP. */
export interface ScalpTwapCanvasTheme {
  /** Фон окна */
  card: string
  /** Фон шапки */
  headerBg: string
  /** Текст шапки */
  headerFg: string
  /** Основной текст */
  fg: string
  /** Приглушённый текст пустого состояния */
  muted: string
  /** Линии */
  border: string
  /** Фон покупки */
  buyBg: string
  /** Фон продажи */
  sellBg: string
}

/**
 * Высота контента: шапка + строки.
 */
export function scalpTwapContentHeight(rowCount: number): number {
  return SCALP_TWAP_HEADER_H + Math.max(0, rowCount) * SCALP_TWAP_ROW_H
}

/**
 * Максимальный scrollTop, чтобы последняя строка была видна.
 */
export function maxScalpTwapScroll(rowCount: number, viewHeight: number): number {
  return Math.max(0, scalpTwapContentHeight(rowCount) - Math.max(0, viewHeight))
}

/**
 * Держит scroll в пределах списка.
 */
export function clampScalpTwapScroll(scrollY: number, rowCount: number, viewHeight: number): number {
  const max = maxScalpTwapScroll(rowCount, viewHeight)
  if (!Number.isFinite(scrollY)) return 0
  return Math.min(max, Math.max(0, scrollY))
}

/**
 * Тема из CSS страницы.
 */
export function resolveScalpTwapCanvasTheme(el: Element | null): ScalpTwapCanvasTheme {
  const sides = resolveOrderbookSideColors(el)
  return {
    card: readCssVar('--card', '#131317', el),
    headerBg: readCssVar('--muted', '#1c1c22', el),
    headerFg: readCssVar('--muted-foreground', '#adb1b8', el),
    fg: readCssVar('--foreground', '#f4f4f5', el),
    muted: readCssVar('--muted-foreground', '#adb1b8', el),
    border: readCssVar('--border', '#2a2a32', el),
    buyBg: sides.buyBg,
    sellBg: sides.sellBg,
  }
}

/**
 * Рисует таблицу TWAP: шапка, цветные строки, rowspan шага.
 */
export function drawScalpTwapCanvas(
  canvas: HTMLCanvasElement,
  rows: readonly ScalpTwapFlatRow[],
  scrollY: number,
  emptyText: string,
  theme: ScalpTwapCanvasTheme,
): void {
  const cssW = Math.max(1, canvas.clientWidth || canvas.parentElement?.clientWidth || 1)
  const cssH = Math.max(1, canvas.clientHeight || canvas.parentElement?.clientHeight || 1)
  const { dpr } = syncScalpingOrderbookCanvasSize(canvas, cssW, cssH)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  prepareScalpingOrderbookCanvasContext(ctx, dpr)

  ctx.fillStyle = theme.card
  ctx.fillRect(0, 0, cssW, cssH)

  const timeW = Math.round(cssW * 0.42)
  const qtyW = Math.round(cssW * 0.28)
  const bodyTop = SCALP_TWAP_HEADER_H
  const bodyH = Math.max(0, cssH - bodyTop)
  const clampedScroll = clampScalpTwapScroll(scrollY, rows.length, cssH)

  ctx.save()
  ctx.beginPath()
  ctx.rect(0, bodyTop, cssW, bodyH)
  ctx.clip()

  if (rows.length === 0) {
    ctx.fillStyle = theme.muted
    ctx.font = '11px sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(emptyText, SCALP_TWAP_PAD_X, bodyTop + 14)
  } else {
    const first = Math.max(0, Math.floor(clampedScroll / SCALP_TWAP_ROW_H) - 1)
    const last = Math.min(rows.length, Math.ceil((clampedScroll + bodyH) / SCALP_TWAP_ROW_H) + 1)
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
    ctx.textBaseline = 'middle'

    for (let index = first; index < last; index += 1) {
      const item = rows[index]
      if (!item) continue
      const y = bodyTop + index * SCALP_TWAP_ROW_H - clampedScroll
      ctx.fillStyle = item.row.side === 'buy' ? theme.buyBg : theme.sellBg
      ctx.fillRect(0, y, cssW, SCALP_TWAP_ROW_H)
      ctx.fillStyle = theme.fg
      ctx.textAlign = 'left'
      ctx.fillText(formatScalpTwapTime(item.row.timeMs), SCALP_TWAP_PAD_X, y + SCALP_TWAP_ROW_H / 2)
      ctx.textAlign = 'right'
      ctx.fillText(formatScalpTwapQty(item.row.qty), timeW + qtyW - SCALP_TWAP_PAD_X, y + SCALP_TWAP_ROW_H / 2)
      ctx.strokeStyle = theme.border
      ctx.globalAlpha = 0.45
      ctx.beginPath()
      ctx.moveTo(0, y + SCALP_TWAP_ROW_H - 0.5)
      ctx.lineTo(cssW, y + SCALP_TWAP_ROW_H - 0.5)
      ctx.stroke()
      ctx.globalAlpha = 1
    }

    const drawnSteps = new Set<number>()
    for (let index = first; index < last; index += 1) {
      const item = rows[index]
      if (!item) continue
      const groupStart = index - item.groupOffset
      if (drawnSteps.has(groupStart)) continue
      drawnSteps.add(groupStart)
      const group = rows[groupStart]
      if (!group || group.stepSec == null) continue
      const groupTop = bodyTop + groupStart * SCALP_TWAP_ROW_H - clampedScroll
      const groupH = group.groupSize * SCALP_TWAP_ROW_H
      ctx.fillStyle = theme.fg
      ctx.textAlign = 'right'
      ctx.fillText(formatScalpTwapStep(group.stepSec), cssW - SCALP_TWAP_PAD_X, groupTop + groupH / 2)
    }
  }
  ctx.restore()

  ctx.fillStyle = theme.headerBg
  ctx.fillRect(0, 0, cssW, SCALP_TWAP_HEADER_H)
  ctx.fillStyle = theme.headerFg
  ctx.font = '11px sans-serif'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillText('Время', SCALP_TWAP_PAD_X, SCALP_TWAP_HEADER_H / 2)
  ctx.textAlign = 'right'
  ctx.fillText('Объём', timeW + qtyW - SCALP_TWAP_PAD_X, SCALP_TWAP_HEADER_H / 2)
  ctx.fillText('Шаг, с', cssW - SCALP_TWAP_PAD_X, SCALP_TWAP_HEADER_H / 2)
  ctx.strokeStyle = theme.border
  ctx.beginPath()
  ctx.moveTo(0, SCALP_TWAP_HEADER_H - 0.5)
  ctx.lineTo(cssW, SCALP_TWAP_HEADER_H - 0.5)
  ctx.stroke()
}
