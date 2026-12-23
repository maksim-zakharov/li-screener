import { describe, expect, it } from 'vitest'
import {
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
})
