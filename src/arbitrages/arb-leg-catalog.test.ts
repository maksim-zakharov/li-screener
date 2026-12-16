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
    pair('GOLD-12.26/BINANCE:XAUUSDT'),
    pair('GOLD-12.26/BYBIT:XAUUSDT'),
    pair('BTCUSDF/HYPERLIQUID:xyz:BTC'),
    pair('SI-12.26/FXPRO:USDCNH'),
    pair('SI-12.26/EU-12.26'),
  ])

  it('собирает уникальные ноги с venue', () => {
    expect(catalog.map((item) => item.code)).toEqual([
      'BINANCE:XAUUSDT',
      'BTCUSDF',
      'BYBIT:XAUUSDT',
      'EU-12.26',
      'FXPRO:USDCNH',
      'GOLD-12.26',
      'HYPERLIQUID:xyz:BTC',
      'SI-12.26',
    ])
    expect(resolveArbLegVenueLabel('BINANCE:XAUUSDT')).toBe('Binance')
    expect(resolveArbLegVenueLabel('SI-12.26')).toBe('MOEX')
  })

  it('фильтрует CEX по bare и префиксу', () => {
    expect(filterArbLegCatalog(catalog, 'XAU', 10, { externalOnly: true }).map((i) => i.code)).toEqual(
      ['BINANCE:XAUUSDT', 'BYBIT:XAUUSDT'],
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
    expect(isExternalArbLegCode('SI-12.26')).toBe(false)
    expect(looksLikeExternalArbLegQuery('BINANCE:')).toBe(true)
    expect(looksLikeExternalArbLegQuery('XAUUSDT')).toBe(true)
    expect(looksLikeExternalArbLegQuery('SI-12')).toBe(false)
  })
})
