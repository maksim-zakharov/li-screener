import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ARB_CATEGORIES,
  DEFAULT_ARB_SPREAD_TYPES,
  resolveArbCategoryId,
  resolveArbSpreadTypeId,
  type ArbPair,
} from './arb-pairs'

function pair(ticker: string, lotRatios: number[] = [1, 1]): ArbPair {
  return {
    id: ticker,
    ticker,
    label: ticker,
    description: '',
    lotRatios,
    defaultBaseLots: 1,
  }
}

describe('resolveArbCategoryId', () => {
  it('делит бывший forex на валюту / металлы / сырьё', () => {
    expect(resolveArbCategoryId(pair('SI-12.26/USDRUBF'))).toBe('currency')
    expect(resolveArbCategoryId(pair('CNY-3.27/CNYRUBF'))).toBe('currency')
    expect(resolveArbCategoryId(pair('GOLD-12.26/GOLD-3.27'))).toBe('metals')
    expect(resolveArbCategoryId(pair('GLDRUBF*31.1/SI-12.26/GOLD-12.26'))).toBe('metals')
    expect(resolveArbCategoryId(pair('BR-1.27/BR-2.27'))).toBe('commodities')
    expect(resolveArbCategoryId(pair('NG-12.26/NG-1.27'))).toBe('commodities')
  })

  it('по умолчанию открыты валюта, металлы и сырьё', () => {
    expect([...DEFAULT_ARB_CATEGORIES]).toEqual(['currency', 'metals', 'commodities'])
  })
})

describe('resolveArbSpreadTypeId', () => {
  it('классифицирует календарный / квартальный / направленный / тройник / хедж', () => {
    expect(resolveArbSpreadTypeId(pair('SI-12.26/SI-3.27'))).toBe('calendar')
    expect(resolveArbSpreadTypeId(pair('EU-12.26/EU-3.27'))).toBe('calendar')
    expect(resolveArbSpreadTypeId(pair('CNY-12.26/CNY-3.27'))).toBe('calendar')
    expect(resolveArbSpreadTypeId(pair('GOLD-12.26/GOLD-3.27'))).toBe('calendar')
    expect(resolveArbSpreadTypeId(pair('SI-12.26/USDRUBF'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('CNY-3.27/CNYRUBF'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('GLDRUBF/GL-3.27'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('GLDRUBF/GL-12.26'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('SI-12.26/CNY-12.26'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('EU-12.26/CNY-12.26'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('EU-3.27/CNY-3.27'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('USDRUBF/CNYRUBF'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('GLDRUBF*31.1/GOLD-3.27'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('GLDRUBF*31.1/GOLD-12.26'))).toBe('directional')
    expect(
      resolveArbSpreadTypeId(pair('GLDRUBF*31.1/SI-12.26/GOLD-12.26', [1, 1, 1])),
    ).toBe('triple')
    expect(resolveArbSpreadTypeId(pair('PLD-12.26/FXPRO:XPDUSD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('PLT-12.26/FXPRO:XPTUSD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('GOLD-12.26/FXPRO:XAUUSD'))).toBe('hedge')
    expect(
      resolveArbSpreadTypeId(pair('SI-12.26/CNY-12.26/FXPRO:USDCNH', [1, 1, 0.01])),
    ).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('PLD-12.26/ALFAFX:XPDUSD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('GOLD-12.26/HYPERLIQUID:xyz:GOLD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('BTCUSDF/HYPERLIQUID:BTC'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('TSLAF/BINANCE:TSLAUSDT'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('SILV-12.26/BYBIT:XAGUSDT'))).toBe('hedge')
    expect(
      resolveArbSpreadTypeId(
        pair('GOLD-12.26/HYPERLIQUID:xyz:GOLD/SILV-12.26/HYPERLIQUID:xyz:SILVER', [
          1, 10, 1, 10,
        ]),
      ),
    ).toBe('hedge')
  })

  it('по умолчанию открыты все типы спреда', () => {
    expect([...DEFAULT_ARB_SPREAD_TYPES]).toEqual([
      'calendar',
      'quarterly',
      'directional',
      'triple',
      'hedge',
    ])
  })
})
