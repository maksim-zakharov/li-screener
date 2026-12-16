import type { LineToolsAndGroupsState } from '@/assets/charting_library'
import { isValidLineToolSource } from '@/chart/chart-save-load-adapter'

/** localStorage: рисунки страницы ОИ по тикеру. */
const OI_DRAWINGS_PREFIX = 'li-screener.oi.drawings:'

interface PersistedOiDrawings {
  /** Тикер на момент сохранения. */
  symbol?: string
  /** id → state (без tombstone). */
  sources: [string, unknown][]
  /** id → group. */
  groups: [string, unknown][]
}

/** Нормализация тикера для ключа. */
function normalizeSymbol(symbol: string): string {
  return symbol
    .trim()
    .replace(/^MOEX:/i, '')
    .replace(/^SPBX:/i, '')
    .toUpperCase()
}

function storageKey(symbol: string): string {
  return `${OI_DRAWINGS_PREFIX}${normalizeSymbol(symbol)}`
}

/** Сериализует Map-состояние TV в JSON-friendly вид. */
export function serializeOiDrawingsState(state: LineToolsAndGroupsState): PersistedOiDrawings {
  const sources: [string, unknown][] = []
  const groups: [string, unknown][] = []
  if (state.sources) {
    for (const [id, value] of state.sources.entries()) {
      if (isValidLineToolSource(value)) {
        sources.push([String(id), value])
      }
    }
  }
  if (state.groups) {
    for (const [id, value] of state.groups.entries()) {
      if (value != null) {
        groups.push([String(id), value])
      }
    }
  }
  return {
    symbol: state.symbol,
    sources,
    groups,
  }
}

/** Восстанавливает Map-состояние из localStorage. */
export function deserializeOiDrawingsState(
  raw: PersistedOiDrawings | null,
): LineToolsAndGroupsState | null {
  if (!raw) {
    return null
  }
  const sources = new Map<string, unknown>()
  const groups = new Map<string, unknown>()
  for (const [id, value] of raw.sources ?? []) {
    if (isValidLineToolSource(value)) {
      sources.set(String(id), value)
    }
  }
  for (const [id, value] of raw.groups ?? []) {
    if (value != null) {
      groups.set(String(id), value)
    }
  }
  if (sources.size === 0 && groups.size === 0) {
    return null
  }
  return {
    symbol: raw.symbol,
    sources: sources as LineToolsAndGroupsState['sources'],
    groups: groups as LineToolsAndGroupsState['groups'],
  }
}

/** Сохраняет рисунки тикера. */
export function saveOiDrawingsForSymbol(symbol: string, state: LineToolsAndGroupsState): void {
  const key = storageKey(symbol)
  const payload = serializeOiDrawingsState(state)
  if (payload.sources.length === 0 && payload.groups.length === 0) {
    try {
      localStorage.removeItem(key)
    } catch {
      // ignore
    }
    return
  }
  try {
    localStorage.setItem(key, JSON.stringify(payload))
  } catch (error) {
    console.warn('Oi drawings save:', error)
  }
}

/** Читает сохранённые рисунки тикера. */
export function loadOiDrawingsForSymbol(symbol: string): LineToolsAndGroupsState | null {
  try {
    const raw = localStorage.getItem(storageKey(symbol))
    if (!raw) {
      return null
    }
    return deserializeOiDrawingsState(JSON.parse(raw) as PersistedOiDrawings)
  } catch {
    return null
  }
}
