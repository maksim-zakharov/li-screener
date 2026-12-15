import { describe, expect, it } from 'vitest'
import {
  mergeAggregatedTrades,
  TRADES_AGGREGATE_MS,
  type RawTradePrint,
} from './aggregate-trades'

describe('mergeAggregatedTrades', () => {
  it('склеивает сделки одной стороны в окне 200 мс', () => {
    const incoming: RawTradePrint[] = [
      { timeMs: 1000, price: 10, qty: 1, side: 'buy' },
      { timeMs: 1150, price: 10.5, qty: 2, side: 'buy' },
      { timeMs: 1199, price: 9.5, qty: 3, side: 'buy' },
    ]
    const rows = mergeAggregatedTrades([], incoming)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.qty).toBe(6)
    expect(rows[0]?.count).toBe(3)
    expect(rows[0]?.minPrice).toBe(9.5)
    expect(rows[0]?.maxPrice).toBe(10.5)
    expect(rows[0]?.bucketMs).toBe(Math.floor(1000 / TRADES_AGGREGATE_MS) * TRADES_AGGREGATE_MS)
  })

  it('не смешивает buy и sell в одном бакете', () => {
    const incoming: RawTradePrint[] = [
      { timeMs: 1000, price: 10, qty: 1, side: 'buy' },
      { timeMs: 1010, price: 10, qty: 2, side: 'sell' },
    ]
    const rows = mergeAggregatedTrades([], incoming)
    expect(rows).toHaveLength(2)
  })

  it('выносит сделки за границей окна в новый бакет', () => {
    const incoming: RawTradePrint[] = [
      { timeMs: 1000, price: 10, qty: 1, side: 'buy' },
      { timeMs: 1000 + TRADES_AGGREGATE_MS, price: 11, qty: 1, side: 'buy' },
    ]
    const rows = mergeAggregatedTrades([], incoming)
    expect(rows).toHaveLength(2)
    expect(rows[0]?.lastTimeMs).toBeGreaterThan(rows[1]?.lastTimeMs ?? 0)
  })
})
