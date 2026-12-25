import { describe, expect, it } from 'vitest'
import { perpDexQuoteSymbolFromRow, stripAsterPerpDexQuote } from './perpdex-normalize'
import { dedupePerpDexQuotesByVenueBase } from './perpdex-fetch-tickers'

describe('perpDexQuoteSymbolFromRow', () => {
  it('для Aster оставляет исходный рынок без дописанного USDT', () => {
    expect(perpDexQuoteSymbolFromRow('aster', 'Aster', 'ACN', { symbol: 'ACNUSD1' })).toBe('ACNUSD1')
    expect(perpDexQuoteSymbolFromRow('aster', 'Aster', 'BTC', { symbol: 'BTCUSDC' })).toBe('BTCUSDC')
    expect(perpDexQuoteSymbolFromRow('aster', 'Aster', 'BTC', { symbol: 'BTCU' })).toBe('BTCU')
    expect(perpDexQuoteSymbolFromRow('aster', 'Aster', 'BTC', { symbol: 'BTCUSDT' })).toBe('BTCUSDT')
  })
})

describe('stripAsterPerpDexQuote', () => {
  it('не отрезает USD1 у самого актива USD1', () => {
    expect(stripAsterPerpDexQuote('USD1USDT')).toBe('USD1')
  })
})

describe('dedupePerpDexQuotesByVenueBase', () => {
  it('оставляет Aster BTC с большим оборотом', () => {
    const quotes = dedupePerpDexQuotesByVenueBase([
      { venue: 'aster', exchange: 'Aster', base: 'BTC', last: 1, quoteSymbol: 'BTCUSD1', volume24hUsdt: 10 },
      { venue: 'aster', exchange: 'Aster', base: 'BTC', last: 1, quoteSymbol: 'BTCUSDT', volume24hUsdt: 100 },
    ])
    expect(quotes).toHaveLength(1)
    expect(quotes[0]?.quoteSymbol).toBe('BTCUSDT')
  })
})
