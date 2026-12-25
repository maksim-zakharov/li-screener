import { describe, expect, it } from 'vitest'
import { matchPerpDexArbs, perpDexSpreadAbsPct } from './perpdex-match'
import { normalizePerpDexBase } from './perpdex-normalize'

describe('normalizePerpDexBase', () => {
  it('Aster BTCUSDT → BTC', () => {
    expect(normalizePerpDexBase('aster', { symbol: 'BTCUSDT' })).toBe('BTC')
  })

  it('Aster снимает quote USD1/USDC/U', () => {
    expect(normalizePerpDexBase('aster', { symbol: 'ACNUSD1' })).toBe('ACN')
    expect(normalizePerpDexBase('aster', { symbol: 'BTCUSDC' })).toBe('BTC')
    expect(normalizePerpDexBase('aster', { symbol: 'BTCUSD1' })).toBe('BTC')
    expect(normalizePerpDexBase('aster', { symbol: 'BTCU' })).toBe('BTC')
    expect(normalizePerpDexBase('aster', { symbol: 'USD1USDT' })).toBe('USD1')
  })

  it('EdgeX BTCUSDC → BTC', () => {
    expect(normalizePerpDexBase('edgex', { symbol: 'BTCUSDC' })).toBe('BTC')
  })

  it('Hyperliquid HIP-3 сохраняет xyz:GOLD', () => {
    expect(normalizePerpDexBase('hyperliquid', { symbol: 'xyz:GOLD' })).toBe('xyz:GOLD')
    expect(normalizePerpDexBase('hyperliquid', { symbol: 'BTC' })).toBe('BTC')
  })
})

describe('matchPerpDexArbs', () => {
  it('строит только пары между площадками одного base', () => {
    const arbs = matchPerpDexArbs([
      {
        venue: 'hyperliquid',
        exchange: 'Hyperliquid',
        base: 'BTC',
        last: 100,
        quoteSymbol: 'BTC',
      },
      {
        venue: 'aster',
        exchange: 'Aster',
        base: 'BTC',
        last: 101,
        quoteSymbol: 'BTCUSDT',
      },
      {
        venue: 'edgex',
        exchange: 'EDGEX',
        base: 'ETH',
        last: 10,
        quoteSymbol: 'ETHUSDC',
      },
    ])
    expect(arbs).toHaveLength(1)
    expect(arbs[0]?.ticker).toBe('BTC')
    expect(arbs[0]?.left.exchange).toBe('Hyperliquid')
    expect(arbs[0]?.right.exchange).toBe('Aster')
    expect(arbs[0]?.ratio).toBeCloseTo(100 / 101)
    expect(perpDexSpreadAbsPct(arbs[0]!)).toBeCloseTo((1 / 101) * 100)
  })

  it('не склеивает HIP-3 xyz:GOLD с GOLD', () => {
    const arbs = matchPerpDexArbs([
      {
        venue: 'hyperliquid',
        exchange: 'Hyperliquid',
        base: 'xyz:GOLD',
        last: 2000,
        quoteSymbol: 'xyz:GOLD',
      },
      {
        venue: 'aster',
        exchange: 'Aster',
        base: 'GOLD',
        last: 2010,
        quoteSymbol: 'GOLDUSDT',
      },
    ])
    expect(arbs).toHaveLength(0)
  })
})
