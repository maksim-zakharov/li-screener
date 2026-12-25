import dayjs from 'dayjs'
import timezone from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'
import type { EntityId, IChartWidgetApi } from '@/assets/charting_library'
import { CHART_SESSION_TZ } from '@/chart/chart-session'

dayjs.extend(utc)
dayjs.extend(timezone)

/** Полоса выходных на оси времени (unix sec, Europe/Moscow календарь). */
export interface ChartWeekendBand {
  /** Начало полосы (обычно сб 00:00 МСК) */
  startSec: number
  /** Конец полосы (обычно пн 00:00 МСК) */
  endSec: number
}

/** Цвет заливки выходных на тёмном графике. */
export const CHART_WEEKEND_HIGHLIGHT_COLOR = 'rgba(245, 158, 11, 0.08)'

/** Цвет вертикальных пунктиров на границах выходных. */
export const CHART_WEEKEND_BOUNDARY_LINE_COLOR = 'rgba(245, 158, 11, 0.45)'

/** Прозрачность фона rectangle (0–100 в TV overrides). */
export const CHART_WEEKEND_BACKGROUND_TRANSPARENCY = 92

/** Запас дней за пределы видимого диапазона при перерисовке. */
export const CHART_WEEKEND_RANGE_PAD_DAYS = 3

/** Макс. число полос за один apply (защита от лагов на длинной истории). */
export const CHART_WEEKEND_MAX_BANDS = 80

/** 1 = dotted в TradingView linestyle — самый мелкий пунктир. */
const TV_LINESTYLE_DOTTED = 1

/**
 * Собирает полосы сб–вс по календарю Москвы в интервале [fromSec, toSec].
 * Суббота 00:00 → понедельник 00:00; если диапазон начинается в воскресенье — только вс→пн.
 */
export function collectChartWeekendBandsMsk(fromSec: number, toSec: number): ChartWeekendBand[] {
  if (!Number.isFinite(fromSec) || !Number.isFinite(toSec) || toSec <= fromSec) {
    return []
  }

  const bands: ChartWeekendBand[] = []
  let cursor = dayjs.unix(fromSec).tz(CHART_SESSION_TZ).startOf('day')
  const endDay = dayjs.unix(toSec).tz(CHART_SESSION_TZ).startOf('day').add(1, 'day')

  while (cursor.isBefore(endDay) && bands.length < CHART_WEEKEND_MAX_BANDS) {
    const weekDay = cursor.day()
    if (weekDay === 6) {
      const startSec = cursor.unix()
      const endSec = cursor.add(2, 'day').unix()
      bands.push({ startSec, endSec })
      cursor = cursor.add(2, 'day')
      continue
    }
    if (weekDay === 0) {
      bands.push({ startSec: cursor.unix(), endSec: cursor.add(1, 'day').unix() })
    }
    cursor = cursor.add(1, 'day')
  }

  return bands
}

/**
 * Расширяет видимый диапазон на pad дней и собирает полосы выходных.
 */
export function collectChartWeekendBandsForVisibleRange(
  fromSec: number,
  toSec: number,
  padDays = CHART_WEEKEND_RANGE_PAD_DAYS,
): ChartWeekendBand[] {
  if (!Number.isFinite(fromSec) || !Number.isFinite(toSec) || toSec <= fromSec) {
    return []
  }
  const padSec = Math.max(0, padDays) * 86_400
  return collectChartWeekendBandsMsk(fromSec - padSec, toSec + padSec)
}

/**
 * Удаляет предыдущие фигуры выходных с графика.
 */
export function clearChartWeekendHighlightShapes(chart: IChartWidgetApi, entityIds: readonly EntityId[]): void {
  for (const id of entityIds) {
    try {
      chart.removeEntity(id, { disableUndo: true })
    } catch {
      // фигура уже снята
    }
  }
}

/** Общие флаги для «немых» фигур выходных. */
const WEEKEND_SHAPE_FLAGS = {
  lock: true,
  disableSelection: true,
  disableSave: true,
  disableUndo: true,
  showInObjectsTree: false,
} as const

/** Свойства вертикальной линии: dotted + тонкая. */
const WEEKEND_VERT_LINE_PROPERTIES: Record<string, string | number | boolean> = {
  linecolor: CHART_WEEKEND_BOUNDARY_LINE_COLOR,
  linestyle: TV_LINESTYLE_DOTTED,
  linewidth: 1,
  showTime: false,
  extendLine: true,
  textcolor: 'rgba(0,0,0,0)',
}

/** Overrides вертикального пунктира на границе выходных. */
const WEEKEND_VERT_LINE_OVERRIDES: Record<string, string | number | boolean> = {
  ...WEEKEND_VERT_LINE_PROPERTIES,
  'linetoolvertline.linecolor': CHART_WEEKEND_BOUNDARY_LINE_COLOR,
  'linetoolvertline.linestyle': TV_LINESTYLE_DOTTED,
  'linetoolvertline.linewidth': 1,
  'linetoolvertline.showTime': false,
  'linetoolvertline.extendLine': true,
  'linetoolvertline.textcolor': 'rgba(0,0,0,0)',
}

/** Overrides заливки rectangle (без рамки и лейблов). */
const WEEKEND_RECTANGLE_OVERRIDES: Record<string, string | number | boolean> = {
  color: 'rgba(0,0,0,0)',
  linewidth: 0,
  linestyle: 0,
  fillsBackground: true,
  backgroundColor: CHART_WEEKEND_HIGHLIGHT_COLOR,
  transparency: CHART_WEEKEND_BACKGROUND_TRANSPARENCY,
  'linetoolrectangle.color': 'rgba(0,0,0,0)',
  'linetoolrectangle.linewidth': 0,
  'linetoolrectangle.fillsBackground': true,
  'linetoolrectangle.backgroundColor': CHART_WEEKEND_HIGHLIGHT_COLOR,
  'linetoolrectangle.transparency': CHART_WEEKEND_BACKGROUND_TRANSPARENCY,
}

/**
 * Видимый ценовой диапазон основного series (для rectangle на всю высоту панели).
 */
function resolveVisiblePriceBounds(chart: IChartWidgetApi): { from: number; to: number } | null {
  try {
    const panes = chart.getPanes?.() ?? []
    const priceScale = panes[0]?.getMainSourcePriceScale?.() ?? null
    const range = priceScale?.getVisiblePriceRange?.() ?? null
    if (range && Number.isFinite(range.from) && Number.isFinite(range.to) && range.to !== range.from) {
      const span = Math.abs(range.to - range.from)
      const pad = span * 0.5 || Math.abs(range.to) * 0.1 || 1
      return {
        from: Math.min(range.from, range.to) - pad,
        to: Math.max(range.from, range.to) + pad,
      }
    }
  } catch {
    // price scale ещё не готов
  }
  return null
}

/**
 * Рисует заливку выходных + вертикальные пунктиры на границах (как в бектесте LWC).
 * @returns entity id созданных фигур
 */
export async function applyChartWeekendHighlightShapes(
  chart: IChartWidgetApi,
  bands: readonly ChartWeekendBand[],
): Promise<EntityId[]> {
  const created: EntityId[] = []
  const priceBounds = resolveVisiblePriceBounds(chart) ?? { from: -1e12, to: 1e12 }

  for (const band of bands) {
    if (!(band.endSec > band.startSec)) {
      continue
    }
    try {
      const rectId = await chart.createMultipointShape(
        [
          { time: band.startSec as never, price: priceBounds.to },
          { time: band.endSec as never, price: priceBounds.from },
        ],
        {
          shape: 'rectangle',
          ...WEEKEND_SHAPE_FLAGS,
          zOrder: 'bottom',
          overrides: WEEKEND_RECTANGLE_OVERRIDES,
        },
      )
      if (rectId) {
        created.push(rectId)
      }

      for (const timeSec of [band.startSec, band.endSec]) {
        const lineId = await chart.createShape(
          { time: timeSec as never },
          {
            shape: 'vertical_line',
            ...WEEKEND_SHAPE_FLAGS,
            zOrder: 'bottom',
            overrides: WEEKEND_VERT_LINE_OVERRIDES,
          },
        )
        if (lineId) {
          created.push(lineId)
          try {
            chart.getShapeById(lineId).setProperties(WEEKEND_VERT_LINE_PROPERTIES)
          } catch {
            // свойства применятся при следующем apply
          }
        }
      }
    } catch (error) {
      console.warn('Не удалось выделить выходные на графике', band, error)
    }
  }

  return created
}
