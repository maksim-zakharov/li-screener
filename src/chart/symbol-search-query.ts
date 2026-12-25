/** Площадки с префиксом в chart-тикере. */
const VENUE_SEARCH_PREFIXES = [
  'HYPERLIQUID',
  'BINANCE',
  'BYBITFX',
  'BYBIT',
  'ASTER',
  'EDGEX',
  'GATEIO',
  'GATE',
  'FXPRO',
  'ALFAFX',
  'BCSFX',
  'VANTAGE',
  'GERCHIK',
] as const

/**
 * Query для Symbol Search из формулы спреда: последняя нога после `/`,
 * без `*factor`, без префикса MOEX/SPBX.
 *
 * Примеры:
 * - `GOLD-3.27/GOLD-6.27` → `GOLD-6.27`
 * - `GOLD-3.27/FXPRO:` → `FXPRO:`
 * - `MOEX:SI-3.27` → `SI-3.27`
 * - `BINANCE:XAUUSDT` → `BINANCE:XAUUSDT` (CEX-префикс оставляем)
 */
export function resolveSymbolSearchQuery(userInput: string): string {
  const lastSlash = userInput.lastIndexOf('/')
  const last = (lastSlash < 0 ? userInput : userInput.slice(lastSlash + 1)).trim()
  const star = last.indexOf('*')
  const raw = (star >= 0 ? last.slice(0, star) : last).trim()
  if (!raw) {
    return ''
  }
  const colon = raw.indexOf(':')
  if (colon > 0) {
    const ex = raw.slice(0, colon).toUpperCase()
    if (ex === 'MOEX' || ex === 'SPBX' || ex === 'SPB') {
      return raw.slice(colon + 1).trim()
    }
  }
  return raw
}

/**
 * Площадка из query (`BINANCE:BTC` → `BINANCE`), иначе null.
 */
export function resolveSymbolSearchVenue(query: string): string | null {
  const q = query.trim().toUpperCase()
  if (!q) {
    return null
  }
  const colon = q.indexOf(':')
  const head = colon >= 0 ? q.slice(0, colon) : q
  const hit = VENUE_SEARCH_PREFIXES.find((prefix) => head === prefix || head.startsWith(prefix))
  if (!hit) {
    return null
  }
  return hit === 'GATE' ? 'GATEIO' : hit
}

/**
 * Needle для REST Symbol Search: без префикса площадки.
 * `BINANCE:BTC` → `BTC`, `BTCUSDT` → `BTCUSDT`.
 */
export function resolveSymbolSearchNeedle(query: string): string {
  const raw = query.trim()
  if (!raw) {
    return ''
  }
  const venue = resolveSymbolSearchVenue(raw)
  if (!venue) {
    return raw
  }
  const upper = raw.toUpperCase()
  const prefix = `${venue}:`
  if (upper.startsWith(prefix)) {
    return raw.slice(prefix.length).trim()
  }
  if (upper === venue || upper.startsWith(venue)) {
    return ''
  }
  return raw
}
