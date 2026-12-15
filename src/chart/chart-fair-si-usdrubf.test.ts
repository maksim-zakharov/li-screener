import { describe, expect, it } from 'vitest'
import {
  computeFairQuarterlySpreadValue,
  parseChartFairQuarterlyAlias,
  resolveChartFairQuarterlyOverlay,
} from './chart-fair-quarterly'

describe('chart-fair-quarterly', () => {
  it('резолвит SI / EU / CNY квартальные спреды', () => {
    expect(resolveChartFairQuarterlyOverlay('SI-12.26/USDRUBF')).toMatchObject({
      compareTicker: 'SI-12.26_fair_USDRUBF',
      futuresCode: 'SI-12.26',
      spotCode: 'USDRUBF',
      foreignRate: 'USD',
    })
    expect(resolveChartFairQuarterlyOverlay('EU-3.27/EURRUBF')).toMatchObject({
      compareTicker: 'EU-3.27_fair_EURRUBF',
      foreignRate: 'EUR',
    })
    expect(resolveChartFairQuarterlyOverlay('CNY-12.26/CNYRUBF')).toMatchObject({
      compareTicker: 'CNY-12.26_fair_CNYRUBF',
      foreignRate: 'CNY',
    })
    expect(resolveChartFairQuarterlyOverlay('SI-12.26/CNYRUBF')).toBeNull()
    expect(resolveChartFairQuarterlyOverlay('EU-12.26/CNY-12.26')).toBeNull()
  })

  it('парсит slash-free алиасы', () => {
    expect(parseChartFairQuarterlyAlias('EU-12.26_fair_EURRUBF')?.spotCode).toBe('EURRUBF')
    expect(parseChartFairQuarterlyAlias('CNY-3.27_fair_CNYRUBF')?.foreignRate).toBe('CNY')
  })

  it('у экспирации fair ≈ 100; до — (1+r_RUB·τ)/(1+r_f·τ)', () => {
    const expiry = 1_800_000_000
    expect(computeFairQuarterlySpreadValue(expiry, expiry, 0.16, 0.043)).toBe(100)
    expect(
      computeFairQuarterlySpreadValue(expiry - 365 * 86400, expiry, 0.16, 0.043),
    ).toBeCloseTo((100 * 1.16) / 1.043, 5)
  })
})
