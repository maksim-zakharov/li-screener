import { describe, expect, it } from 'vitest'
import {
  buildFairSiUsdrubfBar,
  computeFairSiUsdrubfSpreadValue,
  parseChartFairSiUsdrubfAlias,
  resolveChartFairSiUsdrubfOverlay,
} from './chart-fair-si-usdrubf'

describe('chart-fair-si-usdrubf', () => {
  it('резолвит Overlay для SI/USDRUBF', () => {
    expect(resolveChartFairSiUsdrubfOverlay('SI-12.26/USDRUBF')).toEqual({
      compareTicker: 'SI-12.26_fair_USDRUBF',
      compareLabel: 'Fair SI-12.26/USDRUBF',
      siCode: 'SI-12.26',
      spotCode: 'USDRUBF',
    })
    expect(resolveChartFairSiUsdrubfOverlay('SI-12.26/CNYRUBF')).toBeNull()
    expect(resolveChartFairSiUsdrubfOverlay('EU-12.26/USDRUBF')).toBeNull()
  })

  it('парсит slash-free алиас', () => {
    expect(parseChartFairSiUsdrubfAlias('SI-12.26_fair_USDRUBF')).toEqual({
      siCode: 'SI-12.26',
      spotCode: 'USDRUBF',
    })
    expect(parseChartFairSiUsdrubfAlias('SI-12.26/USDRUBF')).toBeNull()
  })

  it('у экспирации fair ≈ 100; до экспирации — (1+r_RUB·τ)/(1+r_USD·τ)', () => {
    const expiry = 1_800_000_000
    const atExpiry = computeFairSiUsdrubfSpreadValue(expiry, expiry, 0.16, 0.043)
    expect(atExpiry).toBe(100)

    const yearBefore = computeFairSiUsdrubfSpreadValue(expiry - 365 * 86400, expiry, 0.16, 0.043)
    expect(yearBefore).toBeCloseTo((100 * 1.16) / 1.043, 5)

    const onlyRub = computeFairSiUsdrubfSpreadValue(expiry - 365 * 86400, expiry, 0.16, 0)
    expect(onlyRub).toBeCloseTo(116, 5)
  })

  it('строит плоский бар на времени спота', () => {
    const bar = buildFairSiUsdrubfBar(1_700_000_000_000, 1_700_000_000 + 86400, 0.1, 0.043)
    expect(bar.open).toBe(bar.close)
    expect(bar.high).toBe(bar.close)
    expect(bar.low).toBe(bar.close)
    expect(bar.time).toBe(1_700_000_000_000)
  })
})
