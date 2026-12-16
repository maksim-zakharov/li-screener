import { describe, expect, it } from 'vitest'
import {
  bareMoexLegCode,
  calcAlorMoexContractVolumeRub,
  parseAlorMoexMarginRub,
  parseAlorMoexPnlScale,
  parseAlorMoexSecurityLast,
} from '@/arbitrages/alor-moex-leg-metrics'

describe('alor-moex-leg-metrics', () => {
  it('bareMoexLegCode снимает MOEX:', () => {
    expect(bareMoexLegCode('MOEX:USDRUBF')).toBe('USDRUBF')
    expect(bareMoexLegCode('SI-12.26')).toBe('SI-12.26')
  })

  it('парсит minstep/pricestep и считает объём', () => {
    const scale = parseAlorMoexPnlScale({ minstep: 0.1, pricestep: 8.12 })
    expect(scale).toEqual({ minstep: 0.1, pricestep: 8.12 })
    expect(calcAlorMoexContractVolumeRub(81.2, scale!)).toBeCloseTo(6593.44, 5)
  })

  it('fallback pricestep = lotsize × minstep', () => {
    expect(parseAlorMoexPnlScale({ minstep: 0.1, lotsize: 1 })).toEqual({
      minstep: 0.1,
      pricestep: 0.1,
    })
  })

  it('парсит marginbuy', () => {
    expect(parseAlorMoexMarginRub({ marginbuy: 12_500 })).toBe(12_500)
    expect(parseAlorMoexMarginRub({ marginsell: 9_000 })).toBe(9_000)
    expect(parseAlorMoexMarginRub({})).toBeNull()
  })

  it('парсит last из Security', () => {
    expect(parseAlorMoexSecurityLast({ last_price: 80.5 })).toBe(80.5)
    expect(parseAlorMoexSecurityLast({ bid: 80, ask: 82 })).toBe(81)
  })
})
