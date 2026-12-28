import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadScalpWorkspace } from './scalp-workspace-storage'

describe('loadScalpWorkspace tradeBroker', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('старые виджеты без брокера считает Алором', () => {
    const store = new Map<string, string>([
      [
        'li-screener-scalp-workspace',
        JSON.stringify({
          activeTabId: 'tab-1',
          tabs: [
            {
              id: 'tab-1',
              title: 'Вкладка',
              widgets: [{ id: 'w-1', kind: 'orderbook', symbol: 'SI-3.27' }],
            },
          ],
        }),
      ],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })

    const workspace = loadScalpWorkspace()
    expect(workspace.tabs[0]?.widgets[0]?.tradeBroker).toBe('alor')
  })

  it('сохраняет выбранного брокера торговли', () => {
    const store = new Map<string, string>([
      [
        'li-screener-scalp-workspace',
        JSON.stringify({
          activeTabId: 'tab-1',
          tabs: [
            {
              id: 'tab-1',
              title: 'Вкладка',
              widgets: [{ id: 'w-1', kind: 'orderbook', symbol: 'SI-3.27', tradeBroker: 'cassandra' }],
            },
          ],
        }),
      ],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })

    const workspace = loadScalpWorkspace()
    expect(workspace.tabs[0]?.widgets[0]?.tradeBroker).toBe('cassandra')
  })

  it('график и крипто-стакан сбрасывают брокера к Алору', () => {
    const store = new Map<string, string>([
      [
        'li-screener-scalp-workspace',
        JSON.stringify({
          activeTabId: 'tab-1',
          tabs: [
            {
              id: 'tab-1',
              title: 'Вкладка',
              widgets: [
                { id: 'w-1', kind: 'chart', symbol: 'SI-3.27', tradeBroker: 'cassandra' },
                { id: 'w-2', kind: 'orderbook', symbol: 'BINANCE:BTCUSDT', tradeBroker: 'fsr' },
              ],
            },
          ],
        }),
      ],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })

    const workspace = loadScalpWorkspace()
    expect(workspace.tabs[0]?.widgets[0]?.tradeBroker).toBe('alor')
    expect(workspace.tabs[0]?.widgets[1]?.tradeBroker).toBe('alor')
  })
})
