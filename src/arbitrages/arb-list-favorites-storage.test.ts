import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    clear: () => {
      store.clear()
    },
  })
})

import {
  ARB_LIST_FAVORITES_STORAGE_KEY,
  loadArbListFavorites,
  saveArbListFavorites,
} from './arb-list-favorites-storage'

describe('arb-list-favorites-storage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('пусто → []', () => {
    expect(loadArbListFavorites()).toEqual([])
  })

  it('сохраняет и читает без дублей', () => {
    saveArbListFavorites(['SI-12.26/USDRUBF', ' EU-12.26/EURRUBF ', 'SI-12.26/USDRUBF'])
    expect(loadArbListFavorites()).toEqual(['SI-12.26/USDRUBF', 'EU-12.26/EURRUBF'])
  })

  it('битый JSON → []', () => {
    localStorage.setItem(ARB_LIST_FAVORITES_STORAGE_KEY, '{')
    expect(loadArbListFavorites()).toEqual([])
  })
})
