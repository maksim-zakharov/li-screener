import { describe, expect, it } from 'vitest'
import type { Bar } from '@/assets/charting_library'
import {
  alorTfToSeconds,
  clampHistoryFromSec,
  historyFromSecForCountBack,
  selectBarsForTvPeriod,
} from '@/chart/alor-datafeed'

function bar(timeSec: number): Bar {
  return {
    time: timeSec * 1000,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
    volume: 1,
  }
}

describe('alorTfToSeconds', () => {
  it('парсит секунды и D/W/M', () => {
    expect(alorTfToSeconds('900')).toBe(900)
    expect(alorTfToSeconds('3600')).toBe(3600)
    expect(alorTfToSeconds('D')).toBe(86_400)
  })
})

describe('clampHistoryFromSec', () => {
  it('подрезает from к хвосту страницы (Binance 1500×15m)', () => {
    const to = 1_700_000_000
    const fromFar = 1_000_000_000
    const clamped = clampHistoryFromSec(fromFar, to, '900', 1500)
    expect(clamped).toBe(to - 1500 * 900)
    expect(clamped).toBeGreaterThan(fromFar)
  })

  it('не двигает from, если окно уже узкое', () => {
    const to = 1_700_000_000
    const from = to - 100 * 900
    expect(clampHistoryFromSec(from, to, '900', 1500)).toBe(from)
  })
})

describe('historyFromSecForCountBack', () => {
  it('расширяет from влево до countBack×tf', () => {
    const to = 1_700_000_000
    const from = to - 10 * 900
    expect(historyFromSecForCountBack(from, to, '900', 300)).toBe(to - 300 * 900)
  })

  it('countBack важнее wide from — сужает к хвосту', () => {
    const to = 1_700_000_000
    const from = to - 500 * 900
    expect(historyFromSecForCountBack(from, to, '900', 300)).toBe(to - 300 * 900)
  })
})

describe('selectBarsForTvPeriod', () => {
  const to = 1_700_000_300
  const bars = [100, 200, 250, 280, 290, 295].map((sec) => bar(1_700_000_000 + sec))

  it('to exclusive — бар на границе to отбрасывается', () => {
    const withEdge = [...bars, bar(to)]
    const selected = selectBarsForTvPeriod(withEdge, 1_700_000_000, to, 0)
    expect(selected.every((b) => b.time < to * 1000)).toBe(true)
    expect(selected.some((b) => b.time === to * 1000)).toBe(false)
  })

  it('если в [from,to) мало — добивает countBack левее from', () => {
    const from = 1_700_000_280
    const selected = selectBarsForTvPeriod(bars, from, to, 4)
    expect(selected).toHaveLength(4)
    expect(selected[0]!.time).toBeLessThan(from * 1000)
  })

  it('если в диапазоне ≥ countBack — не режет лишнее в диапазоне', () => {
    const from = 1_700_000_000
    const selected = selectBarsForTvPeriod(bars, from, to, 2)
    expect(selected.length).toBeGreaterThanOrEqual(2)
    expect(selected.every((b) => b.time >= from * 1000)).toBe(true)
  })
})
