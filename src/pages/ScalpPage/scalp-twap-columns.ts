/** localStorage: видимость колонок таблицы TWAP. */
const SCALP_TWAP_COLUMNS_KEY = 'li-screener-scalp-twap-columns'
/** Событие в том же окне после сохранения колонок. */
export const SCALP_TWAP_COLUMNS_CHANGE_EVENT = 'li-screener-scalp-twap-columns-change'

/** Идентификаторы колонок таблицы TWAP. */
export type ScalpTwapColumnId = 'time' | 'qty' | 'hits' | 'sum' | 'remaining' | 'eta' | 'step'

/** Какие колонки показывать в таблице TWAP. */
export interface ScalpTwapColumnVisibility {
  /** Время старта */
  time: boolean
  /** Лот клипа */
  qty: boolean
  /** Число ударов */
  hits: boolean
  /** Сколько робот уже отбил */
  sum: boolean
  /** Сколько осталось до цели тикера */
  remaining: boolean
  /** Примерное время достижения цели */
  eta: boolean
  /** Шаг серии */
  step: boolean
}

/** Описание колонки для шапки и раскладки. */
export interface ScalpTwapColumnSpec {
  /** Id колонки */
  id: ScalpTwapColumnId
  /** Подпись шапки */
  label: string
  /** Минимальная ширина, px */
  minW: number
  /** Вес растяжения */
  weight: number
  /** Выравнивание текста */
  align: 'left' | 'right'
}

/** Колонки по умолчанию: как текущая таблица, без суммы/остатка/дедлайна. */
export const SCALP_TWAP_COLUMNS_DEFAULT: ScalpTwapColumnVisibility = {
  time: true,
  qty: true,
  hits: true,
  sum: false,
  remaining: false,
  eta: false,
  step: true,
}

/** Порядок и подписи колонок. */
export const SCALP_TWAP_COLUMN_SPECS: readonly ScalpTwapColumnSpec[] = [
  { id: 'time', label: 'Время', minW: 78, weight: 2.2, align: 'left' },
  { id: 'qty', label: 'Объём', minW: 40, weight: 1, align: 'right' },
  { id: 'hits', label: 'Удары', minW: 40, weight: 1.1, align: 'right' },
  { id: 'sum', label: 'Сумма', minW: 48, weight: 1.2, align: 'right' },
  { id: 'remaining', label: 'Ост.', minW: 48, weight: 1.2, align: 'right' },
  { id: 'eta', label: 'До цели', minW: 58, weight: 1.3, align: 'right' },
  { id: 'step', label: 'Шаг, с', minW: 48, weight: 1.1, align: 'right' },
]

/**
 * Нормализует видимость колонок: хотя бы одна колонка остаётся включённой.
 */
export function normalizeScalpTwapColumnVisibility(raw: unknown): ScalpTwapColumnVisibility {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const next: ScalpTwapColumnVisibility = {
    time: source.time == null ? SCALP_TWAP_COLUMNS_DEFAULT.time : Boolean(source.time),
    qty: source.qty == null ? SCALP_TWAP_COLUMNS_DEFAULT.qty : Boolean(source.qty),
    hits: source.hits == null ? SCALP_TWAP_COLUMNS_DEFAULT.hits : Boolean(source.hits),
    sum: source.sum == null ? SCALP_TWAP_COLUMNS_DEFAULT.sum : Boolean(source.sum),
    remaining:
      source.remaining == null ? SCALP_TWAP_COLUMNS_DEFAULT.remaining : Boolean(source.remaining),
    eta: source.eta == null ? SCALP_TWAP_COLUMNS_DEFAULT.eta : Boolean(source.eta),
    step: source.step == null ? SCALP_TWAP_COLUMNS_DEFAULT.step : Boolean(source.step),
  }
  if (!Object.values(next).some(Boolean)) return { ...SCALP_TWAP_COLUMNS_DEFAULT }
  return next
}

/**
 * Читает сохранённые колонки таблицы TWAP.
 */
export function readScalpTwapColumnVisibility(): ScalpTwapColumnVisibility {
  try {
    const raw = localStorage.getItem(SCALP_TWAP_COLUMNS_KEY)
    if (!raw) return { ...SCALP_TWAP_COLUMNS_DEFAULT }
    return normalizeScalpTwapColumnVisibility(JSON.parse(raw) as unknown)
  } catch {
    return { ...SCALP_TWAP_COLUMNS_DEFAULT }
  }
}

/**
 * Сохраняет колонки таблицы TWAP и уведомляет окна.
 */
export function writeScalpTwapColumnVisibility(next: ScalpTwapColumnVisibility): ScalpTwapColumnVisibility {
  const normalized = normalizeScalpTwapColumnVisibility(next)
  try {
    localStorage.setItem(SCALP_TWAP_COLUMNS_KEY, JSON.stringify(normalized))
  } catch {
    // ignore quota / private mode
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SCALP_TWAP_COLUMNS_CHANGE_EVENT))
  }
  return normalized
}

/**
 * Включённые колонки в фиксированном порядке.
 */
export function listVisibleScalpTwapColumns(
  visibility: ScalpTwapColumnVisibility,
): ScalpTwapColumnSpec[] {
  return SCALP_TWAP_COLUMN_SPECS.filter((spec) => visibility[spec.id])
}

/** Ключ localStorage колонок — для storage-событий overlay-окна. */
export const SCALP_TWAP_COLUMNS_STORAGE_KEY = SCALP_TWAP_COLUMNS_KEY
