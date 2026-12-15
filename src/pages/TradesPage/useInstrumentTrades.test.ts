import { describe, expect, it } from 'vitest'
import { resolveMoscowDayStartMs } from '@/ClusterChart/cluster-chart-today'
import { splitTradesDayChunksNewestFirst } from './useInstrumentTrades'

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
