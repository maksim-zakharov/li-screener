import { describe, expect, it } from 'vitest'
import {
  applyCompositeLegSymbol,
  resolveCompositeLegEdit,
} from './arb-custom-spread-input'

describe('resolveCompositeLegEdit', () => {
  it('без слэша — вся строка это нога', () => {
    expect(resolveCompositeLegEdit('SI-12')).toEqual({
      prefix: '',
      legRaw: 'SI-12',
      searchQuery: 'SI-12',
    })
  })

  it('после / ищет только текущую ногу', () => {
    expect(resolveCompositeLegEdit('SI-3.27/EU')).toEqual({
      prefix: 'SI-3.27/',
      legRaw: 'EU',
      searchQuery: 'EU',
    })
  })

  it('для поиска отрезает *factor', () => {
    expect(resolveCompositeLegEdit('GLDRUBF*31.1')).toEqual({
      prefix: '',
      legRaw: 'GLDRUBF*31.1',
      searchQuery: 'GLDRUBF',
    })
  })
})

describe('applyCompositeLegSymbol', () => {
  it('заменяет первую ногу', () => {
    expect(applyCompositeLegSymbol('SI', 'SI-3.27')).toBe('SI-3.27')
  })

  it('заменяет текущую ногу после /', () => {
    expect(applyCompositeLegSymbol('SI-3.27/EU', 'EU-3.27')).toBe('SI-3.27/EU-3.27')
  })

  it('сохраняет *factor', () => {
    expect(applyCompositeLegSymbol('GLDRUBF*31.1', 'GLDRUBF')).toBe('GLDRUBF*31.1')
  })
})
