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
  ARB_POSITIONS_PANEL_HEIGHT_DEFAULT,
  ARB_POSITIONS_PANEL_HEIGHT_MIN,
  ARB_POSITIONS_PANEL_HEIGHT_STORAGE_KEY,
  clampArbPositionsPanelHeight,
  loadArbPositionsPanelHeight,
  saveArbPositionsPanelHeight,
} from './arb-positions-panel-height-storage'

describe('arb-positions-panel-height-storage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('без записи отдаёт дефолт', () => {
    expect(loadArbPositionsPanelHeight()).toBe(ARB_POSITIONS_PANEL_HEIGHT_DEFAULT)
  })

  it('клампит высоту', () => {
    expect(clampArbPositionsPanelHeight(10)).toBe(ARB_POSITIONS_PANEL_HEIGHT_MIN)
    expect(clampArbPositionsPanelHeight(400, 300)).toBe(300)
    expect(clampArbPositionsPanelHeight(220)).toBe(220)
  })

  it('сохраняет высоту', () => {
    saveArbPositionsPanelHeight(280)
    expect(localStorage.getItem(ARB_POSITIONS_PANEL_HEIGHT_STORAGE_KEY)).toBe('280')
    expect(loadArbPositionsPanelHeight()).toBe(280)
  })
})
