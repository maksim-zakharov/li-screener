import { describe, expect, it } from 'vitest'
import {
  detectArbSiTwapPatterns,
  extractArbSiTwapLegs,
  formatMoscowDay,
  getArbSiTwapMarksForRange,
  listMoscowDaysInRange,
  moscowDayBoundsMs,
  patternsToArbSiTwapHits,
  setArbSiTwapMarks,
  snapTradeTimeToResolution,
  buildArbSiTwapMarks,
} from './arb-si-twap'

describe('arb-si-twap', () => {
  it('достаёт ноги SI-* из спреда и тройника', () => {
    expect(extractArbSiTwapLegs('SI-3.27/CNY-3.27')).toEqual(['SI-3.27'])
    expect(extractArbSiTwapLegs('SI-3.27/SI-6.27')).toEqual(['SI-3.27', 'SI-6.27'])
    expect(extractArbSiTwapLegs('GLDRUBF*31.1/SI-3.27/GOLD-3.27')).toEqual(['SI-3.27'])
    expect(extractArbSiTwapLegs('GL-3.27*31.1/SI-3.27/GOLD-3.27')).toEqual(['SI-3.27'])
    expect(extractArbSiTwapLegs('CNY-3.27/CNYRUBF')).toEqual([])
  })

  it('режет видимый диапазон на дни MSK', () => {
    const fromSec = Math.floor(Date.parse('2026-12-17T10:00:00+03:00') / 1000)
    const toSec = Math.floor(Date.parse('2026-12-18T12:00:00+03:00') / 1000)
    expect(listMoscowDaysInRange(fromSec, toSec)).toEqual(['2026-12-17', '2026-12-18'])
    expect(formatMoscowDay(Date.parse('2026-12-18T00:30:00+03:00'))).toBe('2026-12-18')
    expect(moscowDayBoundsMs('2026-12-18')?.fromMs).toBe(Date.parse('2026-12-18T00:00:00+03:00'))
  })

  it('снапит время к ТФ', () => {
    expect(snapTradeTimeToResolution(1_000_000_061, '1')).toBe(1_000_000_020)
    expect(snapTradeTimeToResolution(1_000_000_061, '15')).toBe(999_999_900)
  })

  it('детектит ровный TWAP и собирает marks', () => {
    const trades = []
    const start = Date.parse('2026-12-18T10:00:00+03:00')
    for (let i = 0; i < 6; i += 1) {
      trades.push({ timeMs: start + i * 2000, qty: 20, side: 'buy' as const })
    }
    const patterns = detectArbSiTwapPatterns(trades)
    expect(patterns.length).toBeGreaterThan(0)
    const hits = patternsToArbSiTwapHits('SI-3.27', patterns)
    expect(hits.length).toBeGreaterThan(0)
    const marks = buildArbSiTwapMarks(hits, patterns.map((pattern) => ({ symbol: 'SI-3.27', pattern })))
    expect(marks.length).toBeGreaterThan(0)
    expect(marks[0]?.imageUrl).toContain('data:image/svg+xml')
    setArbSiTwapMarks('SI-3.27/CNY-3.27', marks)
    const ranged = getArbSiTwapMarksForRange(
      'SI-3.27/CNY-3.27',
      Math.floor(start / 1000) - 60,
      Math.floor(start / 1000) + 3600,
      '1',
    )
    expect(ranged.length).toBeGreaterThan(0)
    expect(ranged[0]?.text).toBe('')
  })
})
