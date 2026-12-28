import { describe, expect, it } from 'vitest'
import {
  isScalpCryptoMarket,
  isScalpCryptoTicker,
  parseScalpCryptoTicker,
  scalpCryptoVenueHeaderLabel,
  scalpSymbolMatchKey,
} from './scalp-crypto'
import { inferScalpCryptoPriceTick } from './scalp-crypto-feed'
import { mapCryptoItemToScalpInstrument } from './scalp-instrument-catalog'

describe('parseScalpCryptoTicker', () => {
  it('разбирает chart-тикеры площадок скринера', () => {
    expect(parseScalpCryptoTicker('BINANCE:BTCUSDT')).toEqual({
      venue: 'binance',
      quoteSymbol: 'BTCUSDT',
      chartSymbol: 'BINANCE:BTCUSDT',
    })
    expect(parseScalpCryptoTicker('GATE:BTC_USDT')?.chartSymbol).toBe('GATEIO:BTC_USDT')
    expect(parseScalpCryptoTicker('HYPERLIQUID:xyz:GOLD')?.quoteSymbol).toBe('xyz:GOLD')
  })

  it('MOEX тикер не считает криптой', () => {
    expect(isScalpCryptoTicker('SI-3.27')).toBe(false)
    expect(isScalpCryptoMarket('forts')).toBe(false)
    expect(isScalpCryptoMarket('bybit')).toBe(true)
  })

  it('шапка стакана показывает площадку', () => {
    expect(scalpCryptoVenueHeaderLabel('BYBIT:ETHUSDT')).toBe('Bybit')
  })

  it('ключ сравнения не зависит от регистра HIP-3', () => {
    expect(scalpSymbolMatchKey('HYPERLIQUID:xyz:GOLD')).toBe('HYPERLIQUID:XYZ:GOLD')
  })
})

describe('mapCryptoItemToScalpInstrument', () => {
  it('кладёт бессрочный крипто-контракт в каталог', () => {
    expect(mapCryptoItemToScalpInstrument('BINANCE:BTCUSDT', 'BTCUSDT · Binance USDT-M', 'binance')).toMatchObject({
      symbol: 'BINANCE:BTCUSDT',
      underlying: 'BTCUSDT',
      expirationLabel: '01.01.3000',
      market: 'binance',
    })
  })
})

describe('inferScalpCryptoPriceTick', () => {
  it('берёт минимальный шаг из уровней стакана', () => {
    expect(
      inferScalpCryptoPriceTick({
        bids: [
          { price: 100.2, qty: 1 },
          { price: 100.1, qty: 1 },
        ],
        asks: [{ price: 100.3, qty: 1 }],
      }),
    ).toBeCloseTo(0.1)
  })

  it('не берёт микрошаг из двоичного шума соседних цен', () => {
    expect(
      inferScalpCryptoPriceTick({
        bids: [{ price: 48284.3, qty: 1 }],
        asks: [{ price: 48284.4, qty: 1 }],
      }),
    ).toBe(0.1)
  })
})
