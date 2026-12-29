import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  listVisibleScalpTwapColumns,
  normalizeScalpTwapColumnVisibility,
  readScalpTwapColumnVisibility,
  SCALP_TWAP_COLUMNS_DEFAULT,
  writeScalpTwapColumnVisibility,
} from './scalp-twap-columns'

describe('normalizeScalpTwapColumnVisibility', () => {
  it('по умолчанию оставляет текущие колонки', () => {
    expect(normalizeScalpTwapColumnVisibility(null)).toEqual(SCALP_TWAP_COLUMNS_DEFAULT)
    expect(listVisibleScalpTwapColumns(SCALP_TWAP_COLUMNS_DEFAULT).map((col) => col.id)).toEqual([
      'time',
      'qty',
      'hits',
      'step',
    ])
  })

  it('добавляет сумму, остаток и время цели', () => {
    const next = normalizeScalpTwapColumnVisibility({
      ...SCALP_TWAP_COLUMNS_DEFAULT,
      sum: true,
      remaining: true,
      eta: true,
    })
    expect(listVisibleScalpTwapColumns(next).map((col) => col.id)).toEqual([
      'time',
      'qty',
      'hits',
      'sum',
      'remaining',
      'eta',
      'step',
    ])
  })
})

describe('read/writeScalpTwapColumnVisibility', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('сохраняет выбранные колонки', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })
    vi.stubGlobal('window', {
      dispatchEvent: () => true,
    })

    writeScalpTwapColumnVisibility({
      ...SCALP_TWAP_COLUMNS_DEFAULT,
      sum: true,
      remaining: true,
    })
    expect(readScalpTwapColumnVisibility()).toMatchObject({
      sum: true,
      remaining: true,
      eta: false,
    })
  })
})
