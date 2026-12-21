import { describe, expect, it } from 'vitest'
import type { ArbPair } from './arb-pairs'
import {
  bareArbLegCode,
  buildArbLegCatalog,
  filterArbLegCatalog,
  isExternalArbLegCode,
  looksLikeExternalArbLegQuery,
  resolveArbLegVenueLabel,
} from './arb-leg-catalog'

function pair(ticker: string): ArbPair {
  return {
    id: ticker,
    ticker,
    label: ticker,
    description: '',
    lotRatios: [1, 1],
    defaultBaseLots: 1,
  }
}

describe('arb-leg-catalog', () => {
  const catalog = buildArbLegCatalog([
    pair('GOLD-3.27/BINANCE:XAUUSDT'),
    pair('GOLD-3.27/BYBIT:XAUUSDT'),
    pair('GOLD-3.27/BYBITFX:XAUUSD+'),
    pair('BTCUSDF/HYPERLIQUID:xyz:BTC'),
    pair('SI-3.27/FXPRO:USDCNH'),
    pair('SI-3.27/EU-3.27'),
  ])

  it('собирает уникальные ноги с venue', () => {
    expect(catalog.map((item) => item.code)).toEqual([
      'BINANCE:XAUUSDT',
      'BTCUSDF',
      'BYBIT:XAUUSDT',
      'BYBITFX:XAUUSD+',
      'EU-3.27',
      'FXPRO:USDCNH',
      'GOLD-3.27',
      'HYPERLIQUID:xyz:BTC',
      'SI-3.27',
    ])
    expect(resolveArbLegVenueLabel('BINANCE:XAUUSDT')).toBe('Binance')
    expect(resolveArbLegVenueLabel('BYBITFX:XAUUSD+')).toBe('BybitFX')
    expect(resolveArbLegVenueLabel('BYBIT:XAUUSDT')).toBe('Bybit')
    expect(resolveArbLegVenueLabel('SI-3.27')).toBe('MOEX')
  })

  it('фильтрует CEX по bare и префиксу', () => {
    expect(filterArbLegCatalog(catalog, 'XAU', 10, { externalOnly: true }).map((i) => i.code)).toEqual(
      ['BINANCE:XAUUSDT', 'BYBIT:XAUUSDT', 'BYBITFX:XAUUSD+'],
    )
    expect(filterArbLegCatalog(catalog, 'binance', 10).map((i) => i.code)).toEqual([
      'BINANCE:XAUUSDT',
    ])
    expect(filterArbLegCatalog(catalog, 'hyper', 10).map((i) => i.code)).toEqual([
      'HYPERLIQUID:xyz:BTC',
    ])
  })

  it('bareArbLegCode и external helpers', () => {
    expect(bareArbLegCode('BINANCE:XAUUSDT')).toBe('XAUUSDT')
    expect(bareArbLegCode('HYPERLIQUID:xyz:GOLD')).toBe('xyz:GOLD')
    expect(isExternalArbLegCode('BYBIT:BTCUSDT')).toBe(true)
    expect(isExternalArbLegCode('BYBITFX:TSLA')).toBe(true)
    expect(bareArbLegCode('BYBITFX:XAUUSD+')).toBe('XAUUSD+')
    expect(isExternalArbLegCode('SI-3.27')).toBe(false)
    expect(looksLikeExternalArbLegQuery('BINANCE:')).toBe(true)
    expect(looksLikeExternalArbLegQuery('XAUUSDT')).toBe(true)
    expect(looksLikeExternalArbLegQuery('SI-12')).toBe(false)
  })
})
