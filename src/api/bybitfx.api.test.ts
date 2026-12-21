import { describe, expect, it } from 'vitest'
import {
  bybitfxBareSymbol,
  calcBybitfxUsdNotionalPerLot,
  canonicalBybitfxTf,
  isBybitfxAvailable,
  isBybitfxChartTicker,
  normalizeBybitfxTicker,
} from './bybitfx.api'
import { isBybitChartTicker } from './bybit-futures'

describe('BybitFX ticker helpers', () => {
  it('не путает BYBITFX с crypto BYBIT', () => {
    expect(isBybitfxChartTicker('BYBITFX:XAUUSD+')).toBe(true)
    expect(isBybitfxChartTicker('BYBITFX:TSLA')).toBe(true)
    expect(isBybitfxChartTicker('BYBIT:XAUUSDT')).toBe(false)
    expect(isBybitChartTicker('BYBITFX:XAUUSD+')).toBe(false)
    expect(isBybitChartTicker('BYBIT:XAUUSDT')).toBe(true)
  })

  it('сохраняет + и регистр bare-символа', () => {
    expect(bybitfxBareSymbol('BYBITFX:XAUUSD+')).toBe('XAUUSD+')
    expect(bybitfxBareSymbol('XAUUSD+')).toBe('XAUUSD+')
    expect(normalizeBybitfxTicker('xauusd+')).toBe('BYBITFX:xauusd+')
    expect(normalizeBybitfxTicker('BYBITFX:NG-C')).toBe('BYBITFX:NG-C')
  })

  it('канонизирует ТФ Alor/TV в ключ hub', () => {
    expect(canonicalBybitfxTf('900')).toBe('15m')
    expect(canonicalBybitfxTf('15')).toBe('15m')
    expect(canonicalBybitfxTf('15m')).toBe('15m')
    expect(canonicalBybitfxTf('D')).toBe('1d')
    expect(canonicalBybitfxTf('240')).toBe('4h')
  })

  it('вне Tauri площадка недоступна', () => {
    expect(isBybitfxAvailable()).toBe(false)
  })
})

describe('calcBybitfxUsdNotionalPerLot', () => {
  it('XAUUSD+: last × 100 oz', () => {
    expect(
      calcBybitfxUsdNotionalPerLot(2650, {
        contractSize: 100,
        currency: 'USD',
        priceCurrency: 'USD',
      }),
    ).toBe(265_000)
  })

  it('USDCNH+: нотионал = contractSize USD', () => {
    expect(
      calcBybitfxUsdNotionalPerLot(7.2, {
        contractSize: 100_000,
        currency: 'USD',
        priceCurrency: 'CNH',
      }),
    ).toBe(100_000)
  })

  it('EURUSD+: last × 100000', () => {
    expect(
      calcBybitfxUsdNotionalPerLot(1.08, {
        contractSize: 100_000,
        currency: 'EUR',
        priceCurrency: 'USD',
      }),
    ).toBeCloseTo(108_000, 6)
  })
})
