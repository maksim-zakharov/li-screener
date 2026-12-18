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
  ARB_DETAILS_CARD_HEIGHT_DEFAULT,
  ARB_DETAILS_CARD_HEIGHT_MIN,
  ARB_DETAILS_CARD_HEIGHT_STORAGE_KEY,
  clampArbDetailsCardHeight,
  loadArbDetailsCardHeight,
  saveArbDetailsCardHeight,
} from './arb-details-card-height-storage'

describe('arb-details-card-height-storage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('без записи отдаёт дефолт', () => {
    expect(loadArbDetailsCardHeight()).toBe(ARB_DETAILS_CARD_HEIGHT_DEFAULT)
  })

  it('клампит высоту', () => {
    expect(clampArbDetailsCardHeight(10)).toBe(ARB_DETAILS_CARD_HEIGHT_MIN)
    expect(clampArbDetailsCardHeight(400, 300)).toBe(300)
    expect(clampArbDetailsCardHeight(220)).toBe(220)
  })

  it('сохраняет высоту', () => {
    saveArbDetailsCardHeight(280)
    expect(localStorage.getItem(ARB_DETAILS_CARD_HEIGHT_STORAGE_KEY)).toBe('280')
    expect(loadArbDetailsCardHeight()).toBe(280)
  })
})
