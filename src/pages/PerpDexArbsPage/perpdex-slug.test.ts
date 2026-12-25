import { describe, expect, it } from 'vitest'
import { arbPairFromPerpDexSlug, findPerpDexArbBySlug } from './perpdex-slug'
import type { PerpDexArbPair } from './perpdex-types'

const hip3Arb: PerpDexArbPair = {
  ticker: 'xyz:GOLD',
  left: { exchange: 'Hyperliquid', last: 2000, quoteSymbol: 'xyz:GOLD' },
  right: { exchange: 'Aster', last: 2010, quoteSymbol: 'GOLDUSDT' },
  ratio: 2000 / 2010,
}

describe('findPerpDexArbBySlug', () => {
  it('находит HIP-3 пару несмотря на upper-case slug', () => {
    const found = findPerpDexArbBySlug([hip3Arb], 'xyz:gold-hyperliquid-swap-aster-swap')
    expect(found?.ticker).toBe('xyz:GOLD')
  })

  it('не путает xyz:GOLD с GOLD', () => {
    const gold: PerpDexArbPair = {
      ticker: 'GOLD',
      left: { exchange: 'EDGEX', last: 2000, quoteSymbol: 'GOLDUSDC' },
      right: { exchange: 'Aster', last: 2010, quoteSymbol: 'GOLDUSDT' },
      ratio: 2000 / 2010,
    }
    expect(findPerpDexArbBySlug([hip3Arb, gold], 'gold-edgex-swap-aster-swap')?.ticker).toBe('GOLD')
  })
})

describe('arbPairFromPerpDexSlug', () => {
  it('собирает GALA Hyperliquid/Aster даже без котировок в списке', () => {
    const arb = arbPairFromPerpDexSlug('gala-hyperliquid-swap-aster-swap')
    expect(arb).toEqual({
      ticker: 'GALA',
      left: { exchange: 'Hyperliquid', last: 0, quoteSymbol: 'GALA' },
      right: { exchange: 'Aster', last: 0, quoteSymbol: 'GALAUSDT' },
      ratio: 1,
    })
  })

  it('восстанавливает HIP-3 тикер xyz:GOLD', () => {
    const arb = arbPairFromPerpDexSlug('xyz:gold-hyperliquid-swap-aster-swap')
    expect(arb?.ticker).toBe('xyz:GOLD')
    expect(arb?.left.quoteSymbol).toBe('xyz:GOLD')
    expect(arb?.right.quoteSymbol).toBe('GOLDUSDT')
  })
})
