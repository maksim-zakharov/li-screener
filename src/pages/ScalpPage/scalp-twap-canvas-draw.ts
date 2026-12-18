import { readCssVar } from '@/lib/css-color'
import { resolveOrderbookSideColors } from '@/pages/Scalping/orderbook-side-colors'
import {
  formatScalpTwapHits,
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
/** Толщина левой полоски стороны, как в списке TWAP. */
export const SCALP_TWAP_SIDE_BORDER_W = 3

/** Раскладка колонок таблицы TWAP. */
export interface ScalpTwapColumnLayout {
  /** Ширина колонки времени */
  timeW: number
  /** Ширина колонки объёма */
  qtyW: number
  /** Ширина колонки ударов */
  hitsW: number
  /** Правый край колонки ударов */
  hitsX: number
}

/**
 * Колонки таблицы TWAP тянутся вместе с шириной окна.
 */
export function resolveScalpTwapColumnLayout(cssW: number): ScalpTwapColumnLayout {
  const width = Math.max(1, cssW)
  const timeW = Math.round(width * 0.36)
  const qtyW = Math.round(width * 0.16)
  const hitsW = Math.round(width * 0.2)
  return {
    timeW,
    qtyW,
    hitsW,
    hitsX: timeW + qtyW + hitsW - SCALP_TWAP_PAD_X,
  }
}

/**
 * CSS-размер canvas: сначала контейнер, иначе сам canvas.
 */
export function resolveScalpTwapCanvasCssSize(canvas: HTMLCanvasElement): { w: number; h: number } {
  const host = canvas.parentElement
  return {
    w: Math.max(1, host?.clientWidth || canvas.clientWidth || 1),
    h: Math.max(1, host?.clientHeight || canvas.clientHeight || 1),
  }
}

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
  /** Цвет покупки */
  buy: string
  /** Цвет продажи */
  sell: string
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
    buy: sides.buy,
    sell: sides.sell,
  }
}

/**
 * Рисует таблицу TWAP: шапка, цветные строки роботов, шаг в секундах.
 */
export function drawScalpTwapCanvas(
  canvas: HTMLCanvasElement,
  rows: readonly ScalpTwapFlatRow[],
  scrollY: number,
  emptyText: string,
  theme: ScalpTwapCanvasTheme,
): void {
  const { w: cssW, h: cssH } = resolveScalpTwapCanvasCssSize(canvas)
  const { dpr } = syncScalpingOrderbookCanvasSize(canvas, cssW, cssH)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  prepareScalpingOrderbookCanvasContext(ctx, dpr)

  ctx.fillStyle = theme.card
  ctx.fillRect(0, 0, cssW, cssH)

  const { timeW, qtyW, hitsX } = resolveScalpTwapColumnLayout(cssW)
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
      const buy = item.row.side === 'buy'
      const sideColor = buy ? theme.buy : theme.sell
      ctx.fillStyle = buy ? theme.buyBg : theme.sellBg
      ctx.fillRect(0, y, cssW, SCALP_TWAP_ROW_H)
      ctx.fillStyle = sideColor
      ctx.fillRect(0, y, SCALP_TWAP_SIDE_BORDER_W, SCALP_TWAP_ROW_H)
      ctx.fillStyle = theme.fg
      ctx.textAlign = 'left'
      ctx.fillText(
        formatScalpTwapTime(item.row.timeMs),
        SCALP_TWAP_PAD_X + SCALP_TWAP_SIDE_BORDER_W,
        y + SCALP_TWAP_ROW_H / 2,
      )
      ctx.textAlign = 'right'
      ctx.fillText(formatScalpTwapQty(item.row.qty), timeW + qtyW - SCALP_TWAP_PAD_X, y + SCALP_TWAP_ROW_H / 2)
      ctx.fillStyle = sideColor
      ctx.fillText(formatScalpTwapHits(item.row.hits), hitsX, y + SCALP_TWAP_ROW_H / 2)
      ctx.fillStyle = theme.fg
      ctx.fillText(formatScalpTwapStep(item.row.stepSec), cssW - SCALP_TWAP_PAD_X, y + SCALP_TWAP_ROW_H / 2)
      ctx.strokeStyle = theme.border
      ctx.globalAlpha = 0.45
      ctx.beginPath()
      ctx.moveTo(0, y + SCALP_TWAP_ROW_H - 0.5)
      ctx.lineTo(cssW, y + SCALP_TWAP_ROW_H - 0.5)
      ctx.stroke()
      ctx.globalAlpha = 1
    }
  }
  ctx.restore()

  ctx.fillStyle = theme.headerBg
  ctx.fillRect(0, 0, cssW, SCALP_TWAP_HEADER_H)
  ctx.fillStyle = theme.headerFg
  ctx.font = '11px sans-serif'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillText('Время', SCALP_TWAP_PAD_X + SCALP_TWAP_SIDE_BORDER_W, SCALP_TWAP_HEADER_H / 2)
  ctx.textAlign = 'right'
  ctx.fillText('Объём', timeW + qtyW - SCALP_TWAP_PAD_X, SCALP_TWAP_HEADER_H / 2)
  ctx.fillText('Удары', hitsX, SCALP_TWAP_HEADER_H / 2)
  ctx.fillText('Шаг, с', cssW - SCALP_TWAP_PAD_X, SCALP_TWAP_HEADER_H / 2)
  ctx.strokeStyle = theme.border
  ctx.beginPath()
  ctx.moveTo(0, SCALP_TWAP_HEADER_H - 0.5)
  ctx.lineTo(cssW, SCALP_TWAP_HEADER_H - 0.5)
  ctx.stroke()
}
