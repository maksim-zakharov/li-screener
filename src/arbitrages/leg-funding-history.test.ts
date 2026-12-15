import { describe, expect, it } from 'vitest'
import {
  aggregateLegFundingPoints,
  legFundingBucketMs,
  legFundingLookbackMs,
  resolveLegFundingHistorySpec,
} from './leg-funding-history'

describe('leg-funding-history', () => {
  it('резолвит MOEX / CEX ноги', () => {
    expect(resolveLegFundingHistorySpec('USDRUBF')?.source).toBe('moex')
    expect(resolveLegFundingHistorySpec('BINANCE:XAUUSDT')?.unit).toBe('percent')
    expect(resolveLegFundingHistorySpec('BYBIT:BTCUSDT')?.source).toBe('bybit')
    expect(resolveLegFundingHistorySpec('FXPRO:XAUUSD')).toBeNull()
  })

  it('lookback и бакет по ТФ', () => {
    expect(legFundingLookbackMs('1D')).toBe(90 * 86_400_000)
    expect(legFundingBucketMs('4H')).toBe(14_400_000)
  })

  it('агрегирует last в бакет', () => {
    const points = [
      { timeMs: 0, value: 1 },
      { timeMs: 1_000, value: 2 },
      { timeMs: 3_600_000, value: 3 },
    ]
    expect(aggregateLegFundingPoints(points, '1H')).toEqual([
      { timeMs: 0, value: 2 },
      { timeMs: 3_600_000, value: 3 },
    ])
  })
})
