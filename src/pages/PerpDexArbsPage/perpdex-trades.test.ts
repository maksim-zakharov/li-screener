import { describe, expect, it } from 'vitest'
import { mapAsterAggTrade } from '@/api/aster-futures-ws-hub'
import { mapEdgexPublicTrade } from '@/api/edgex-ws-hub'
import { mapHyperliquidPublicTrade } from '@/api/hyperliquid-ws-hub'

describe('mapHyperliquidPublicTrade', () => {
  it('сторона B — покупка тейкера, A — продажа', () => {
    expect(
      mapHyperliquidPublicTrade({
        coin: 'BTC',
        side: 'B',
        px: '49470.0',
        sz: '0.01055',
        time: 1798217858887,
        tid: 410399917314709,
      }),
    ).toEqual({
      id: '410399917314709',
      timeMs: 1798217858887,
      price: 49470,
      qty: 0.01055,
      side: 'buy',
    })
    expect(
      mapHyperliquidPublicTrade({
        coin: 'BTC',
        side: 'A',
        px: '49469.0',
        sz: '0.00087',
        time: 1798217858013,
        tid: 1,
      })?.side,
    ).toBe('sell')
  })
})

describe('mapAsterAggTrade', () => {
  it('m=true значит buyer is maker, тейкер продаёт', () => {
    expect(
      mapAsterAggTrade({
        a: 91304684,
        p: '49442.0',
        q: '0.091',
        T: 1798217848000,
        m: false,
      }),
    ).toEqual({
      id: '91304684',
      timeMs: 1798217848000,
      price: 49442,
      qty: 0.091,
      side: 'buy',
    })
    expect(mapAsterAggTrade({ a: 1, p: '1', q: '1', T: 1, m: true })?.side).toBe('sell')
  })
})

describe('mapEdgexPublicTrade', () => {
  it('читает side BUY/SELL и isBuyerMaker', () => {
    expect(
      mapEdgexPublicTrade({
        tradeId: 987654321,
        price: '43000.5',
        size: '0.25',
        side: 'BUY',
        timestamp: 1693208170000,
      }),
    ).toEqual({
      id: '987654321',
      timeMs: 1693208170000,
      price: 43000.5,
      qty: 0.25,
      side: 'buy',
    })
    expect(
      mapEdgexPublicTrade({
        ticketId: 'abc',
        price: '1',
        size: '2',
        isBuyerMaker: true,
        time: '1693208170000',
      })?.side,
    ).toBe('sell')
  })
})
