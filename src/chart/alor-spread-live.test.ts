import { describe, expect, it } from 'vitest'
import type { Bar } from '@/assets/charting_library'
import {
  foldCompositeScaledPrices,
  isExternalCompositeLegCode,
  isGoldSilverBasisFourLeg,
  mergeCompositeHistory,
  mergeCompositeLiveBars,
  mergeCompositeLiveBarsRelaxed,
  mergeSpreadHistory,
  mergeSpreadHistoryForwardFill,
  nextTimeForEmptyCompositeMerge,
  parseCompositeTicker,
} from '@/chart/alor-spread'

function bar(time: number, close: number): Bar {
  return { time, open: close, high: close, low: close, close, volume: 1 }
}

describe('mergeCompositeLiveBarsRelaxed', () => {
  const legs = parseCompositeTicker('BINANCE:BTCUSDT/BTC-12.26')!

  it('при одинаковом time — как обычный merge', () => {
    const t = 1_700_000_000_000
    const out = mergeCompositeLiveBarsRelaxed(
      [bar(t, 100), bar(t, 50)],
      legs,
      'BINANCE:BTCUSDT/BTC-12.26',
      900,
    )
    const exact = mergeCompositeLiveBars(
      [bar(t, 100), bar(t, 50)],
      legs,
      'BINANCE:BTCUSDT/BTC-12.26',
    )
    expect(out?.close).toBe(exact?.close)
  })

  it('при разном time всё равно даёт тик (BN ушёл вперёд)', () => {
    const step = 900_000
    const t0 = Math.floor(1_700_000_000_000 / step) * step
    const out = mergeCompositeLiveBarsRelaxed(
      [bar(t0 + step, 110), bar(t0, 50)],
      legs,
      'BINANCE:BTCUSDT/BTC-12.26',
      900,
    )
    expect(out).not.toBeNull()
    expect(out!.time).toBe(t0 + step)
    expect(out!.close).toBeCloseTo((110 / 50) * 100, 5)
  })
})

describe('nextTimeForEmptyCompositeMerge', () => {
  it('не отдаёт nextTime, если одна нога пустая (до листинга CEX)', () => {
    expect(
      nextTimeForEmptyCompositeMerge([[bar(1_700_000_000_000, 1)], []]),
    ).toBeUndefined()
  })

  it('если обе пустые — undefined', () => {
    expect(nextTimeForEmptyCompositeMerge([[], []])).toBeUndefined()
  })

  it('если обе с данными — nextTime в ms', () => {
    const t = 1_700_000_000_000
    expect(nextTimeForEmptyCompositeMerge([[bar(t, 1)], [bar(t + 1000, 1)]])).toBe(t)
  })
})

describe('mergeSpreadHistoryForwardFill', () => {
  it('дописывает дыру на правой ноге last close', () => {
    const t0 = 1_700_000_000_000
    const t1 = t0 + 300_000
    const left = [bar(t0, 100), bar(t1, 110)]
    const right = [bar(t0, 50)]
    const exact = mergeSpreadHistory(left, right, 100)
    expect(exact).toHaveLength(1)
    const filled = mergeSpreadHistoryForwardFill(left, right, 100)
    expect(filled).toHaveLength(2)
    expect(filled[1]!.time).toBe(t1)
    expect(filled[1]!.close).toBeCloseTo((110 / 50) * 100, 5)
  })

  it('до появления левой ноги правые бары пропускает', () => {
    const t0 = 1_700_000_000_000
    const filled = mergeSpreadHistoryForwardFill(
      [bar(t0 + 600_000, 100)],
      [bar(t0, 40), bar(t0 + 300_000, 45), bar(t0 + 600_000, 50)],
      100,
    )
    expect(filled).toHaveLength(1)
    expect(filled[0]!.time).toBe(t0 + 600_000)
    expect(filled[0]!.close).toBeCloseTo((100 / 50) * 100, 5)
  })
})

describe('parseCompositeTicker ED/FXPRO:EURUSD', () => {
  it('обе ноги без display-делителя: котировки уже в одном масштабе EURUSD', () => {
    const legs = parseCompositeTicker('ED-3.27/FXPRO:EURUSD')
    expect(legs).toEqual([
      { code: 'ED-3.27', factor: 1, divisor: 1 },
      { code: 'FXPRO:EURUSD', factor: 1, divisor: 1 },
    ])
  })
})

describe('isGoldSilverBasisFourLeg + BybitFX', () => {
  const ticker = 'GOLD-3.27/BYBITFX:XAUUSD+/SILV-3.27/BYBITFX:XAGUSD'

  it('XAUUSD+ считается золотом в $/oz', () => {
    const legs = parseCompositeTicker(ticker)
    expect(legs).not.toBeNull()
    expect(isGoldSilverBasisFourLeg(legs!)).toBe(true)
  })

  it('склеивает парные базисы, а не left-assoc', () => {
    const legs = parseCompositeTicker(ticker)!
    const value = foldCompositeScaledPrices([1_000_000, 2650, 80_000, 30], legs, ticker)
    expect(value).toBeCloseTo(((1_000_000 / 2650) / (80_000 / 30)) * 100, 6)
  })
})

describe('mergeCompositeHistory + external', () => {
  it('BYBIT-нога включает forward-fill', () => {
    expect(isExternalCompositeLegCode('BYBIT:XPTUSDT')).toBe(true)
    expect(isExternalCompositeLegCode('PLT-3.27')).toBe(false)
    const legs = parseCompositeTicker('PLT-3.27/BYBIT:XPTUSDT')!
    const t0 = 1_700_000_000_000
    const t1 = t0 + 300_000
    const merged = mergeCompositeHistory(
      [
        [bar(t0, 100), bar(t1, 110)],
        [bar(t0, 50)],
      ],
      legs,
      'PLT-3.27/BYBIT:XPTUSDT',
    )
    expect(merged).toHaveLength(2)
  })
})
