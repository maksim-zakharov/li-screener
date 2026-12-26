import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Идентификатор площадки PerpDEX в матчере скринера. */
export type PerpDexVenueId = 'hyperliquid' | 'aster' | 'edgex'

/** Описание площадки для списка, графика и стакана. */
export interface PerpDexVenue {
  /** Внутренний id. */
  id: PerpDexVenueId
  /** Ключ ноги в ArbPair / графике. */
  exchange: string
  /** Подпись в UI. */
  label: string
}

/** Площадки скринера: Hyperliquid, Aster, EdgeX. */
export const PERPDEX_VENUES: readonly PerpDexVenue[] = [
  { id: 'hyperliquid', exchange: 'Hyperliquid', label: 'Hyperliquid' },
  { id: 'aster', exchange: 'Aster', label: 'Aster' },
  { id: 'edgex', exchange: 'EDGEX', label: 'EdgeX' },
]

const VENUE_BY_EXCHANGE = new Map(PERPDEX_VENUES.map((venue) => [venue.exchange.toUpperCase(), venue] as const))

/**
 * EdgeX в браузере без Tauri не грузим: прямой REST на GitHub Pages упирается в CORS.
 * `tauri` можно передать в тестах.
 */
export function isPerpDexEdgexRuntimeEnabled(tauri = isTauriShell()): boolean {
  return tauri
}

/**
 * Площадка доступна в текущей оболочке.
 */
export function isPerpDexVenueRuntimeAvailable(exchange: string, tauri = isTauriShell()): boolean {
  const venue = findPerpDexVenueByExchange(exchange)
  if (!venue) {
    return false
  }
  if (venue.id === 'edgex') {
    return isPerpDexEdgexRuntimeEnabled(tauri)
  }
  return true
}

/**
 * Площадки текущей оболочки: без EdgeX вне Tauri.
 */
export function listPerpDexVenues(tauri = isTauriShell()): readonly PerpDexVenue[] {
  return PERPDEX_VENUES.filter((venue) => isPerpDexVenueRuntimeAvailable(venue.exchange, tauri))
}

/**
 * Находит площадку по ключу ноги (`Hyperliquid` / `HYPERLIQUID` / `EDGEX`).
 */
export function findPerpDexVenueByExchange(exchange: string): PerpDexVenue | undefined {
  return VENUE_BY_EXCHANGE.get(exchange.trim().toUpperCase())
}

/**
 * Множество включённых ключей ног (UPPERCASE). Пустой список = все площадки.
 */
export function perpDexEnabledExchangeSet(enabledExchanges: readonly string[]): Set<string> {
  return new Set(enabledExchanges.map((item) => item.trim().toUpperCase()).filter(Boolean))
}

/**
 * Площадка включена в фильтре PerpDex.
 */
export function isPerpDexExchangeEnabled(exchange: string, enabledExchanges: readonly string[]): boolean {
  if (!isPerpDexVenueRuntimeAvailable(exchange)) {
    return false
  }
  const enabled = perpDexEnabledExchangeSet(enabledExchanges)
  if (enabled.size === 0) {
    return true
  }
  return enabled.has(exchange.trim().toUpperCase())
}

/**
 * Обе ноги пары относятся к включённым площадкам.
 */
export function isPerpDexArbVenuesEnabled(
  arb: { left: { exchange: string }; right: { exchange: string } },
  enabledExchanges: readonly string[],
): boolean {
  return (
    isPerpDexExchangeEnabled(arb.left.exchange, enabledExchanges) &&
    isPerpDexExchangeEnabled(arb.right.exchange, enabledExchanges)
  )
}
