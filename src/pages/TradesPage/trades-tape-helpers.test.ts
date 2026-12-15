import { describe, expect, it } from 'vitest'
import { resolveMoscowDayStartMs } from '@/ClusterChart/cluster-chart-today'
import type { AggregatedTradeRow } from './aggregate-trades'
import {
  applyTapeUpsert,
  mapAlorTradeToPrint,
  splitTradesDayChunksNewestFirst,
} from './trades-tape-helpers'

describe('splitTradesDayChunksNewestFirst', () => {
  it('покрывает день от MSK midnight до now, newest first', () => {
    const nowMs = Date.parse('2026-03-15T12:00:00+03:00')
    const dayStart = resolveMoscowDayStartMs(nowMs)
    const chunks = splitTradesDayChunksNewestFirst(dayStart, nowMs, 60 * 60 * 1000)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks[0]?.toMs).toBe(nowMs)
    expect(chunks[chunks.length - 1]?.fromMs).toBe(dayStart)
    for (let i = 0; i < chunks.length - 1; i += 1) {
      expect(chunks[i]!.fromMs).toBe(chunks[i + 1]!.toMs)
    }
  })
})

describe('mapAlorTradeToPrint', () => {
  it('маппит buy/sell и id', () => {
    const print = mapAlorTradeToPrint({
      id: '123',
      price: 10,
      qty: 2,
      side: 'sell',
      timestamp: 1_700_000_000_000,
    })
    expect(print).toEqual({
      timeMs: 1_700_000_000_000,
      price: 10,
      qty: 2,
      side: 'sell',
      id: '123',
    })
  })

  it('отбрасывает нулевую цену', () => {
    expect(
      mapAlorTradeToPrint({
        price: 0,
        qty: 1,
        side: 'buy',
        timestamp: 1,
      }),
    ).toBeNull()
  })
})

describe('applyTapeUpsert', () => {
  it('обновляет бакет по key и сохраняет сортировку новые сверху', () => {
    const prev: AggregatedTradeRow[] = [
      {
        key: '200|buy',
        bucketMs: 200,
        firstTimeMs: 200,
        lastTimeMs: 250,
        side: 'buy',
        qty: 1,
        minPrice: 10,
        maxPrice: 10,
        count: 1,
      },
      {
        key: '100|sell',
        bucketMs: 100,
        firstTimeMs: 100,
        lastTimeMs: 100,
        side: 'sell',
        qty: 5,
        minPrice: 9,
        maxPrice: 9,
        count: 1,
      },
    ]
    const upsert: AggregatedTradeRow[] = [
      {
        key: '200|buy',
        bucketMs: 200,
        firstTimeMs: 200,
        lastTimeMs: 280,
        side: 'buy',
        qty: 3,
        minPrice: 10,
        maxPrice: 11,
        count: 2,
      },
      {
        key: '300|buy',
        bucketMs: 300,
        firstTimeMs: 300,
        lastTimeMs: 300,
        side: 'buy',
        qty: 1,
        minPrice: 12,
        maxPrice: 12,
        count: 1,
      },
    ]
    const next = applyTapeUpsert(prev, upsert)
    expect(next.map((r) => r.key)).toEqual(['300|buy', '200|buy', '100|sell'])
    expect(next[1]?.qty).toBe(3)
  })
})
