import { describe, expect, it } from 'vitest'
import type { OiHistoryPoint } from '@/api/oi-service'
import {
  buildOiScreenerLine,
  calcOiScreenerDelta5m,
  calcOiScreenerMinMax,
  resolveOiScreenerValue,
} from './oi-screener-series'

const sample: OiHistoryPoint = {
  time: 1_000,
  fizLong: 10,
  fizShort: -4,
  yurLong: 100,
  yurShort: -40,
  value: 110,
}

describe('oi-screener-series', () => {
  it('берёт long/short по участнику', () => {
    expect(resolveOiScreenerValue(sample, 'fiz', 'buy')).toBe(10)
    expect(resolveOiScreenerValue(sample, 'fiz', 'sell')).toBe(4)
    expect(resolveOiScreenerValue(sample, 'yur', 'buy')).toBe(100)
    expect(resolveOiScreenerValue(sample, 'yur', 'sell')).toBe(40)
  })

  it('строит линию и дельту 5м', () => {
    const history: OiHistoryPoint[] = [
      { ...sample, time: 1_000, yurLong: 100 },
      { ...sample, time: 1_300, yurLong: 110 },
      { ...sample, time: 1_600, yurLong: 130 },
    ]
    const line = buildOiScreenerLine(history, 'yur', 'buy', 3, 1_600)
    expect(line.map((p) => p.value)).toEqual([100, 110, 130])
    expect(calcOiScreenerDelta5m(line)).toBe(20)
  })

  it('мин/макс за окно', () => {
    const line = [
      { time: 100, value: 5 },
      { time: 200, value: 9 },
      { time: 300, value: 7 },
    ]
    expect(calcOiScreenerMinMax(line, 1, 300)).toEqual({ min: 5, max: 9 })
  })
})
