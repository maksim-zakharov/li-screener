import { describe, expect, it } from 'vitest'
import {
  ARB_FXPRO_PAIRS,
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
    expect(resolveArbCategoryId(pair('SI-3.27/USDRUBF'))).toBe('currency')
    expect(resolveArbCategoryId(pair('CNY-6.27/CNYRUBF'))).toBe('currency')
    expect(resolveArbCategoryId(pair('ED-3.27/FXPRO:EURUSD'))).toBe('currency')
    expect(resolveArbCategoryId(pair('GOLD-3.27/GOLD-6.27'))).toBe('metals')
    expect(resolveArbCategoryId(pair('GLDRUBF*31.1/SI-3.27/GOLD-3.27'))).toBe('metals')
    expect(resolveArbCategoryId(pair('BR-1.27/BR-2.27'))).toBe('commodities')
    expect(resolveArbCategoryId(pair('NG-12.26/NG-1.27'))).toBe('commodities')
  })

  it('по умолчанию открыты валюта, металлы и сырьё', () => {
    expect([...DEFAULT_ARB_CATEGORIES]).toEqual(['currency', 'metals', 'commodities'])
  })
})

describe('resolveArbSpreadTypeId', () => {
  it('классифицирует календарный / квартальный / направленный / тройник / хедж', () => {
    expect(resolveArbSpreadTypeId(pair('SI-3.27/SI-6.27'))).toBe('calendar')
    expect(resolveArbSpreadTypeId(pair('EU-3.27/EU-6.27'))).toBe('calendar')
    expect(resolveArbSpreadTypeId(pair('CNY-3.27/CNY-6.27'))).toBe('calendar')
    expect(resolveArbSpreadTypeId(pair('GOLD-3.27/GOLD-6.27'))).toBe('calendar')
    expect(resolveArbSpreadTypeId(pair('SI-3.27/USDRUBF'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('CNY-6.27/CNYRUBF'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('GLDRUBF/GL-6.27'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('GLDRUBF/GL-3.27'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('SLVRUBF/SL-3.27'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('SLVRUBF/SL-6.27'))).toBe('quarterly')
    expect(resolveArbSpreadTypeId(pair('SI-3.27/CNY-3.27'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('EU-3.27/CNY-3.27'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('EU-6.27/CNY-6.27'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('USDRUBF/CNYRUBF'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('GLDRUBF*31.1/GOLD-6.27'))).toBe('directional')
    expect(resolveArbSpreadTypeId(pair('GLDRUBF*31.1/GOLD-3.27'))).toBe('directional')
    expect(
      resolveArbSpreadTypeId(pair('GLDRUBF*31.1/SI-3.27/GOLD-3.27', [1, 1, 1])),
    ).toBe('triple')
    expect(resolveArbSpreadTypeId(pair('PLD-3.27/FXPRO:XPDUSD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('PLT-3.27/FXPRO:XPTUSD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('GOLD-3.27/FXPRO:XAUUSD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('ED-3.27/FXPRO:EURUSD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('ED-6.27/FXPRO:EURUSD'))).toBe('hedge')
    expect(
      resolveArbSpreadTypeId(pair('SI-3.27/CNY-3.27/FXPRO:USDCNH', [1, 1, 0.01])),
    ).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('PLD-3.27/ALFAFX:XPDUSD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('GOLD-3.27/HYPERLIQUID:xyz:GOLD'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('BTCUSDF/HYPERLIQUID:BTC'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('TSLAF/BINANCE:TSLAUSDT'))).toBe('hedge')
    expect(resolveArbSpreadTypeId(pair('SILV-3.27/BYBIT:XAGUSDT'))).toBe('hedge')
    expect(
      resolveArbSpreadTypeId(
        pair('GOLD-3.27/HYPERLIQUID:xyz:GOLD/SILV-3.27/HYPERLIQUID:xyz:SILVER', [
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

describe('ARB_FXPRO_PAIRS ED', () => {
  it('содержит ED-3.27/FXPRO:EURUSD и ED-6.27/FXPRO:EURUSD с лотностью 1 : 0.01', () => {
    const near = ARB_FXPRO_PAIRS.find((item) => item.ticker === 'ED-3.27/FXPRO:EURUSD')
    const next = ARB_FXPRO_PAIRS.find((item) => item.ticker === 'ED-6.27/FXPRO:EURUSD')
    expect(near).toMatchObject({
      lotRatios: [1, 0.01],
      defaultBaseLots: 1,
    })
    expect(next).toMatchObject({
      lotRatios: [1, 0.01],
      defaultBaseLots: 1,
    })
  })
})
