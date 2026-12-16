import { describe, expect, it } from 'vitest'
import {
  resolveSymbolSearchNeedle,
  resolveSymbolSearchQuery,
  resolveSymbolSearchVenue,
} from './symbol-search-query'

describe('resolveSymbolSearchQuery', () => {
  it('без слэша — вся строка (без MOEX:)', () => {
    expect(resolveSymbolSearchQuery('SI-12.26')).toBe('SI-12.26')
    expect(resolveSymbolSearchQuery('MOEX:SI-12.26')).toBe('SI-12.26')
  })

  it('берёт последнюю ногу', () => {
    expect(resolveSymbolSearchQuery('GOLD-12.26/GOLD-3.27')).toBe('GOLD-3.27')
    expect(resolveSymbolSearchQuery('GOLD-12.26/GOLD-3.27/FXPRO:')).toBe('FXPRO:')
    expect(resolveSymbolSearchQuery('SI-12.26/BINANCE:XAU')).toBe('BINANCE:XAU')
  })

  it('отрезает *factor у текущей ноги', () => {
    expect(resolveSymbolSearchQuery('GLDRUBF*31.1')).toBe('GLDRUBF')
    expect(resolveSymbolSearchQuery('A/B*2')).toBe('B')
  })

  it('пустой хвост после / → пустая строка', () => {
    expect(resolveSymbolSearchQuery('GOLD-12.26/')).toBe('')
  })
})

describe('resolveSymbolSearchVenue / needle', () => {
  it('достаёт площадку и needle', () => {
    expect(resolveSymbolSearchVenue('BINANCE:BTC')).toBe('BINANCE')
    expect(resolveSymbolSearchNeedle('BINANCE:BTC')).toBe('BTC')
    expect(resolveSymbolSearchVenue('BYBIT:ETHUSDT')).toBe('BYBIT')
    expect(resolveSymbolSearchNeedle('BYBIT:ETHUSDT')).toBe('ETHUSDT')
    expect(resolveSymbolSearchVenue('SI-12.26')).toBeNull()
    expect(resolveSymbolSearchNeedle('SI-12.26')).toBe('SI-12.26')
  })
})
