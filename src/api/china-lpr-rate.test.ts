import { describe, expect, it } from 'vitest'
import { parseChinaLpr1YPercentFromJson } from './china-lpr-rate'

describe('parseChinaLpr1YPercentFromJson', () => {
  it('берёт termCode 1Y', () => {
    expect(
      parseChinaLpr1YPercentFromJson({
        records: [
          { termCode: '1Y', shibor: '3.10' },
          { termCode: '5Y', shibor: '3.60' },
        ],
      }),
    ).toBe(3.1)
  })

  it('пустой → null', () => {
    expect(parseChinaLpr1YPercentFromJson({ records: [] })).toBeNull()
  })
})
