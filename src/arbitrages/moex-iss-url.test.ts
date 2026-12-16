import { describe, expect, it } from 'vitest'
import { resolveMoexIssAbsoluteUrl, resolveMoexIssClientUrl } from '@/arbitrages/moex-iss-url'

describe('resolveMoexIssClientUrl', () => {
  it('в DEV ходит на vite /moex-iss', () => {
    expect(resolveMoexIssClientUrl('/iss/engines/futures/markets/forts/securities.json')).toBe(
      '/moex-iss/iss/engines/futures/markets/forts/securities.json',
    )
  })

  it('absolute всегда iss.moex.com', () => {
    expect(resolveMoexIssAbsoluteUrl('/iss/x')).toBe('https://iss.moex.com/iss/x')
  })
})
