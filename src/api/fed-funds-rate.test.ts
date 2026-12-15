import { describe, expect, it } from 'vitest'
import {
  parseNyFedFundsHistoryPercentFromJson,
  parseNyFedFundsPercentFromJson,
} from './fed-funds-rate'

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

describe('parseNyFedFundsHistoryPercentFromJson', () => {
  it('парсит effectiveDate + percentRate (только EFFR)', () => {
    expect(
      parseNyFedFundsHistoryPercentFromJson({
        refRates: [
          { type: 'EFFR', effectiveDate: '2024-01-02', percentRate: 5.33 },
          { type: 'SOFR', effectiveDate: '2024-01-02', percentRate: 5.3 },
          { effectiveDate: '2025-06-15', percentRate: 4.33 },
        ],
      }),
    ).toEqual([
      { day: '2024-01-02', percent: 5.33 },
      { day: '2025-06-15', percent: 4.33 },
    ])
  })
})
