import { describe, expect, it } from 'vitest'
import {
  applyFairQuarterlyBarOffset,
  computeFairQuarterlySpreadValue,
  computeFairQuarterlySpreadValueAt,
  isChartFairQuarterlyAlias,
  parseChartFairQuarterlyAlias,
  resolveChartFairCustomOffsets,
  resolveChartFairQuarterlyChartOverlays,
  resolveChartFairQuarterlyOverlay,
  shouldHideChartFairMainOverlay,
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
      compareTicker: 'CNY-3.27_fair_CNYRUB_TOM',
      futuresCode: 'CNY-3.27',
      spotCode: 'CNYRUB_TOM',
      chartSpotCode: 'CNYRUBF',
      foreignRate: 'CNY',
      offset: 0,
    })
    expect(resolveChartFairCustomOffsets('CNY-3.27/CNYRUBF')).toEqual([-0.74, -0.58])
    expect(shouldHideChartFairMainOverlay('CNY-3.27/CNYRUBF')).toBe(true)
    expect(resolveChartFairQuarterlyChartOverlays('CNY-3.27/CNYRUBF')).toEqual([
      expect.objectContaining({
        compareTicker: 'CNY-3.27_fair_CNYRUB_TOM_off_-0.74',
        offset: -0.74,
      }),
      expect.objectContaining({
        compareTicker: 'CNY-3.27_fair_CNYRUB_TOM_off_-0.58',
        offset: -0.58,
      }),
    ])
    expect(shouldHideChartFairMainOverlay('CNY-6.27/CNYRUBF')).toBe(false)
    expect(resolveChartFairCustomOffsets('CNY-6.27/CNYRUBF')).toEqual([])
    expect(resolveChartFairQuarterlyChartOverlays('SI-3.27/USDRUBF')).toHaveLength(1)
    expect(resolveChartFairQuarterlyOverlay('CNY-6.27/CNYRUB_TOM')).toMatchObject({
      compareTicker: 'CNY-6.27_fair_CNYRUB_TOM',
      spotCode: 'CNYRUB_TOM',
      foreignRate: 'CNY',
    })
    expect(resolveChartFairQuarterlyOverlay('SI-3.27/CNYRUBF')).toBeNull()
    expect(resolveChartFairQuarterlyOverlay('EU-3.27/CNY-3.27')).toBeNull()
    expect(resolveChartFairQuarterlyOverlay('EURRUBF/SI-3.27')).toBeNull()
  })

  it('резолвит GLDRUBF/GL-* и SLVRUBF/SL-* со спотом TOM', () => {
    expect(resolveChartFairQuarterlyOverlay('GLDRUBF/GL-3.27')).toMatchObject({
      compareTicker: 'GL-3.27_fair_GLDRUB_TOM',
      futuresCode: 'GL-3.27',
      spotCode: 'GLDRUB_TOM',
      chartSpotCode: 'GLDRUBF',
      foreignRate: 'NONE',
      invertChartOrder: true,
    })
    expect(resolveChartFairCustomOffsets('GLDRUBF/GL-3.27')).toEqual([0.45])
    expect(shouldHideChartFairMainOverlay('GLDRUBF/GL-3.27')).toBe(false)
    expect(resolveChartFairQuarterlyChartOverlays('GLDRUBF/GL-3.27')).toEqual([
      expect.objectContaining({
        compareTicker: 'GL-3.27_fair_GLDRUB_TOM',
        offset: 0,
      }),
      expect.objectContaining({
        compareTicker: 'GL-3.27_fair_GLDRUB_TOM_off_0.45',
        offset: 0.45,
      }),
    ])
    expect(resolveChartFairCustomOffsets('GLDRUBF/GL-6.27')).toEqual([])
    expect(resolveChartFairQuarterlyOverlay('SLVRUBF/SL-6.27')).toMatchObject({
      compareTicker: 'SL-6.27_fair_SLVRUB_TOM',
      futuresCode: 'SL-6.27',
      spotCode: 'SLVRUB_TOM',
      chartSpotCode: 'SLVRUBF',
      foreignRate: 'NONE',
      invertChartOrder: true,
    })
    expect(resolveChartFairQuarterlyOverlay('GL-3.27/GLDRUBF')).toBeNull()
    expect(resolveChartFairQuarterlyOverlay('SLVRUBF/SLVRUB_TOM')).toBeNull()
  })

  it('тройник GLDRUBF×oz/SI/GOLD — fair; с USDRUBF — без fair (BB)', () => {
    expect(resolveChartFairQuarterlyOverlay('GLDRUBF*31.1/SI-3.27/GOLD-3.27')).toMatchObject({
      compareTicker: 'GLDRUBF_fair_SI-3.27_GOLD-3.27',
      futuresCode: 'SI-3.27',
      spotCode: 'GLDRUB_TOM',
      foreignRate: 'NONE',
      invertChartOrder: true,
    })
    expect(
      resolveChartFairQuarterlyOverlay('GLDRUBF*31.1035/SI-3.27/GD-3.27'),
    ).toMatchObject({
      compareTicker: 'GLDRUBF_fair_SI-3.27_GOLD-3.27',
      futuresCode: 'SI-3.27',
      spotCode: 'GLDRUB_TOM',
      foreignRate: 'NONE',
      invertChartOrder: true,
    })
    expect(resolveChartFairQuarterlyOverlay('GLDRUBF*31.1/USDRUBF/GOLD-3.27')).toBeNull()
    expect(resolveChartFairQuarterlyOverlay('GLDRUBF*31.1/USDRUBF/GOLD-6.27')).toBeNull()
    expect(resolveChartFairQuarterlyOverlay('GL-3.27*31.1/SI-3.27/GOLD-3.27')).toBeNull()
    expect(resolveChartFairQuarterlyOverlay('GL-6.27*31.1/SI-6.27/GOLD-6.27')).toBeNull()
    expect(parseChartFairQuarterlyAlias('GLDRUBF_fair_USDRUBF_GOLD-6.27')).toBeNull()
    expect(isChartFairQuarterlyAlias('GLDRUBF_fair_USDRUBF_GOLD-6.27')).toBe(true)
    expect(resolveChartFairQuarterlyOverlay('SLVRUBF*31.1/SI-3.27/SILV-3.27')).toMatchObject({
      spotCode: 'SLVRUB_TOM',
      foreignRate: 'NONE',
      invertChartOrder: true,
    })
    expect(resolveChartFairQuarterlyOverlay('SLVRUBF*31.1/USDRUBF/SILV-3.27')).toBeNull()
  })

  it('тройник: fair = 100/(1+r_RUB·τ), растёт к 100', () => {
    const expiry = 1_800_000_000
    const far = computeFairQuarterlySpreadValue(
      expiry - 365 * 86400,
      expiry,
      0.16,
      0,
      100,
      true,
    )
    const near = computeFairQuarterlySpreadValue(
      expiry - 30 * 86400,
      expiry,
      0.16,
      0,
      100,
      true,
    )
    expect(far).toBeCloseTo(100 / 1.16, 5)
    expect(far).toBeLessThan(100)
    expect(near).toBeGreaterThan(far)
  })

  it('парсит slash-free алиасы', () => {
    expect(parseChartFairQuarterlyAlias('EU-3.27_fair_EURRUBF')?.spotCode).toBe('EURRUBF')
    expect(parseChartFairQuarterlyAlias('CNY-6.27_fair_CNYRUB_TOM')?.spotCode).toBe(
      'CNYRUB_TOM',
    )
    expect(parseChartFairQuarterlyAlias('CNY-6.27_fair_CNYRUB_TOM')?.foreignRate).toBe('CNY')
    expect(parseChartFairQuarterlyAlias('CNY-3.27_fair_CNYRUB_TOM_off_-0.74')).toMatchObject({
      compareTicker: 'CNY-3.27_fair_CNYRUB_TOM_off_-0.74',
      futuresCode: 'CNY-3.27',
      spotCode: 'CNYRUB_TOM',
      offset: -0.74,
    })
    expect(parseChartFairQuarterlyAlias('CNY-3.27_fair_CNYRUB_TOM_off_-0.58')).toMatchObject({
      offset: -0.58,
    })
    expect(isChartFairQuarterlyAlias('CNY-3.27_fair_CNYRUB_TOM_off_-0.74')).toBe(true)
    expect(isChartFairQuarterlyAlias('CNY-3.27_fair_CNYRUB_TOM_off_-0.58')).toBe(true)
    expect(parseChartFairQuarterlyAlias('CNY-6.27_fair_CNYRUBF')).toBeNull()
    expect(isChartFairQuarterlyAlias('CNY-6.27_fair_CNYRUBF')).toBe(true)
    expect(parseChartFairQuarterlyAlias('GL-3.27_fair_GLDRUB_TOM')).toMatchObject({
      spotCode: 'GLDRUB_TOM',
      invertChartOrder: true,
    })
    expect(parseChartFairQuarterlyAlias('GL-3.27_fair_GLDRUB_TOM_off_0.45')).toMatchObject({
      compareTicker: 'GL-3.27_fair_GLDRUB_TOM_off_0.45',
      futuresCode: 'GL-3.27',
      spotCode: 'GLDRUB_TOM',
      invertChartOrder: true,
      offset: 0.45,
    })
    expect(isChartFairQuarterlyAlias('GL-3.27_fair_GLDRUB_TOM_off_0.45')).toBe(true)
    expect(parseChartFairQuarterlyAlias('SL-3.27_fair_SLVRUB_TOM')?.spotCode).toBe(
      'SLVRUB_TOM',
    )
    expect(parseChartFairQuarterlyAlias('GLDRUBF_fair_SI-3.27_GOLD-3.27')).toMatchObject({
      foreignRate: 'NONE',
      spotCode: 'GLDRUB_TOM',
      futuresCode: 'SI-3.27',
      invertChartOrder: true,
    })
  })

  it('сдвигает бар fair на кастомное отклонение', () => {
    const bar = applyFairQuarterlyBarOffset(
      { time: 1, open: 102.5, high: 102.5, low: 102.5, close: 102.5, volume: 0 },
      -0.7,
    )
    expect(bar.close).toBeCloseTo(101.8, 8)
    expect(bar.open).toBeCloseTo(101.8, 8)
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
