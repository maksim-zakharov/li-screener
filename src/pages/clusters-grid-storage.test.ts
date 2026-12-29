import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clampClustersGridSize,
  loadClusterGridSymbols,
  loadClustersGridSize,
  padClusterGridSymbols,
  saveClusterGridSymbols,
  saveClustersGridSize,
} from './clusters-grid-storage'

describe('clampClustersGridSize', () => {
  it('держит размер в диапазоне 1…3', () => {
    expect(clampClustersGridSize({ rows: 0, cols: 9 })).toEqual({ rows: 1, cols: 3 })
  })
})

describe('padClusterGridSymbols', () => {
  it('добивает сетку пресетом вкладок', () => {
    const symbols = padClusterGridSymbols([])
    expect(symbols).toHaveLength(9)
    expect(symbols[0]).toBe('SI-3.27')
    expect(symbols[1]).toBe('CNY-3.27')
  })

  it('мапит устаревший 12.26 на 3.27', () => {
    expect(padClusterGridSymbols(['SI-12.26'])[0]).toBe('SI-3.27')
  })
})

describe('clusters grid storage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('читает и пишет сетку и тикеры', () => {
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

    expect(loadClustersGridSize()).toEqual({ rows: 1, cols: 1 })
    saveClustersGridSize({ rows: 2, cols: 2 })
    expect(loadClustersGridSize()).toEqual({ rows: 2, cols: 2 })

    saveClusterGridSymbols(['CNYRUBF'])
    expect(loadClusterGridSymbols()[0]).toBe('CNYRUBF')
  })
})
