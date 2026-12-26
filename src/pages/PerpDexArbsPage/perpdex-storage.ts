import { listPerpDexVenues, PERPDEX_VENUES } from './perpdex-venues'
import { SortType } from './perpdex-types'

/** Ключ localStorage настроек PerpDex. */
export const PERPDEX_ARBS_SETTINGS_KEY = 'perpdex-arbs-settings'

/** Ключ localStorage избранного PerpDex. */
export const PERPDEX_ARBS_FAVORITES_KEY = 'perpdex-arbs-favorites'

/** Ключ скрытых тикеров. */
export const PERPDEX_ARBS_EXCLUDED_KEY = 'perpdex-arbs-excluded'

/** Настройки списка PerpDex. */
export interface PerpDexArbsSettings {
  /** Поиск по тикеру / бирже. */
  listSearch: string
  /** Сортировка. */
  sortType: SortType
  /** Мин. |спред|, %. */
  minSpread: number
  /** Мин. суммарный фандинг, %. `-Infinity` = без фильтра. */
  minFunding: number
  /** Макс. суммарный фандинг, %. `Infinity` = без фильтра. */
  maxFunding: number
  /** Мин. объём ноги, USDT. `-Infinity` = без фильтра. */
  volumeMin: number
  /** Включённые биржи (ключи ног). Пусто = все. */
  enabledExchanges: string[]
}

const DEFAULT_SETTINGS: PerpDexArbsSettings = {
  listSearch: '',
  sortType: SortType.Spread,
  minSpread: 0,
  minFunding: Number.NEGATIVE_INFINITY,
  maxFunding: Number.POSITIVE_INFINITY,
  volumeMin: Number.NEGATIVE_INFINITY,
  enabledExchanges: [],
}

function defaultEnabledExchanges(): string[] {
  return listPerpDexVenues().map((venue) => venue.exchange)
}

function parseFiniteOrInf(value: unknown, fallback: number): number {
  if (value === '-Infinity' || value === Number.NEGATIVE_INFINITY) {
    return Number.NEGATIVE_INFINITY
  }
  if (value === 'Infinity' || value === Number.POSITIVE_INFINITY) {
    return Number.POSITIVE_INFINITY
  }
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

const KNOWN_EXCHANGES = new Set(PERPDEX_VENUES.map((venue) => venue.exchange.toUpperCase()))

function sanitizeEnabledExchanges(raw: unknown): string[] {
  const available = defaultEnabledExchanges()
  const availableSet = new Set(available.map((item) => item.toUpperCase()))
  if (!Array.isArray(raw)) {
    return [...available]
  }
  const enabled = raw.filter((item): item is string => typeof item === 'string')
  const known = enabled.filter((item) => {
    const key = item.trim().toUpperCase()
    return KNOWN_EXCHANGES.has(key) && availableSet.has(key)
  })
  return known.length > 0 ? known : [...available]
}

/**
 * Читает настройки PerpDex из localStorage.
 */
export function readPerpDexArbsSettings(): PerpDexArbsSettings {
  try {
    const raw = localStorage.getItem(PERPDEX_ARBS_SETTINGS_KEY)
    if (!raw) {
      return { ...DEFAULT_SETTINGS, enabledExchanges: defaultEnabledExchanges() }
    }
    const parsed = JSON.parse(raw) as Partial<PerpDexArbsSettings>
    return {
      listSearch: typeof parsed.listSearch === 'string' ? parsed.listSearch : '',
      sortType: parsed.sortType === SortType.Funding ? SortType.Funding : SortType.Spread,
      minSpread: Number.isFinite(Number(parsed.minSpread)) ? Number(parsed.minSpread) : 0,
      minFunding: parseFiniteOrInf(parsed.minFunding, Number.NEGATIVE_INFINITY),
      maxFunding: parseFiniteOrInf(parsed.maxFunding, Number.POSITIVE_INFINITY),
      volumeMin: parseFiniteOrInf(parsed.volumeMin, Number.NEGATIVE_INFINITY),
      enabledExchanges: sanitizeEnabledExchanges(parsed.enabledExchanges),
    }
  } catch {
    return { ...DEFAULT_SETTINGS, enabledExchanges: defaultEnabledExchanges() }
  }
}

/**
 * Сохраняет настройки PerpDex.
 */
export function writePerpDexArbsSettings(settings: PerpDexArbsSettings): void {
  const payload = {
    ...settings,
    minFunding: Number.isFinite(settings.minFunding) ? settings.minFunding : String(settings.minFunding),
    maxFunding: Number.isFinite(settings.maxFunding) ? settings.maxFunding : String(settings.maxFunding),
    volumeMin: Number.isFinite(settings.volumeMin) ? settings.volumeMin : String(settings.volumeMin),
  }
  localStorage.setItem(PERPDEX_ARBS_SETTINGS_KEY, JSON.stringify(payload))
}

/**
 * Читает избранные ключи пар PerpDex.
 */
export function readPerpDexArbsFavorites(): string[] {
  try {
    const raw = localStorage.getItem(PERPDEX_ARBS_FAVORITES_KEY)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

/**
 * Сохраняет избранные ключи пар PerpDex.
 */
export function writePerpDexArbsFavorites(keys: readonly string[]): void {
  localStorage.setItem(PERPDEX_ARBS_FAVORITES_KEY, JSON.stringify([...keys]))
}

/**
 * Читает скрытые тикеры.
 */
export function readPerpDexArbsExcluded(): string[] {
  try {
    const raw = localStorage.getItem(PERPDEX_ARBS_EXCLUDED_KEY)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

/**
 * Сохраняет скрытые тикеры.
 */
export function writePerpDexArbsExcluded(tickers: readonly string[]): void {
  localStorage.setItem(PERPDEX_ARBS_EXCLUDED_KEY, JSON.stringify([...tickers]))
}
