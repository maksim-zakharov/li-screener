import { describe, expect, it } from 'vitest'
import {
  filterScalpInstruments,
  formatScalpExpirationLabel,
  isScalpFortsFuture,
  isScalpIndexFuture,
  mapAlorRowToScalpInstrument,
  scalpCategoriesForMarket,
  type ScalpInstrumentRow,
} from './scalp-instrument-catalog'

describe('formatScalpExpirationLabel', () => {
  it('бессрочные даты показывает как 01.01.3000', () => {
    expect(formatScalpExpirationLabel('2100-01-01T00:00:00.0000000')).toBe('01.01.3000')
    expect(formatScalpExpirationLabel('9999-12-31T23:59:59.9999999')).toBe('01.01.3000')
  })

  it('обычную дату переводит в DD.MM.YYYY', () => {
    expect(formatScalpExpirationLabel('2027-03-18T00:00:00.0000000')).toBe('18.03.2027')
  })
})

describe('mapAlorRowToScalpInstrument', () => {
  it('мапит фьючерс FORTS в строку таблицы', () => {
    const row = mapAlorRowToScalpInstrument(
      {
        symbol: 'AED-3.27',
        description: 'Фьючерсный контракт AED-3.27',
        underlyingSymbol: 'AED',
        cancellation: '2027-03-18T00:00:00.0000000',
        pricestep: 1,
        board: 'RFUD',
        cfiCode: 'FFXCSX',
        market: 'FORTS',
      },
      'forts',
    )
    expect(row).toMatchObject({
      symbol: 'AED-3.27',
      underlying: 'AED',
      expirationLabel: '18.03.2027',
      priceStepValue: 1,
      category: 'FUT',
    })
  })

  it('индексный perpetual относит к IDX', () => {
    expect(
      isScalpIndexFuture({
        symbol: 'AAOIF',
        cfiCode: 'FFICSX',
        underlyingSymbol: 'AAOIF',
      }),
    ).toBe(true)
    const row = mapAlorRowToScalpInstrument(
      {
        symbol: 'AAOIF',
        description: 'AAOIF',
        underlyingSymbol: 'AAOIF',
        cancellation: '2100-01-01T00:00:00.0000000',
        pricestep: 0.83285,
        board: 'RFUD',
        cfiCode: 'FFICSX',
        market: 'FORTS',
      },
      'forts',
    )
    expect(row?.category).toBe('IDX')
    expect(row?.expirationLabel).toBe('01.01.3000')
  })

  it('календарные спреды FORTS отбрасывает', () => {
    expect(
      isScalpFortsFuture({
        symbol: 'AFKS-12.26-3.27',
        board: 'RFUD',
        cfiCode: 'FMXXSX',
        type: 'Календарный спред AFKS-12.26-3.27',
      }),
    ).toBe(false)
  })

  it('опционы FORTS отбрасывает', () => {
    expect(
      isScalpFortsFuture({
        symbol: 'SBERP080726PE310',
        board: 'ROPD',
        cfiCode: 'OPECCS',
      }),
    ).toBe(false)
    expect(
      mapAlorRowToScalpInstrument(
        { symbol: 'SBERP080726PE310', board: 'ROPD', cfiCode: 'OPASPS' },
        'forts',
      ),
    ).toBeNull()
  })
})

describe('filterScalpInstruments', () => {
  const rows: ScalpInstrumentRow[] = [
    {
      symbol: 'AAOIF',
      fullName: 'AAOIF',
      underlying: 'AAOIF',
      expirationLabel: '01.01.3000',
      priceStepValue: 0.83285,
      market: 'forts',
      category: 'IDX',
    },
    {
      symbol: 'AED-3.27',
      fullName: 'Фьючерсный контракт AED-3.27',
      underlying: 'AED',
      expirationLabel: '18.03.2027',
      priceStepValue: 1,
      market: 'forts',
      category: 'FUT',
    },
  ]

  it('FUT показывает индексные и обычные фьючерсы', () => {
    const filtered = filterScalpInstruments({
      rows,
      query: '',
      category: 'FUT',
      listTab: 'all',
      favorites: new Set(),
      recent: [],
    })
    expect(filtered.map((row) => row.symbol)).toEqual(['AAOIF', 'AED-3.27'])
  })

  it('ищет по вхождению и избранному', () => {
    const filtered = filterScalpInstruments({
      rows,
      query: 'aed',
      category: 'all',
      listTab: 'favorites',
      favorites: new Set(['AED-3.27']),
      recent: [],
    })
    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.symbol).toBe('AED-3.27')
  })
})

describe('scalpCategoriesForMarket', () => {
  it('для крипты оставляет только Все', () => {
    expect(scalpCategoriesForMarket('binance')).toEqual(['all'])
  })
})
