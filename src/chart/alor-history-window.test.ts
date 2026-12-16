import { describe, expect, it } from 'vitest'
import { alorTfToSeconds, clampHistoryFromSec } from '@/chart/alor-datafeed'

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
