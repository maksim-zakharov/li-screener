import { describe, expect, it } from 'vitest'
import { resolveMetalTripleKind } from '@/arbitrages/arb-pairs'

describe('resolveMetalTripleKind', () => {
  it('тройник GLDRUBF / FX / GOLD → gold', () => {
    expect(
      resolveMetalTripleKind(['GLDRUBF', 'SI-3.27', 'GOLD-3.27']),
    ).toBe('gold')
    expect(
      resolveMetalTripleKind(['GLDRUBF', 'USDRUBF', 'GOLD-3.27']),
    ).toBe('gold')
  })

  it('тройник GL / SI / GOLD|GD → gold', () => {
    expect(resolveMetalTripleKind(['GL-3.27', 'SI-3.27', 'GOLD-3.27'])).toBe(
      'gold',
    )
    expect(resolveMetalTripleKind(['GL-6.27', 'SI-6.27', 'GD-6.27'])).toBe(
      'gold',
    )
  })

  it('тройник SLVRUBF / FX / SILV → silver', () => {
    expect(
      resolveMetalTripleKind(['SLVRUBF', 'USDRUBF', 'SILV-3.27']),
    ).toBe('silver')
  })

  it('тройник SL / SI / SILV → silver', () => {
    expect(resolveMetalTripleKind(['SL-3.27', 'SI-3.27', 'SILV-3.27'])).toBe(
      'silver',
    )
  })

  it('hedge GOLD/CEX и календарь — не тройник', () => {
    expect(resolveMetalTripleKind(['GOLD-3.27', 'BINANCE:XAUUSDT'])).toBeNull()
    expect(resolveMetalTripleKind(['GOLD-3.27', 'BYBIT:XAUUSDT'])).toBeNull()
    expect(resolveMetalTripleKind(['GOLD-3.27', 'GOLD-6.27'])).toBeNull()
    expect(resolveMetalTripleKind(['GLDRUBF', 'GOLD-3.27'])).toBeNull()
    expect(resolveMetalTripleKind(['GL-3.27', 'GOLD-3.27'])).toBeNull()
  })
})
