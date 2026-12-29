import { describe, expect, it } from 'vitest'
import type { ClusterTapeTwapTapeRow } from '@/ClusterChart/cluster-tape-twap-detect'
import {
  filterScalpTwapTapeRows,
  parseScalpTwapChartFilters,
  scalpTwapTapeRowPassesChartFilters,
} from './scalp-twap-filters'

/** Робот для проверки фильтров списка. */
function tapeRow(partial: Partial<ClusterTapeTwapTapeRow> & Pick<ClusterTapeTwapTapeRow, 'qty' | 'stepSec'>): ClusterTapeTwapTapeRow {
  const hits = partial.hits ?? 4
  return {
    timeMs: 1,
    lastTimeMs: 2,
    qty: partial.qty,
    qtyMin: partial.qty,
    qtyMax: partial.qty,
    volumeSum: partial.volumeSum ?? partial.qty * hits,
    side: 'buy',
    stepSec: partial.stepSec,
    hits,
    seriesId: partial.seriesId ?? 's',
  }
}

describe('parseScalpTwapChartFilters', () => {
  it('берёт те же дефолты, что кластерный график', () => {
    expect(
      parseScalpTwapChartFilters({
        minIntervalSecInput: '1',
        maxIntervalSecInput: '100',
        minVolumePerMinInput: '',
        targetVolumeInput: '0',
      }),
    ).toEqual({
      minIntervalSec: 1,
      maxIntervalSec: 100,
      minVolumePerMin: 0,
      targetSum: 0,
    })
  })
})

describe('filterScalpTwapTapeRows', () => {
  const defaults = parseScalpTwapChartFilters({
    minIntervalSecInput: '1',
    maxIntervalSecInput: '100',
    minVolumePerMinInput: '',
    targetVolumeInput: '0',
  })

  it('скрывает шаг вне мин/макс интервала', () => {
    const rows = [
      tapeRow({ qty: 10, stepSec: 0.5, seriesId: 'fast' }),
      tapeRow({ qty: 10, stepSec: 5, seriesId: 'ok' }),
      tapeRow({ qty: 10, stepSec: 4062, seriesId: 'slow' }),
    ]
    expect(filterScalpTwapTapeRows(rows, defaults).map((row) => row.seriesId)).toEqual(['ok'])
  })

  it('скрывает объём в минуту ниже порога', () => {
    const row = tapeRow({ qty: 100, stepSec: 10, hits: 3, volumeSum: 300 })
    expect(
      scalpTwapTapeRowPassesChartFilters(row, { ...defaults, minVolumePerMin: 500 }),
    ).toBe(true)
    expect(
      scalpTwapTapeRowPassesChartFilters(row, { ...defaults, minVolumePerMin: 700 }),
    ).toBe(false)
  })
})
