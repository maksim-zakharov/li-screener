import { describe, expect, it } from 'vitest'
import {
  computeFairQuarterlySpreadValue,
  computeFairQuarterlySpreadValueAt,
  parseChartFairQuarterlyAlias,
  resolveChartFairQuarterlyOverlay,
} from './chart-fair-quarterly'
import { buildFairRateSeries } from './fair-rate-series'

describe('chart-fair-quarterly', () => {
  it('резолвит SI / EU / CNY квартальные спреды', () => {
    expect(resolveChartFairQuarterlyOverlay('SI-3.27/USDRUBF')).toMatchObject({
      compareTicker: 'SI-3.27_fair_USDRUBF',
      futuresCode: 'SI-3.27',
      spotCode: 'USDRUBF',
      foreignRate: 'USD',
      invertChartOrder: false,
    })
    expect(resolveChartFairQuarterlyOverlay('EU-6.27/EURRUBF')).toMatchObject({
      compareTicker: 'EU-6.27_fair_EURRUBF',
      foreignRate: 'EUR',
    })
    expect(resolveChartFairQuarterlyOverlay('CNY-3.27/CNYRUBF')).toMatchObject({
      compareTicker: 'CNY-3.27_fair_CNYRUBF',
      foreignRate: 'CNY',
    })
    expect(resolveChartFairQuarterlyOverlay('SI-3.27/CNYRUBF')).toBeNull()
    expect(resolveChartFairQuarterlyOverlay('EU-3.27/CNY-3.27')).toBeNull()
  })

  it('резолвит GLDRUBF/GL-* со спотом GLDRUB_TOM', () => {
    expect(resolveChartFairQuarterlyOverlay('GLDRUBF/GL-3.27')).toMatchObject({
      compareTicker: 'GL-3.27_fair_GLDRUB_TOM',
      futuresCode: 'GL-3.27',
      spotCode: 'GLDRUB_TOM',
      chartSpotCode: 'GLDRUBF',
      foreignRate: 'NONE',
      invertChartOrder: true,
    })
    expect(resolveChartFairQuarterlyOverlay('GLDRUBF/GL-6.27')?.futuresCode).toBe('GL-6.27')
    expect(resolveChartFairQuarterlyOverlay('GL-3.27/GLDRUBF')).toBeNull()
    expect(resolveChartFairQuarterlyOverlay('GLDRUBF/GLDRUB_TOM')).toBeNull()
  })

  it('парсит slash-free алиасы', () => {
    expect(parseChartFairQuarterlyAlias('EU-3.27_fair_EURRUBF')?.spotCode).toBe('EURRUBF')
    expect(parseChartFairQuarterlyAlias('CNY-6.27_fair_CNYRUBF')?.foreignRate).toBe('CNY')
    expect(parseChartFairQuarterlyAlias('GL-3.27_fair_GLDRUB_TOM')).toMatchObject({
      spotCode: 'GLDRUB_TOM',
      invertChartOrder: true,
    })
  })

  it('у экспирации fair ≈ 100; до — (1+r_RUB·τ)/(1+r_f·τ)', () => {
    const expiry = 1_800_000_000
    expect(computeFairQuarterlySpreadValue(expiry, expiry, 0.16, 0.043)).toBe(100)
    expect(
      computeFairQuarterlySpreadValue(expiry - 365 * 86400, expiry, 0.16, 0.043),
    ).toBeCloseTo((100 * 1.16) / 1.043, 5)
  })

  it('GLDRUBF/GL: инверсия CIP, lease=0 → 100/(1+r_RUB·τ)', () => {
    const expiry = 1_800_000_000
    expect(
      computeFairQuarterlySpreadValue(expiry, expiry, 0.16, 0, 100, true),
    ).toBe(100)
    expect(
      computeFairQuarterlySpreadValue(expiry - 365 * 86400, expiry, 0.16, 0, 100, true),
    ).toBeCloseTo(100 / 1.16, 5)
  })

  it('as-of по дате бара меняет r_RUB/r_foreign', () => {
    const expiry = Date.UTC(2026, 11, 15) / 1000
    const rub = buildFairRateSeries(
      [
        { day: '2024-01-01', annual: 0.16 },
        { day: '2025-01-01', annual: 0.21 },
      ],
      0.16,
    )
    const usd = buildFairRateSeries(
      [
        { day: '2024-01-01', annual: 0.05 },
        { day: '2025-01-01', annual: 0.043 },
      ],
      0.043,
    )
    const early = Date.UTC(2024, 5, 1) / 1000
    const late = Date.UTC(2025, 5, 1) / 1000
    const earlyFair = computeFairQuarterlySpreadValueAt(early, expiry, rub, usd)
    const lateFair = computeFairQuarterlySpreadValueAt(late, expiry, rub, usd)
    expect(earlyFair).not.toBeCloseTo(lateFair, 2)
    expect(earlyFair).toBeCloseTo(
      computeFairQuarterlySpreadValue(early, expiry, 0.16, 0.05),
      8,
    )
    expect(lateFair).toBeCloseTo(
      computeFairQuarterlySpreadValue(late, expiry, 0.21, 0.043),
      8,
    )
  })
})
