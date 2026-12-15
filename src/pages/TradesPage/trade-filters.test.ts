import { describe, expect, it } from 'vitest'
import type { AggregatedTradeRow } from './aggregate-trades'
import {
  applyTradeCardFilters,
  hasActiveTradeFilters,
  normalizeTradeCardFilters,
} from './trade-filters'

function row(partial: Partial<AggregatedTradeRow> & Pick<AggregatedTradeRow, 'key' | 'side' | 'qty'>): AggregatedTradeRow {
  return {
    bucketMs: 0,
    firstTimeMs: 0,
    lastTimeMs: 0,
    minPrice: 1,
    maxPrice: 1,
    count: 1,
    ...partial,
  }
}

describe('trade-filters', () => {
  it('нормализует неизвестные значения в дефолт', () => {
    expect(normalizeTradeCardFilters({ side: 'x', minQty: -1 })).toEqual({
      side: 'all',
      minQty: 0,
    })
  })

  it('фильтрует по стороне и мин. объёму', () => {
    const rows = [
      row({ key: '1', side: 'buy', qty: 5 }),
      row({ key: '2', side: 'sell', qty: 20 }),
      row({ key: '3', side: 'buy', qty: 50 }),
    ]
    expect(applyTradeCardFilters(rows, { side: 'buy', minQty: 10 }).map((r) => r.key)).toEqual([
      '3',
    ])
  })

  it('hasActiveTradeFilters', () => {
    expect(hasActiveTradeFilters({ side: 'all', minQty: 0 })).toBe(false)
    expect(hasActiveTradeFilters({ side: 'buy', minQty: 0 })).toBe(true)
    expect(hasActiveTradeFilters({ side: 'all', minQty: 1 })).toBe(true)
  })
})
