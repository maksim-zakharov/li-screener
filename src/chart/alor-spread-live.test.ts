import { describe, expect, it } from 'vitest'
import type { Bar } from '@/assets/charting_library'
import {
  mergeCompositeLiveBars,
  mergeCompositeLiveBarsRelaxed,
  nextTimeForEmptyCompositeMerge,
  parseCompositeTicker,
} from '@/chart/alor-spread'

function bar(time: number, close: number): Bar {
  return { time, open: close, high: close, low: close, close, volume: 1 }
}

describe('mergeCompositeLiveBarsRelaxed', () => {
  const legs = parseCompositeTicker('BINANCE:BTCUSDT/BTC-12.26')!

  it('при одинаковом time — как обычный merge', () => {
    const t = 1_700_000_000_000
    const out = mergeCompositeLiveBarsRelaxed(
      [bar(t, 100), bar(t, 50)],
      legs,
      'BINANCE:BTCUSDT/BTC-12.26',
      900,
    )
    const exact = mergeCompositeLiveBars(
      [bar(t, 100), bar(t, 50)],
      legs,
      'BINANCE:BTCUSDT/BTC-12.26',
    )
    expect(out?.close).toBe(exact?.close)
  })

  it('при разном time всё равно даёт тик (BN ушёл вперёд)', () => {
    const step = 900_000
    const t0 = Math.floor(1_700_000_000_000 / step) * step
    const out = mergeCompositeLiveBarsRelaxed(
      [bar(t0 + step, 110), bar(t0, 50)],
      legs,
      'BINANCE:BTCUSDT/BTC-12.26',
      900,
    )
    expect(out).not.toBeNull()
    expect(out!.time).toBe(t0 + step)
    expect(out!.close).toBeCloseTo((110 / 50) * 100, 5)
  })
})

describe('nextTimeForEmptyCompositeMerge', () => {
  it('не отдаёт nextTime, если одна нога пустая (до листинга CEX)', () => {
    expect(
      nextTimeForEmptyCompositeMerge([[bar(1_700_000_000_000, 1)], []]),
    ).toBeUndefined()
  })

  it('если обе пустые — undefined', () => {
    expect(nextTimeForEmptyCompositeMerge([[], []])).toBeUndefined()
  })

  it('если обе с данными — nextTime в ms', () => {
    const t = 1_700_000_000_000
    expect(nextTimeForEmptyCompositeMerge([[bar(t, 1)], [bar(t + 1000, 1)]])).toBe(t)
  })
})
