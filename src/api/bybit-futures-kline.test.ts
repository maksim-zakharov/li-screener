import { describe, expect, it } from 'vitest'
import { bybitKlineExclusiveEndMs } from '@/api/bybit-futures'

describe('bybitKlineExclusiveEndMs', () => {
  it('TV to exclusive → end = to*1000 - 1', () => {
    expect(bybitKlineExclusiveEndMs(1_797_128_900)).toBe(1_797_128_900_000 - 1)
  })

  it('не уходит в минус', () => {
    expect(bybitKlineExclusiveEndMs(0)).toBe(0)
  })
})
