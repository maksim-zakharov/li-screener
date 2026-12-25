import { describe, expect, it } from 'vitest'
import {
  edgexKlineTypeFromResolution,
  edgexKlineTypeFromTf,
  toEdgexContractName,
  transformEdgexFuturesTickersResponse,
} from './edgex-futures'

describe('edgexKlineTypeFromTf', () => {
  it('маппит секунды и дневной tf', () => {
    expect(edgexKlineTypeFromTf('60')).toBe('MINUTE_1')
    expect(edgexKlineTypeFromTf('900')).toBe('MINUTE_15')
    expect(edgexKlineTypeFromTf('3600')).toBe('HOUR_1')
    expect(edgexKlineTypeFromTf('1D')).toBe('DAY_1')
  })
})

describe('edgexKlineTypeFromResolution', () => {
  it('маппит ResolutionString', () => {
    expect(edgexKlineTypeFromResolution('1')).toBe('MINUTE_1')
    expect(edgexKlineTypeFromResolution('15')).toBe('MINUTE_15')
    expect(edgexKlineTypeFromResolution('60')).toBe('HOUR_1')
    expect(edgexKlineTypeFromResolution('1D')).toBe('DAY_1')
  })
})

describe('toEdgexContractName', () => {
  it('нормализует к *USDC', () => {
    expect(toEdgexContractName('BTC')).toBe('BTCUSDC')
    expect(toEdgexContractName('BTCUSDT')).toBe('BTCUSDC')
    expect(toEdgexContractName('EDGEX:ETHUSDC')).toBe('ETHUSDC')
  })
})

describe('transformEdgexFuturesTickersResponse', () => {
  it('собирает тикер из ticker rows', () => {
    const list = transformEdgexFuturesTickersResponse([
      {
        contractName: 'BTCUSDC',
        lastPrice: '100',
        value: '50',
        fundingRate: '0.0001',
        nextFundingTime: '1797696000000',
        fundingIntervalHours: 4,
      },
    ])
    expect(list[0]?.symbol).toBe('BTCUSDC')
    expect(list[0]?.last).toBe(100)
    expect(list[0]?.volume24hUsdt).toBe(50)
    expect(list[0]?.fundingIntervalHours).toBe(4)
  })
})
