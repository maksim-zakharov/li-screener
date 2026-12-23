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
  ARB_LIST_VISIBLE_STORAGE_KEY,
  loadArbListVisible,
  saveArbListVisible,
} from './arb-list-visible-storage'

describe('arb-list-visible-storage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('пусто → список открыт', () => {
    expect(loadArbListVisible()).toBe(true)
  })

  it('сохраняет скрытие и показ', () => {
    saveArbListVisible(false)
    expect(loadArbListVisible()).toBe(false)
    saveArbListVisible(true)
    expect(loadArbListVisible()).toBe(true)
  })

  it('битое значение кроме 0 → открыт', () => {
    localStorage.setItem(ARB_LIST_VISIBLE_STORAGE_KEY, 'yes')
    expect(loadArbListVisible()).toBe(true)
  })
})
