import { isScalpCryptoTicker } from '@/pages/ScalpPage/scalp-crypto'
import {
  normalizeScalpTradeBroker,
  type ScalpTradeBroker,
} from '@/pages/ScalpPage/scalp-trade-broker'
import {
  normalizeTradeCardFilters,
  type TradeCardFilters,
} from '@/pages/TradesPage/trade-filters'

/** Тип виджета на вкладке скальпа. */
export type ScalpWidgetKind = 'orderbook' | 'chart' | 'twap' | 'tape'

/** Плавающее окно: график, TWAP или лента. */
export function isScalpOverlayKind(kind: ScalpWidgetKind): kind is 'chart' | 'twap' | 'tape' {
  return kind === 'chart' || kind === 'twap' || kind === 'tape'
}

/** Узкое окно как TWAP: TWAP и лента. */
export function isScalpNarrowOverlayKind(kind: ScalpWidgetKind): kind is 'twap' | 'tape' {
  return kind === 'twap' || kind === 'tape'
}

/** Сторона пристыковки графика к стакану. */
export type ScalpChartDockSide = 'left' | 'right' | 'top' | 'bottom'

/** Плавающее окно графика. */
export interface ScalpChartFloatLayout {
  /** Режим */
  mode: 'float'
  /** X относительно холста */
  x: number
  /** Y относительно холста */
  y: number
  /** Ширина */
  w: number
  /** Высота */
  h: number
  /** Порядок наложения */
  z: number
}

/** График, пристыкованный к стакану. */
export interface ScalpChartDockLayout {
  /** Режим */
  mode: 'dock'
  /** Id стакана */
  orderbookId: string
  /** Сторона */
  side: ScalpChartDockSide
  /** Ширина (left/right) или высота (top/bottom) */
  size: number
}

/** Раскладка графика. */
export type ScalpChartLayout = ScalpChartFloatLayout | ScalpChartDockLayout

/** Виджет на вкладке. */
export interface ScalpWidget {
  /** Id */
  id: string
  /** Стакан, график, TWAP или лента */
  kind: ScalpWidgetKind
  /** Тикер MOEX или chart-тикер крипты */
  symbol: string
  /** Брокер торговли стакана; график, TWAP и лента всегда Алор */
  tradeBroker: ScalpTradeBroker
  /** Положение графика / TWAP / ленты; у стакана нет */
  chartLayout?: ScalpChartLayout
  /** Фильтры ленты; только у виджета tape */
  tapeFilters?: TradeCardFilters
}

/** Вкладка рабочего стола скальпа. */
export interface ScalpTab {
  /** Id */
  id: string
  /** Подпись */
  title: string
  /** Виджеты слева направо */
  widgets: ScalpWidget[]
}

/** Снимок страницы «Скальп». */
export interface ScalpWorkspaceState {
  /** Активная вкладка */
  activeTabId: string
  /** Вкладки */
  tabs: ScalpTab[]
}

const WORKSPACE_KEY = 'li-screener-scalp-workspace'
const FAVORITES_KEY = 'li-screener-scalp-favorites'
const RECENT_KEY = 'li-screener-scalp-recent'
const RECENT_LIMIT = 40

/**
 * Новая пустая вкладка.
 */
export function createScalpTab(index: number): ScalpTab {
  return {
    id: createId('tab'),
    title: index <= 1 ? 'Вкладка' : `Вкладка (${index})`,
    widgets: [],
  }
}

/**
 * Стартовое состояние: одна открытая вкладка.
 */
export function createDefaultScalpWorkspace(): ScalpWorkspaceState {
  const tab = createScalpTab(1)
  return { activeTabId: tab.id, tabs: [tab] }
}

/**
 * Читает workspace из localStorage.
 */
export function loadScalpWorkspace(): ScalpWorkspaceState {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY)
    if (!raw) return createDefaultScalpWorkspace()
    const parsed = JSON.parse(raw) as Partial<ScalpWorkspaceState>
    const tabs = Array.isArray(parsed.tabs)
      ? parsed.tabs.map(normalizeTab).filter((tab): tab is ScalpTab => tab != null)
      : []
    if (tabs.length === 0) return createDefaultScalpWorkspace()
    const activeTabId =
      typeof parsed.activeTabId === 'string' && tabs.some((tab) => tab.id === parsed.activeTabId)
        ? parsed.activeTabId
        : tabs[0]!.id
    return { activeTabId, tabs }
  } catch {
    return createDefaultScalpWorkspace()
  }
}

/**
 * Сохраняет workspace.
 */
export function saveScalpWorkspace(state: ScalpWorkspaceState): void {
  localStorage.setItem(WORKSPACE_KEY, JSON.stringify(state))
}

/**
 * Избранные тикеры (upper case).
 */
export function loadScalpFavorites(): string[] {
  return loadStringList(FAVORITES_KEY)
}

/**
 * Сохраняет избранное.
 */
export function saveScalpFavorites(symbols: readonly string[]): void {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(uniqueUpper(symbols)))
}

/**
 * Последние выбранные тикеры.
 */
export function loadScalpRecent(): string[] {
  return loadStringList(RECENT_KEY)
}

/**
 * Добавляет тикер в начало списка последних.
 */
export function pushScalpRecent(symbol: string): string[] {
  const next = uniqueUpper([symbol, ...loadScalpRecent()]).slice(0, RECENT_LIMIT)
  localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  return next
}

/**
 * Новый id виджета.
 */
export function createScalpWidgetId(): string {
  return createId('w')
}

function normalizeTab(raw: unknown): ScalpTab | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const id = typeof record.id === 'string' ? record.id.trim() : ''
  const title = typeof record.title === 'string' ? record.title.trim() : ''
  if (!id) return null
  const widgets = Array.isArray(record.widgets)
    ? record.widgets.map(normalizeWidget).filter((item): item is ScalpWidget => item != null)
    : []
  return { id, title: title || 'Вкладка', widgets }
}

function normalizeWidget(raw: unknown): ScalpWidget | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const id = typeof record.id === 'string' ? record.id.trim() : ''
  const symbol = typeof record.symbol === 'string' ? record.symbol.trim() : ''
  const kind =
    record.kind === 'chart' ||
    record.kind === 'orderbook' ||
    record.kind === 'twap' ||
    record.kind === 'tape'
      ? record.kind
      : null
  if (!id || !symbol || !kind) return null
  const storedBroker = normalizeScalpTradeBroker(record.tradeBroker)
  const tradeBroker = kind === 'orderbook' && !isScalpCryptoTicker(symbol) ? storedBroker : 'alor'
  if (kind === 'orderbook') return { id, kind, symbol, tradeBroker }
  if (kind === 'tape') {
    return {
      id,
      kind,
      symbol,
      tradeBroker,
      chartLayout: normalizeChartLayout(record.chartLayout),
      tapeFilters: normalizeTradeCardFilters(record.tapeFilters),
    }
  }
  if (kind === 'twap') {
    return { id, kind, symbol, tradeBroker, chartLayout: normalizeChartLayout(record.chartLayout) }
  }
  return { id, kind, symbol, tradeBroker, chartLayout: normalizeChartLayout(record.chartLayout) }
}

/** Разбирает раскладку графика; битые значения дают плавающее окно. */
export function normalizeChartLayout(raw: unknown): ScalpChartLayout {
  if (!raw || typeof raw !== 'object') {
    return { mode: 'float', x: 72, y: 56, w: 520, h: 340, z: 1 }
  }
  const record = raw as Record<string, unknown>
  if (record.mode === 'dock') {
    const orderbookId = typeof record.orderbookId === 'string' ? record.orderbookId.trim() : ''
    const side = isDockSide(record.side) ? record.side : null
    const size = Number(record.size)
    if (orderbookId && side && Number.isFinite(size) && size > 0) {
      return { mode: 'dock', orderbookId, side, size }
    }
  }
  const x = Number(record.x)
  const y = Number(record.y)
  const w = Number(record.w)
  const h = Number(record.h)
  const z = Number(record.z)
  return {
    mode: 'float',
    x: Number.isFinite(x) ? x : 72,
    y: Number.isFinite(y) ? y : 56,
    w: Number.isFinite(w) && w > 0 ? w : 520,
    h: Number.isFinite(h) && h > 0 ? h : 340,
    z: Number.isFinite(z) && z > 0 ? z : 1,
  }
}

function isDockSide(value: unknown): value is ScalpChartDockSide {
  return value === 'left' || value === 'right' || value === 'top' || value === 'bottom'
}

function loadStringList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return uniqueUpper(parsed.filter((item): item is string => typeof item === 'string'))
  } catch {
    return []
  }
}

function uniqueUpper(symbols: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of symbols) {
    const symbol = item.trim().toUpperCase()
    if (!symbol || seen.has(symbol)) continue
    seen.add(symbol)
    out.push(symbol)
  }
  return out
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
}
