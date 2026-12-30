import { afterEach, describe, expect, it, vi } from 'vitest'
import { readScalpTapeFilters, writeScalpTapeFilters } from './scalp-tape-filters'

describe('scalp-tape-filters', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('пишет и читает фильтры тикера', () => {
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
    writeScalpTapeFilters('si-3.27', { side: 'sell', minQty: 20 })
    expect(readScalpTapeFilters('SI-3.27')).toEqual({ side: 'sell', minQty: 20 })
  })
})
