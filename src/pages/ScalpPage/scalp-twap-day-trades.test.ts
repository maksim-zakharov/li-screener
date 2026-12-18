import { describe, expect, it } from 'vitest'
import { resolveMoscowDayStartMs } from '@/ClusterChart/cluster-chart-today'
import {
  resolveScalpTwapDayWindow,
  splitScalpTwapDayChunksOldestFirst,
} from './scalp-twap-day-trades'

describe('resolveScalpTwapDayWindow', () => {
  it('начинает окно с полуночи Москвы, как кластерный график', () => {
    const nowMs = Date.UTC(2026, 11, 18, 10, 48, 0)
    const window = resolveScalpTwapDayWindow(nowMs)
    expect(window.fromMs).toBe(resolveMoscowDayStartMs(nowMs))
    expect(window.toMs).toBe(nowMs)
    expect(window.fromMs).toBeLessThan(window.toMs)
  })
})

describe('splitScalpTwapDayChunksOldestFirst', () => {
  it('покрывает день чанками без дыр от утра к вечеру', () => {
    const chunks = splitScalpTwapDayChunksOldestFirst({ fromMs: 0, toMs: 40 * 60_000 }, 15 * 60_000)
    expect(chunks).toEqual([
      { fromMs: 0, toMs: 15 * 60_000 },
      { fromMs: 15 * 60_000, toMs: 30 * 60_000 },
      { fromMs: 30 * 60_000, toMs: 40 * 60_000 },
    ])
  })
})
