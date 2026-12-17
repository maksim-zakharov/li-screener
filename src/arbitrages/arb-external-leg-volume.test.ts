import { describe, expect, it } from 'vitest'
import { calcExternalLegMarginRub } from '@/arbitrages/arb-external-leg-volume'

describe('calcExternalLegMarginRub', () => {
  it('объём₽ / плечо', () => {
    // XAU ~3678.7 × 83.36 ≈ 306663; /100 ≈ 3066.63
    const volumeRub = 3678.7 * 83.36
    expect(calcExternalLegMarginRub(volumeRub, 100)).toBeCloseTo(volumeRub / 100, 5)
  })

  it('учитывает contractMultiplier (Gate quanto)', () => {
    expect(calcExternalLegMarginRub(1000, 10, 0.01)).toBeCloseTo(1, 8)
  })

  it('без плеча / объёма → null', () => {
    expect(calcExternalLegMarginRub(null, 100)).toBeNull()
    expect(calcExternalLegMarginRub(1000, null)).toBeNull()
    expect(calcExternalLegMarginRub(0, 100)).toBeNull()
  })
})
