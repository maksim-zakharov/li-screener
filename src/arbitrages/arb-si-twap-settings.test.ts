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
  ARB_SI_TWAP_SETTINGS_STORAGE_KEY,
  loadArbSiTwapEnabled,
  saveArbSiTwapEnabled,
} from './arb-si-twap-settings'

describe('arb-si-twap-settings', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('по умолчанию выключено', () => {
    expect(loadArbSiTwapEnabled()).toBe(false)
  })

  it('сохраняет включение', () => {
    saveArbSiTwapEnabled(true)
    expect(localStorage.getItem(ARB_SI_TWAP_SETTINGS_STORAGE_KEY)).toBe('1')
    expect(loadArbSiTwapEnabled()).toBe(true)
    saveArbSiTwapEnabled(false)
    expect(loadArbSiTwapEnabled()).toBe(false)
  })
})
