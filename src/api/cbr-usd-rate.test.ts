import { describe, expect, it } from 'vitest'
import { calcUsdQuotedContractVolumeRub } from './cbr-usd-rate'

describe('calcUsdQuotedContractVolumeRub', () => {
  it('last × курс ЦБ', () => {
    expect(calcUsdQuotedContractVolumeRub(1288.33, 83.3603)).toBeCloseTo(1288.33 * 83.3603, 5)
  })

  it('отбрасывает невалидные', () => {
    expect(calcUsdQuotedContractVolumeRub(0, 80)).toBeNull()
    expect(calcUsdQuotedContractVolumeRub(100, 0)).toBeNull()
    expect(calcUsdQuotedContractVolumeRub(Number.NaN, 80)).toBeNull()
  })
})
