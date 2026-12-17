import { describe, expect, it } from 'vitest'
import { resolveMetalTripleKind } from '@/arbitrages/arb-pairs'

describe('resolveMetalTripleKind', () => {
  it('тройник GLDRUBF / FX / GOLD → gold', () => {
    expect(
      resolveMetalTripleKind(['GLDRUBF', 'SI-12.26', 'GOLD-12.26']),
    ).toBe('gold')
    expect(
      resolveMetalTripleKind(['GLDRUBF', 'USDRUBF', 'GOLD-12.26']),
    ).toBe('gold')
  })

  it('тройник SLVRUBF / FX / SILV → silver', () => {
    expect(
      resolveMetalTripleKind(['SLVRUBF', 'USDRUBF', 'SILV-12.26']),
    ).toBe('silver')
  })

  it('hedge GOLD/CEX и календарь — не тройник', () => {
    expect(resolveMetalTripleKind(['GOLD-12.26', 'BINANCE:XAUUSDT'])).toBeNull()
    expect(resolveMetalTripleKind(['GOLD-12.26', 'BYBIT:XAUUSDT'])).toBeNull()
    expect(resolveMetalTripleKind(['GOLD-12.26', 'GOLD-3.27'])).toBeNull()
    expect(resolveMetalTripleKind(['GLDRUBF', 'GOLD-12.26'])).toBeNull()
  })
})
