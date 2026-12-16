import { describe, expect, it } from 'vitest'
import {
  GOLD_TRIPLE_GRAMS,
  GOLD_TRIPLE_METAL_LOTS,
  normalizeCustomArbTicker,
  tickerToCustomArbPair,
} from './arb-pairs'

describe('tickerToCustomArbPair', () => {
  it('пустой / одна нога → null', () => {
    expect(tickerToCustomArbPair('')).toBeNull()
    expect(tickerToCustomArbPair('SI-12.26')).toBeNull()
    expect(tickerToCustomArbPair('SI-12.26/')).toBeNull()
  })

  it('две ноги → 1:1', () => {
    const pair = tickerToCustomArbPair(' SI-12.26 / EU-12.26 ')
    expect(pair).not.toBeNull()
    expect(pair!.ticker).toBe('SI-12.26/EU-12.26')
    expect(pair!.id).toBe('SI-12.26/EU-12.26')
    expect(pair!.description).toBe('Кастомный')
    expect(pair!.lotRatios).toEqual([1, 1])
    expect(pair!.defaultBaseLots).toBe(1)
  })

  it('normalizeCustomArbTicker чистит пробелы', () => {
    expect(normalizeCustomArbTicker(' A / B / C ')).toBe('A/B/C')
  })

  it('известный metal triple → ratios как builtin', () => {
    const pair = tickerToCustomArbPair('GLDRUBF*31.1/SI-12.26/GOLD-12.26')
    expect(pair).not.toBeNull()
    expect(pair!.lotRatios[0]).toBe(GOLD_TRIPLE_GRAMS)
    expect(pair!.lotRatios[2]).toBe(GOLD_TRIPLE_METAL_LOTS)
    expect(pair!.defaultBaseLots).toBe(GOLD_TRIPLE_GRAMS)
    expect(pair!.description).toBe('Кастомный')
  })

  it('ED тройник → fallback lotRatios [1, 0, 1]', () => {
    const pair = tickerToCustomArbPair('EURRUBF/USDRUBF/ED-12.26')
    expect(pair).not.toBeNull()
    expect(pair!.lotRatios).toEqual([1, 0, 1])
  })

  it('произвольный тройник без эвристики → 1:1:1', () => {
    const pair = tickerToCustomArbPair('AAA-12.26/BBB-12.26/CCC-12.26')
    expect(pair).not.toBeNull()
    expect(pair!.lotRatios).toEqual([1, 1, 1])
  })
})
