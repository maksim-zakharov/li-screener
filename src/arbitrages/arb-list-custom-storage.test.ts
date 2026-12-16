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
  ARB_LIST_CUSTOM_STORAGE_KEY,
  addArbListCustom,
  loadArbListCustom,
  removeArbListCustom,
  saveArbListCustom,
} from './arb-list-custom-storage'

describe('arb-list-custom-storage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('пусто → []', () => {
    expect(loadArbListCustom()).toEqual([])
  })

  it('сохраняет и читает без дублей', () => {
    saveArbListCustom(['SI-12.26/EU-12.26', ' CNY-12.26/CNYRUBF ', 'SI-12.26/EU-12.26'])
    expect(loadArbListCustom()).toEqual(['SI-12.26/EU-12.26', 'CNY-12.26/CNYRUBF'])
  })

  it('битый JSON → []', () => {
    localStorage.setItem(ARB_LIST_CUSTOM_STORAGE_KEY, '{')
    expect(loadArbListCustom()).toEqual([])
  })

  it('addArbListCustom добавляет и пишет в storage', () => {
    const next = addArbListCustom([], 'SI-12.26/EU-12.26')
    expect(next).toEqual(['SI-12.26/EU-12.26'])
    expect(loadArbListCustom()).toEqual(['SI-12.26/EU-12.26'])
  })

  it('addArbListCustom не дублирует', () => {
    const next = addArbListCustom(['SI-12.26/EU-12.26'], 'SI-12.26/EU-12.26')
    expect(next).toEqual(['SI-12.26/EU-12.26'])
  })

  it('removeArbListCustom удаляет', () => {
    saveArbListCustom(['A/B', 'C/D'])
    const next = removeArbListCustom(['A/B', 'C/D'], 'A/B')
    expect(next).toEqual(['C/D'])
    expect(loadArbListCustom()).toEqual(['C/D'])
  })
})
