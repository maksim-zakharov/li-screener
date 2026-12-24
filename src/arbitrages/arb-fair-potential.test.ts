import { describe, expect, it } from 'vitest'
import {
  DATED_TRIPLE_PARITY_FAIR,
  resolveDatedTripleParityFair,
  resolveFairPotentialDelta,
  resolveGldrubfFairOverlay,
} from './arb-fair-potential'

describe('arb-fair-potential', () => {
  it('дельта к fair в %', () => {
    expect(resolveFairPotentialDelta(98, 100)).toBeCloseTo(-2, 8)
    expect(resolveFairPotentialDelta(102, 100)).toBeCloseTo(2, 8)
    expect(resolveFairPotentialDelta(null, 100)).toBeNull()
    expect(resolveFairPotentialDelta(100, 0)).toBeNull()
  })

  it('overlay только для GLDRUBF fair-пар', () => {
    expect(resolveGldrubfFairOverlay('GLDRUBF/GL-3.27')?.futuresCode).toBe('GL-3.27')
    expect(resolveGldrubfFairOverlay('GLDRUBF*31.1/SI-3.27/GOLD-3.27')?.foreignRate).toBe(
      'NONE',
    )
    expect(resolveGldrubfFairOverlay('GL-3.27*31.1/SI-3.27/GOLD-3.27')).toBeNull()
    expect(resolveGldrubfFairOverlay('SLVRUBF/SL-3.27')).toBeNull()
    expect(resolveGldrubfFairOverlay('SI-3.27/USDRUBF')).toBeNull()
  })

  it('датированные тройники паритета → справедливая 100', () => {
    expect(resolveDatedTripleParityFair('GL-3.27*31.1/SI-3.27/GOLD-3.27')).toBe(
      DATED_TRIPLE_PARITY_FAIR,
    )
    expect(resolveDatedTripleParityFair('SL-3.27*31.1/SI-3.27/SILV-3.27')).toBe(
      DATED_TRIPLE_PARITY_FAIR,
    )
    expect(resolveDatedTripleParityFair('SI-3.27/CNY-3.27/UCNY-3.27')).toBe(
      DATED_TRIPLE_PARITY_FAIR,
    )
    expect(resolveDatedTripleParityFair('EU-3.27/SI-3.27/ED-3.27')).toBe(
      DATED_TRIPLE_PARITY_FAIR,
    )
    expect(resolveDatedTripleParityFair('GL-6.27*31.1/SI-6.27/GD-6.27')).toBe(
      DATED_TRIPLE_PARITY_FAIR,
    )
    expect(resolveDatedTripleParityFair('EU-6.27/SI-6.27/ED-6.27')).toBe(
      DATED_TRIPLE_PARITY_FAIR,
    )
  })

  it('вечники и разнобой экспираций не паритет 100', () => {
    expect(resolveDatedTripleParityFair('GLDRUBF*31.1/SI-3.27/GOLD-3.27')).toBeNull()
    expect(resolveDatedTripleParityFair('EURRUBF/SI-3.27/ED-3.27')).toBeNull()
    expect(resolveDatedTripleParityFair('SI-3.27/CNYRUBF/UCNY-3.27')).toBeNull()
    expect(resolveDatedTripleParityFair('EU-3.27/USDRUBF/ED-3.27')).toBeNull()
    expect(resolveDatedTripleParityFair('GL-3.27*31.1/SI-6.27/GOLD-3.27')).toBeNull()
    expect(resolveDatedTripleParityFair('SI-3.27/USDRUBF')).toBeNull()
  })
})
