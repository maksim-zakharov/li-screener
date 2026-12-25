import { describe, expect, it } from 'vitest'
import {
  isEurSiFxPair,
  resolveEurSiPairLotRatios,
  tickerToCustomArbPair,
} from '@/arbitrages/arb-pairs'

describe('isEurSiFxPair', () => {
  it('EURRUBF|EU / SI — синтетика EURUSD', () => {
    expect(isEurSiFxPair(['EURRUBF', 'SI-3.27'])).toBe(true)
    expect(isEurSiFxPair(['EU-3.27', 'SI-3.27'])).toBe(true)
    expect(isEurSiFxPair(['EU-6.27', 'SI-6.27'])).toBe(true)
  })

  it('другие пары и тройники — не EUR/SI', () => {
    expect(isEurSiFxPair(['SI-3.27', 'USDRUBF'])).toBe(false)
    expect(isEurSiFxPair(['EU-3.27', 'EURRUBF'])).toBe(false)
    expect(isEurSiFxPair(['EURRUBF', 'SI-3.27', 'ED-3.27'])).toBe(false)
    expect(isEurSiFxPair(['SI-3.27', 'EURRUBF'])).toBe(false)
  })
})

describe('resolveEurSiPairLotRatios', () => {
  it('без котировок оставляет 1:1', () => {
    expect(resolveEurSiPairLotRatios(null, null)).toEqual({
      lotRatios: [1, 1],
      defaultBaseLots: 1,
    })
  })

  it('EURRUBF ~88 и SI ~83170 → SI ≈ EURUSD', () => {
    const { lotRatios } = resolveEurSiPairLotRatios(88.15, 83170)
    expect(lotRatios[0]).toBe(1)
    expect(lotRatios[1]).toBeCloseTo(88.15 / 83.17, 8)
  })

  it('EU ~89485 и SI ~83170 нормализует тысячный масштаб', () => {
    const { lotRatios } = resolveEurSiPairLotRatios(89485, 83170)
    expect(lotRatios[1]).toBeCloseTo(89.485 / 83.17, 8)
  })
})

describe('tickerToCustomArbPair EUR/SI', () => {
  it('кастомный EURRUBF/SI получает запасные лоты синтетики', () => {
    const pair = tickerToCustomArbPair('EURRUBF/SI-3.27')
    expect(pair).not.toBeNull()
    expect(pair!.lotRatios).toEqual([1, 1])
    expect(pair!.defaultBaseLots).toBe(1)
  })
})
