import { describe, expect, it } from 'vitest'
import type { LineToolsAndGroupsState } from '@/assets/charting_library'
import {
  deserializeLineTools,
  isValidLineToolSource,
  mapLineToolSourceEntries,
  mergePersistedLineTools,
} from './chart-save-load-adapter'

const validTool = {
  id: 'ok',
  ownerSource: 'series',
  state: { type: 'LineToolTrendLine' },
}

describe('isValidLineToolSource', () => {
  it('требует state.type', () => {
    expect(isValidLineToolSource(validTool)).toBe(true)
    expect(isValidLineToolSource(null)).toBe(false)
    expect(isValidLineToolSource({ id: 'x', state: null })).toBe(false)
    expect(isValidLineToolSource({ id: 'x', state: { type: 'LineToolTrendLine' } })).toBe(true)
    expect(isValidLineToolSource({ type: 'LineToolTrendLine' })).toBe(false)
  })
})

describe('mapLineToolSourceEntries', () => {
  it('пропускает null и записи без state.type', () => {
    const map = mapLineToolSourceEntries([
      ['keep', validTool],
      ['gone', null],
      ['no-state', { id: 'x', state: null }],
      ['flat-type', { type: 'LineToolTrendLine' }],
    ])
    expect([...map.keys()]).toEqual(['keep'])
  })
})

describe('deserializeLineTools', () => {
  it('не отдаёт битые sources (иначе TV падает на e.state.type)', () => {
    const state = deserializeLineTools({
      symbol: 'SBER',
      sources: [
        ['ok', validTool],
        ['tomb', null],
        ['null-state', { id: 'n', ownerSource: 's', state: null }],
      ],
      groups: [['g1', null]],
    })
    expect(state?.sources?.size).toBe(1)
    expect(state?.sources?.has('tomb' as never)).toBe(false)
    expect(state?.groups?.size).toBe(0)
    expect(state?.sources?.get('ok' as never)).toEqual(validTool)
  })

  it('пустой после фильтра → null', () => {
    expect(
      deserializeLineTools({
        sources: [['x', { id: 'x', state: null }]],
        groups: [],
      }),
    ).toBeNull()
  })
})

describe('mergePersistedLineTools', () => {
  it('чистит битые из prev и уважает tombstone из инкремента', () => {
    const merged = mergePersistedLineTools(
      {
        sources: [
          ['stale-null', null],
          ['keep', validTool],
          ['remove-me', { id: 'r', ownerSource: 's', state: { type: 'LineToolHorzLine' } }],
          ['null-state', { id: 'n', state: null }],
        ],
        groups: [],
      },
      {
        sources: new Map([['remove-me', null]]),
        groups: new Map(),
      } as LineToolsAndGroupsState,
    )
    expect(merged.sources.map(([id]) => id).sort()).toEqual(['keep'])
    expect(merged.sources.find(([id]) => id === 'stale-null')).toBeUndefined()
  })
})
