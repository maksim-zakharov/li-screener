import { describe, expect, it } from 'vitest'
import {
  buildFairRateSeries,
  resolveFairRateAnnualAt,
} from './fair-rate-series'

describe('resolveFairRateAnnualAt', () => {
  const series = buildFairRateSeries(
    [
      { day: '2024-01-01', annual: 0.16 },
      { day: '2024-06-01', annual: 0.18 },
      { day: '2025-01-15', annual: 0.21 },
    ],
    0.16,
  )

  it('берёт последнюю ставку ≤ даты бара', () => {
    const before = Date.UTC(2024, 2, 1) / 1000
    const mid = Date.UTC(2024, 7, 1) / 1000
    const after = Date.UTC(2025, 5, 1) / 1000
    expect(resolveFairRateAnnualAt(series, before)).toBe(0.16)
    expect(resolveFairRateAnnualAt(series, mid)).toBe(0.18)
    expect(resolveFairRateAnnualAt(series, after)).toBe(0.21)
  })

  it('до первой точки — fallback', () => {
    const early = Date.UTC(2020, 0, 1) / 1000
    expect(resolveFairRateAnnualAt(series, early)).toBe(0.16)
  })
})
