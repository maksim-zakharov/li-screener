import {
  DEFAULT_ARB_CATEGORIES,
  DEFAULT_ARB_SOURCES,
  DEFAULT_ARB_SPREAD_TYPES,
  type ArbCategoryId,
  type ArbSourceId,
  type ArbSpreadTypeId,
} from '@/arbitrages/arb-pairs'

/** Ключ localStorage настроек списка арбитражей. */
export const ARB_LIST_SELECTION_STORAGE_KEY = 'li-screener-arb-list-selection'

/** Допустимые источники. */
const ALL_SOURCES = new Set<ArbSourceId>([
  'moex',
  'bn',
  'aster',
  'bybit',
  'gate',
  'hl',
  'fxpro',
  'alfafx',
  'bcsfx',
  'vantage',
  'gerchik',
  'bybitfx',
])

/** Допустимые категории. */
const ALL_CATEGORIES = new Set<ArbCategoryId>([
  'currency',
  'metals',
  'commodities',
  'moexStocks',
  'usStocks',
  'crypto',
])

/** Допустимые типы спреда. */
const ALL_SPREAD_TYPES = new Set<ArbSpreadTypeId>([
  'calendar',
  'quarterly',
  'directional',
  'triple',
  'hedge',
])

/** Сохранённый выбор фильтров списка. */
export interface ArbListSelectionStored {
  /** Источники */
  sources: ArbSourceId[]
  /** Категории */
  categories: ArbCategoryId[]
  /** Типы спреда */
  spreadTypes: ArbSpreadTypeId[]
}

function filterKnown<T extends string>(values: unknown, allowed: ReadonlySet<T>): T[] {
  if (!Array.isArray(values)) {
    return []
  }
  const out: T[] = []
  for (const value of values) {
    if (typeof value === 'string' && allowed.has(value as T)) {
      out.push(value as T)
    }
  }
  return out
}

/**
 * Читает источники / категории / типы спреда из localStorage.
 * Пустые или битые — дефолты.
 */
export function loadArbListSelection(): {
  sources: Set<ArbSourceId>
  categories: Set<ArbCategoryId>
  spreadTypes: Set<ArbSpreadTypeId>
} {
  try {
    const raw = localStorage.getItem(ARB_LIST_SELECTION_STORAGE_KEY)
    if (!raw) {
      return {
        sources: new Set(DEFAULT_ARB_SOURCES),
        categories: new Set(DEFAULT_ARB_CATEGORIES),
        spreadTypes: new Set(DEFAULT_ARB_SPREAD_TYPES),
      }
    }
    const parsed = JSON.parse(raw) as Partial<ArbListSelectionStored>
    const sources = filterKnown(parsed.sources, ALL_SOURCES)
    const categories = filterKnown(parsed.categories, ALL_CATEGORIES)
    const spreadTypes = filterKnown(parsed.spreadTypes, ALL_SPREAD_TYPES)
    return {
      sources: new Set(sources.length > 0 ? sources : DEFAULT_ARB_SOURCES),
      categories: new Set(categories.length > 0 ? categories : DEFAULT_ARB_CATEGORIES),
      spreadTypes: new Set(spreadTypes.length > 0 ? spreadTypes : DEFAULT_ARB_SPREAD_TYPES),
    }
  } catch {
    return {
      sources: new Set(DEFAULT_ARB_SOURCES),
      categories: new Set(DEFAULT_ARB_CATEGORIES),
      spreadTypes: new Set(DEFAULT_ARB_SPREAD_TYPES),
    }
  }
}

/**
 * Сохраняет выбор фильтров списка.
 */
export function saveArbListSelection(selection: {
  sources: ReadonlySet<ArbSourceId>
  categories: ReadonlySet<ArbCategoryId>
  spreadTypes: ReadonlySet<ArbSpreadTypeId>
}): void {
  const payload: ArbListSelectionStored = {
    sources: [...selection.sources],
    categories: [...selection.categories],
    spreadTypes: [...selection.spreadTypes],
  }
  try {
    localStorage.setItem(ARB_LIST_SELECTION_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // ignore quota / private mode
  }
}
