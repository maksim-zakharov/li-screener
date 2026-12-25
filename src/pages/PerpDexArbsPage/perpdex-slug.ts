import type { PerpDexArbPair } from './perpdex-types'
import { PERPDEX_ARBS_BASE_PATH } from './perpdex-direct-md'
import { normalizeHyperliquidFuturesSymbol, perpDexQuoteSymbol } from './perpdex-normalize'
import { findPerpDexVenueByExchange } from './perpdex-venues'

const ARB_PAIR_MARKET_KINDS = new Set(['swap', 'spot', 'dex'])

/**
 * Читаемый slug пары: `gala-hyperliquid-swap-aster-swap`.
 */
export function arbPairReadableSlug(arb: {
  ticker: string
  left: { exchange: string }
  right: { exchange: string }
}): string {
  const ticker = arb.ticker.trim().toLowerCase()
  const leftEx = arb.left.exchange.trim().toLowerCase()
  const rightEx = arb.right.exchange.trim().toLowerCase()
  return `${ticker}-${leftEx}-swap-${rightEx}-swap`
}

/**
 * Разбор slug. Тикер может содержать дефисы и `:`.
 */
export function parseArbPairReadableSlug(slug: string): {
  ticker: string
  leftExchange: string
  rightExchange: string
} | null {
  const parts = slug
    .trim()
    .toLowerCase()
    .split('-')
    .filter((p) => p.length > 0)
  if (parts.length < 5) {
    return null
  }
  const rightMarketRaw = parts[parts.length - 1]
  const leftMarketRaw = parts[parts.length - 3]
  const rightExchange = parts[parts.length - 2]
  const leftExchange = parts[parts.length - 4]
  if (!ARB_PAIR_MARKET_KINDS.has(leftMarketRaw ?? '') || !ARB_PAIR_MARKET_KINDS.has(rightMarketRaw ?? '')) {
    return null
  }
  const ticker = parts.slice(0, -4).join('-')
  if (!ticker || !leftExchange || !rightExchange) {
    return null
  }
  return {
    ticker: ticker.toUpperCase(),
    leftExchange: leftExchange.toUpperCase(),
    rightExchange: rightExchange.toUpperCase(),
  }
}

/**
 * Путь страницы PerpDex с выбранной парой.
 */
export function buildPerpDexPairPath(arb: PerpDexArbPair): string {
  return `${PERPDEX_ARBS_BASE_PATH}/${arbPairReadableSlug(arb)}`
}

/**
 * Тикер из slug: HIP-3 `xyz:gold` → `xyz:GOLD`, иначе upper base.
 */
function tickerFromPerpDexSlug(slug: string, parsedTicker: string): string {
  const parts = slug
    .trim()
    .split('-')
    .filter((part) => part.length > 0)
  const raw = parts.length >= 5 ? parts.slice(0, -4).join('-') : parsedTicker
  const source = raw || parsedTicker
  if (/^[a-z0-9]{2,8}:.+/i.test(source)) {
    const normalized = normalizeHyperliquidFuturesSymbol(source)
    const colon = normalized.indexOf(':')
    if (colon > 0) {
      return `${normalized.slice(0, colon)}:${normalized.slice(colon + 1).toUpperCase()}`
    }
  }
  return source.toUpperCase()
}

/**
 * Находит пару по slug URL. HIP-3 тикер сравнивается без учёта регистра.
 */
export function findPerpDexArbBySlug(arbs: readonly PerpDexArbPair[], slug: string): PerpDexArbPair | undefined {
  const parsed = parseArbPairReadableSlug(slug)
  if (!parsed) {
    return undefined
  }
  const ticker = parsed.ticker.toLowerCase()
  return arbs.find(
    (arb) =>
      arb.ticker.toLowerCase() === ticker &&
      arb.left.exchange.toUpperCase() === parsed.leftExchange &&
      arb.right.exchange.toUpperCase() === parsed.rightExchange,
  )
}

/**
 * Для HIP-3 quoteSymbol чужой площадки — без префикса dex (`xyz:GOLD` → `GOLD`).
 */
function quoteBaseForPerpDexVenue(exchange: string, ticker: string): string {
  if (exchange.trim().toUpperCase() === 'HYPERLIQUID') {
    return ticker
  }
  const colon = ticker.indexOf(':')
  return colon > 0 ? ticker.slice(colon + 1) : ticker
}

/**
 * Провизорная пара из slug: график и стаканы открываются, даже если пары нет в топ-50.
 */
export function arbPairFromPerpDexSlug(slug: string): PerpDexArbPair | null {
  const parsed = parseArbPairReadableSlug(slug)
  if (!parsed) {
    return null
  }
  const leftVenue = findPerpDexVenueByExchange(parsed.leftExchange)
  const rightVenue = findPerpDexVenueByExchange(parsed.rightExchange)
  if (!leftVenue || !rightVenue) {
    return null
  }
  const ticker = tickerFromPerpDexSlug(slug, parsed.ticker)
  return {
    ticker,
    left: {
      exchange: leftVenue.exchange,
      last: 0,
      quoteSymbol: perpDexQuoteSymbol(leftVenue.exchange, quoteBaseForPerpDexVenue(leftVenue.exchange, ticker)),
    },
    right: {
      exchange: rightVenue.exchange,
      last: 0,
      quoteSymbol: perpDexQuoteSymbol(rightVenue.exchange, quoteBaseForPerpDexVenue(rightVenue.exchange, ticker)),
    },
    ratio: 1,
  }
}

/**
 * Текущая выбранная пара соответствует slug.
 */
export function perpDexArbMatchesSlug(arb: PerpDexArbPair, slug: string): boolean {
  return arbPairReadableSlug(arb) === slug.trim().toLowerCase()
}

/**
 * Ключ пары PerpDex.
 */
export function perpDexArbStorageKey(arb: PerpDexArbPair): string {
  return `${arb.ticker}|${arb.left.exchange}|${arb.right.exchange}`
}

/**
 * Ключ ноги в карте фандинга.
 */
export function perpDexFundingMapKey(ticker: string, exchange: string): string {
  return `${ticker}_${exchange}`
}
