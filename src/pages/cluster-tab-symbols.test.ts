import { describe, expect, it } from 'vitest'
import { CLUSTER_TAB_SYMBOLS, resolveClusterTabSymbol } from './cluster-tab-symbols'

describe('cluster-tab-symbols', () => {
  it('на вкладках нет квартальных 12.26', () => {
    expect(CLUSTER_TAB_SYMBOLS.some((symbol) => symbol.endsWith('-12.26'))).toBe(false)
    expect(CLUSTER_TAB_SYMBOLS).toEqual([
      'SI-3.27',
      'CNY-3.27',
      'EU-3.27',
      'CNYRUB_TOM',
      'CNY000000TOD',
      'USDRUBF',
      'CNYRUBF',
    ])
  })

  it('старые 12.26 переводит на 3.27', () => {
    expect(resolveClusterTabSymbol('SI-12.26')).toBe('SI-3.27')
    expect(resolveClusterTabSymbol('CNY-12.26')).toBe('CNY-3.27')
    expect(resolveClusterTabSymbol('EU-12.26')).toBe('EU-3.27')
  })

  it('актуальный пресет оставляет как есть', () => {
    expect(resolveClusterTabSymbol('CNYRUBF')).toBe('CNYRUBF')
    expect(resolveClusterTabSymbol('  SI-3.27  ')).toBe('SI-3.27')
  })

  it('неизвестный тикер открывает первую вкладку', () => {
    expect(resolveClusterTabSymbol('GOLD-3.27')).toBe('SI-3.27')
    expect(resolveClusterTabSymbol(undefined)).toBe('SI-3.27')
  })
})
