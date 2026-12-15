import { describe, expect, it } from 'vitest'
import { parseNyFedFundsPercentFromJson } from './fed-funds-rate'

describe('parseNyFedFundsPercentFromJson', () => {
  it('берёт EFFR раньше SOFR', () => {
    const percent = parseNyFedFundsPercentFromJson({
      refRates: [
        { type: 'SOFR', percentRate: 4.13 },
        { type: 'EFFR', percentRate: 4.14 },
        { type: 'OBFR', percentRate: 4.13 },
      ],
    })
    expect(percent).toBe(4.14)
  })

  it('fallback на SOFR если нет EFFR', () => {
    expect(
      parseNyFedFundsPercentFromJson({
        refRates: [{ type: 'SOFR', percentRate: 4.13 }],
      }),
    ).toBe(4.13)
  })

  it('пустой ответ → null', () => {
    expect(parseNyFedFundsPercentFromJson({ refRates: [] })).toBeNull()
    expect(parseNyFedFundsPercentFromJson(null)).toBeNull()
  })
})
