import { describe, expect, it } from 'vitest'
import {
  GOLD_TRIPLE_GRAMS,
  GOLD_TRIPLE_METAL_LOTS,
  SILVER_TRIPLE_GRAMS,
  SILVER_TRIPLE_METAL_LOTS,
  normalizeCustomArbTicker,
  normalizeMetalTripleTicker,
  tickerToCustomArbPair,
} from './arb-pairs'

describe('tickerToCustomArbPair', () => {
  it('пустой / одна нога → null', () => {
    expect(tickerToCustomArbPair('')).toBeNull()
    expect(tickerToCustomArbPair('SI-3.27')).toBeNull()
    expect(tickerToCustomArbPair('SI-3.27/')).toBeNull()
  })

  it('две ноги → 1:1', () => {
    const pair = tickerToCustomArbPair(' SI-3.27 / EU-3.27 ')
    expect(pair).not.toBeNull()
    expect(pair!.ticker).toBe('SI-3.27/EU-3.27')
    expect(pair!.id).toBe('SI-3.27/EU-3.27')
    expect(pair!.description).toBe('Кастомный')
    expect(pair!.lotRatios).toEqual([1, 1])
    expect(pair!.defaultBaseLots).toBe(1)
  })

  it('normalizeCustomArbTicker чистит пробелы', () => {
    expect(normalizeCustomArbTicker(' A / B / C ')).toBe('A/B/C')
  })

  it('известный metal triple → ratios как builtin', () => {
    const pair = tickerToCustomArbPair('GLDRUBF*31.1/SI-3.27/GOLD-3.27')
    expect(pair).not.toBeNull()
    expect(pair!.lotRatios[0]).toBe(GOLD_TRIPLE_GRAMS)
    expect(pair!.lotRatios[2]).toBe(GOLD_TRIPLE_METAL_LOTS)
    expect(pair!.defaultBaseLots).toBe(GOLD_TRIPLE_GRAMS)
    expect(pair!.description).toBe('Кастомный')
  })

  it('GL/SI/GOLD без *31.1 → дописывает множитель и лотности тройника', () => {
    expect(normalizeMetalTripleTicker('GL-3.27/SI-3.27/GOLD-3.27')).toBe(
      'GL-3.27*31.1/SI-3.27/GOLD-3.27',
    )
    const pair = tickerToCustomArbPair('GL-3.27/SI-3.27/GD-3.27')
    expect(pair).not.toBeNull()
    expect(pair!.ticker).toBe('GL-3.27*31.1/SI-3.27/GD-3.27')
    expect(pair!.lotRatios[0]).toBe(GOLD_TRIPLE_GRAMS)
    expect(pair!.lotRatios[2]).toBe(GOLD_TRIPLE_METAL_LOTS)
    expect(pair!.defaultBaseLots).toBe(GOLD_TRIPLE_GRAMS)
  })

  it('SL/SI/SILV без *31.1 → дописывает множитель и лотности серебра', () => {
    expect(normalizeMetalTripleTicker('SL-3.27/SI-3.27/SILV-3.27')).toBe(
      'SL-3.27*31.1/SI-3.27/SILV-3.27',
    )
    const pair = tickerToCustomArbPair('SL-3.27/SI-3.27/SILV-3.27')
    expect(pair).not.toBeNull()
    expect(pair!.ticker).toBe('SL-3.27*31.1/SI-3.27/SILV-3.27')
    expect(pair!.lotRatios[0]).toBe(SILVER_TRIPLE_GRAMS)
    expect(pair!.lotRatios[2]).toBe(SILVER_TRIPLE_METAL_LOTS)
    expect(pair!.defaultBaseLots).toBe(SILVER_TRIPLE_GRAMS)
  })

  it('ED тройник → fallback lotRatios [1, 0, 1]', () => {
    const pair = tickerToCustomArbPair('EURRUBF/USDRUBF/ED-3.27')
    expect(pair).not.toBeNull()
    expect(pair!.lotRatios).toEqual([1, 0, 1])
  })

  it('произвольный тройник без эвристики → 1:1:1', () => {
    const pair = tickerToCustomArbPair('AAA-3.27/BBB-3.27/CCC-3.27')
    expect(pair).not.toBeNull()
    expect(pair!.lotRatios).toEqual([1, 1, 1])
  })
})
