import type { PerpDexTickerInfo } from './perpdex-types'
import type { PerpDexVenueId } from './perpdex-venues'

const HIP3_PREFIX_RE = /^[a-z]{2,8}:.+/
const ASTER_QUOTE_SUFFIXES = ['USDT', 'USDC', 'USD1'] as const

/**
 * Нормализует символ Hyperliquid: `XYZ:gold` → `xyz:gold` wait — dex lower, coin as-is from HL.
 */
export function normalizeHyperliquidFuturesSymbol(rawSymbol: string): string {
  const trimmed = rawSymbol.trim()
  const dexMatch = /^([a-zA-Z]{2,8}):(.+)$/i.exec(trimmed)
  if (dexMatch) {
    return `${dexMatch[1]!.toLowerCase()}:${dexMatch[2]!.trim()}`
  }
  if (trimmed.includes('/')) {
    const base = trimmed.split('/')[0]?.trim()
    return base || trimmed
  }
  return trimmed
}

/**
 * Снимает quote-актив Aster: BTCUSDT / BTCUSDC / BTCUSD1 / BTCU → BTC.
 */
export function stripAsterPerpDexQuote(symbol: string): string {
  const compact = symbol.replace(/[-_]/g, '').toUpperCase()
  for (const suffix of ASTER_QUOTE_SUFFIXES) {
    if (compact.endsWith(suffix) && compact.length > suffix.length) {
      return compact.slice(0, -suffix.length)
    }
  }
  if (compact.endsWith('U') && compact.length > 1) {
    return compact.slice(0, -1)
  }
  return compact
}

/**
 * Канонический ключ матчинга: HIP-3 Hyperliquid сохраняет `xyz:GOLD`, остальные — upper base.
 */
export function normalizePerpDexBase(venue: PerpDexVenueId, row: PerpDexTickerInfo): string | null {
  const raw = String(row.symbol ?? row.rawSymbol ?? '').trim()
  if (!raw) {
    return null
  }

  if (venue === 'hyperliquid') {
    const symbol = normalizeHyperliquidFuturesSymbol(raw.replace(/^HYPERLIQUID:/i, ''))
    if (!symbol) {
      return null
    }
    return HIP3_PREFIX_RE.test(symbol) ? symbol : symbol.toUpperCase()
  }

  let symbol = raw.toUpperCase()
  if (venue === 'edgex') {
    symbol = symbol.replace(/USDC$/i, '').replace(/USDT$/i, '')
  } else if (venue === 'aster') {
    symbol = stripAsterPerpDexQuote(symbol)
  }

  return symbol || null
}

/**
 * QuoteSymbol ноги для графика и стакана.
 */
export function perpDexQuoteSymbol(exchange: string, base: string): string {
  const ex = exchange.trim().toUpperCase()
  if (ex === 'HYPERLIQUID') {
    return base.trim()
  }
  if (ex === 'EDGEX') {
    const raw = base.replace(/[-_]/g, '').toUpperCase()
    if (raw.endsWith('USDC')) return raw
    if (raw.endsWith('USDT')) return `${raw.slice(0, -4)}USDC`
    return `${raw}USDC`
  }
  if (ex === 'ASTER') {
    const compact = base.trim().replace(/[-_]/g, '')
    const stripped = compact.replace(/USDT$/i, '')
    return `${stripped}USDT`
  }
  return base.trim()
}

/**
 * QuoteSymbol с исходным рынком биржи: Aster USD1/USDC/U нельзя собирать заново из base.
 */
export function perpDexQuoteSymbolFromRow(
  venue: PerpDexVenueId,
  exchange: string,
  quoteBase: string,
  row: PerpDexTickerInfo,
): string {
  const raw = String(row.symbol ?? row.rawSymbol ?? '').trim()
  if (venue === 'aster' && raw) {
    return raw.toUpperCase()
  }
  if (venue === 'edgex' && raw) {
    return raw.toUpperCase()
  }
  return perpDexQuoteSymbol(exchange, quoteBase)
}

/**
 * Подпись ноги в карточке спреда: биржа и quote без повтора тикера.
 * `Aster` + `BTCUSDT` при тикере `BTC` → `Aster · USDT`; `Hyperliquid` + `BTC` → `Hyperliquid`.
 */
export function formatPerpDexLegCaption(exchange: string, ticker: string, quoteSymbol?: string): string {
  const market = (quoteSymbol ?? ticker).trim()
  if (!market) {
    return exchange
  }
  const tickerKey = ticker.trim()
  const tickerBase = tickerKey.includes(':') ? tickerKey.slice(tickerKey.indexOf(':') + 1) : tickerKey
  const marketUpper = market.toUpperCase()
  const tickerUpper = tickerKey.toUpperCase()
  const baseUpper = tickerBase.toUpperCase()

  if (marketUpper === tickerUpper || marketUpper === baseUpper) {
    return exchange
  }

  let suffix = ''
  if (marketUpper.startsWith(tickerUpper) && market.length > tickerKey.length) {
    suffix = market.slice(tickerKey.length)
  } else if (baseUpper && marketUpper.startsWith(baseUpper) && market.length > tickerBase.length) {
    suffix = market.slice(tickerBase.length)
  }
  suffix = suffix.replace(/^[-_./·\s]+/, '')
  if (!suffix || suffix.toUpperCase() === tickerUpper || suffix.toUpperCase() === baseUpper) {
    return exchange
  }
  return `${exchange} · ${suffix}`
}

/**
 * Полный инструмент ноги для графика (`HYPERLIQUID:BTC`, `ASTER:BTCUSDT`, `EDGEX:BTCUSDC`).
 */
export function arbLegChartInstrument(leg: { exchange: string; quoteSymbol?: string }, baseTicker: string): string {
  const quote = leg.quoteSymbol?.trim() || perpDexQuoteSymbol(leg.exchange, baseTicker)
  const ex = leg.exchange.trim().toUpperCase()
  if (ex === 'HYPERLIQUID') {
    return `HYPERLIQUID:${quote}`
  }
  if (ex === 'ASTER') {
    return `ASTER:${quote}`
  }
  if (ex === 'EDGEX') {
    return `EDGEX:${quote}`
  }
  return `${leg.exchange}:${quote}`
}
