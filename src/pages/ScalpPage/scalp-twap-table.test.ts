import { describe, expect, it } from 'vitest'
import {
  flattenScalpTwapTableGroups,
  formatScalpTwapHits,
  formatScalpTwapStep,
  formatScalpTwapTime,
  groupScalpTwapTableRows,
  reverseScalpTwapTableGroupsNewestFirst,
} from './scalp-twap-table'
import {
  clampScalpTwapScroll,
  maxScalpTwapScroll,
  resolveScalpTwapColumnLayout,
} from './scalp-twap-canvas-draw'

describe('groupScalpTwapTableRows', () => {
  it('склеивает соседних роботов с одним шагом в rowspan', () => {
    const groups = groupScalpTwapTableRows([
      { timeMs: 1, lastTimeMs: 1, qty: 568, qtyMin: 568, qtyMax: 568, volumeSum: 5680, side: 'sell', stepSec: 4062.007, hits: 10, seriesId: 'a' },
      { timeMs: 2, lastTimeMs: 2, qty: 112, qtyMin: 112, qtyMax: 112, volumeSum: 448, side: 'sell', stepSec: 4062.007, hits: 4, seriesId: 'b' },
      { timeMs: 3, lastTimeMs: 3, qty: 200, qtyMin: 200, qtyMax: 200, volumeSum: 1400, side: 'sell', stepSec: 1480.197, hits: 7, seriesId: 'c' },
    ])
    expect(groups).toHaveLength(2)
    expect(groups[0]?.rows).toHaveLength(2)
    expect(groups[0]?.rows.map((row) => row.qty)).toEqual([568, 112])
    expect(groups[1]?.stepSec).toBe(1480.197)
  })
})

describe('formatScalpTwapTime', () => {
  it('пишет локальное время с миллисекундами', () => {
    const local = new Date(2026, 11, 18, 10, 11, 2, 12)
    expect(formatScalpTwapTime(local.getTime())).toBe('10:11:02.012')
  })
})

describe('formatScalpTwapStep', () => {
  it('держит три знака после запятой', () => {
    expect(formatScalpTwapStep(4062.007)).toBe('4062.007')
  })
})

describe('formatScalpTwapHits', () => {
  it('пишет число ударов как ×N', () => {
    expect(formatScalpTwapHits(10)).toBe('×10')
  })
})

describe('reverseScalpTwapTableGroupsNewestFirst', () => {
  it('ставит новые группы и роботов сверху', () => {
    const reversed = reverseScalpTwapTableGroupsNewestFirst(
      groupScalpTwapTableRows([
        { timeMs: 1, lastTimeMs: 1, qty: 568, qtyMin: 568, qtyMax: 568, volumeSum: 5680, side: 'sell', stepSec: 4062.007, hits: 10, seriesId: 'a' },
        { timeMs: 2, lastTimeMs: 2, qty: 112, qtyMin: 112, qtyMax: 112, volumeSum: 448, side: 'sell', stepSec: 4062.007, hits: 4, seriesId: 'b' },
        { timeMs: 3, lastTimeMs: 3, qty: 200, qtyMin: 200, qtyMax: 200, volumeSum: 1400, side: 'sell', stepSec: 1480.197, hits: 7, seriesId: 'c' },
      ]),
    )
    expect(reversed[0]?.seriesId).toBe('c')
    expect(reversed[1]?.rows.map((row) => row.timeMs)).toEqual([2, 1])
  })
})

describe('flattenScalpTwapTableGroups', () => {
  it('ставит шаг в секундах на каждую строку робота', () => {
    const flat = flattenScalpTwapTableGroups(
      groupScalpTwapTableRows([
        { timeMs: 1, lastTimeMs: 1, qty: 568, qtyMin: 568, qtyMax: 568, volumeSum: 5680, side: 'sell', stepSec: 4062.007, hits: 10, seriesId: 'a' },
        { timeMs: 2, lastTimeMs: 2, qty: 112, qtyMin: 112, qtyMax: 112, volumeSum: 448, side: 'sell', stepSec: 4062.007, hits: 4, seriesId: 'b' },
      ]),
    )
    expect(flat[0]?.stepSec).toBe(4062.007)
    expect(flat[1]?.stepSec).toBe(4062.007)
    expect(flat[1]?.groupOffset).toBe(1)
  })
})

describe('clampScalpTwapScroll', () => {
  it('не даёт уехать ниже последней строки', () => {
    expect(maxScalpTwapScroll(20, 80)).toBeGreaterThan(0)
    expect(clampScalpTwapScroll(9999, 20, 80)).toBe(maxScalpTwapScroll(20, 80))
    expect(clampScalpTwapScroll(-10, 20, 80)).toBe(0)
  })
})

describe('resolveScalpTwapColumnLayout', () => {
  it('растягивает колонки вместе с шириной окна', () => {
    const narrow = resolveScalpTwapColumnLayout(320)
    const wide = resolveScalpTwapColumnLayout(520)
    expect(wide.timeW).toBeGreaterThan(narrow.timeW)
    expect(wide.qtyW).toBeGreaterThan(narrow.qtyW)
    expect(wide.hitsX).toBeGreaterThan(narrow.hitsX)
  })

  it('добавляет колонки суммы, остатка и цели без ломки дефолта', () => {
    const extra = resolveScalpTwapColumnLayout(520, {
      time: true,
      qty: true,
      hits: true,
      sum: true,
      remaining: true,
      eta: true,
      step: true,
    })
    expect(extra.timeW).toBeGreaterThan(0)
    expect(extra.qtyW).toBeGreaterThan(0)
  })
})
