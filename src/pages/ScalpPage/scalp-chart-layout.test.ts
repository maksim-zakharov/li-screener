import { describe, expect, it } from 'vitest'
import {
  clampScalpChartFloatLayout,
  createDefaultScalpChartFloatLayout,
  listDockedScalpCharts,
  listFloatingScalpCharts,
  nextScalpChartZ,
  scalpChartLayoutNamespace,
  undockChartsForMissingOrderbooks,
} from './scalp-chart-layout'
import type { ScalpWidget } from './scalp-workspace-storage'

describe('clampScalpChartFloatLayout', () => {
  it('не даёт окну уехать за холст', () => {
    const next = clampScalpChartFloatLayout(
      { mode: 'float', x: 900, y: 700, w: 520, h: 340, z: 2 },
      { width: 800, height: 600 },
    )
    expect(next.x).toBeLessThanOrEqual(720)
    expect(next.y).toBeLessThanOrEqual(568)
    expect(next.w).toBeLessThanOrEqual(800)
    expect(next.h).toBeLessThanOrEqual(600)
  })

  it('график можно сузить до 180', () => {
    const next = clampScalpChartFloatLayout(
      { mode: 'float', x: 10, y: 10, w: 120, h: 200, z: 2 },
      { width: 800, height: 600 },
    )
    expect(next.w).toBe(180)
  })

  it('TWAP можно сузить до 160', () => {
    const next = clampScalpChartFloatLayout(
      { mode: 'float', x: 10, y: 10, w: 120, h: 200, z: 2 },
      { width: 800, height: 600 },
      160,
      160,
    )
    expect(next.w).toBe(160)
  })
})

describe('createDefaultScalpChartFloatLayout', () => {
  it('сдвигает следующее окно каскадом', () => {
    const first = createDefaultScalpChartFloatLayout(0, 2)
    const second = createDefaultScalpChartFloatLayout(1, 3)
    expect(second.x).toBeGreaterThan(first.x)
    expect(second.y).toBeGreaterThan(first.y)
  })
})

describe('listDockedScalpCharts', () => {
  const widgets: ScalpWidget[] = [
    { id: 'ob-1', kind: 'orderbook', symbol: 'SI-3.27', tradeBroker: 'alor' },
    {
      id: 'ch-1',
      kind: 'chart',
      symbol: 'SI-3.27',
      tradeBroker: 'alor',
      chartLayout: { mode: 'dock', orderbookId: 'ob-1', side: 'left', size: 420 },
    },
    {
      id: 'ch-2',
      kind: 'chart',
      symbol: 'SI-3.27',
      tradeBroker: 'alor',
      chartLayout: { mode: 'float', x: 10, y: 10, w: 400, h: 240, z: 3 },
    },
  ]

  it('берёт только графики нужной стороны', () => {
    expect(listDockedScalpCharts(widgets, 'ob-1', 'left', null).map((item) => item.id)).toEqual(['ch-1'])
    expect(listDockedScalpCharts(widgets, 'ob-1', 'right', null)).toEqual([])
  })

  it('во время драга убирает график из пристыкованных', () => {
    expect(listDockedScalpCharts(widgets, 'ob-1', 'left', 'ch-1')).toEqual([])
    expect(listFloatingScalpCharts(widgets, 'ch-1').map((item) => item.id)).toEqual(['ch-1', 'ch-2'])
  })

  it('берёт и пристыкованный TWAP той же стороны', () => {
    const withTwap: ScalpWidget[] = [
      ...widgets,
      {
        id: 'tw-1',
        kind: 'twap',
        symbol: 'SI-3.27',
        tradeBroker: 'alor',
        chartLayout: { mode: 'dock', orderbookId: 'ob-1', side: 'left', size: 280 },
      },
    ]
    expect(listDockedScalpCharts(withTwap, 'ob-1', 'left', null).map((item) => item.id)).toEqual(['ch-1', 'tw-1'])
  })

  it('берёт и пристыкованную ленту той же стороны', () => {
    const withTape: ScalpWidget[] = [
      ...widgets,
      {
        id: 'tp-1',
        kind: 'tape',
        symbol: 'SI-3.27',
        tradeBroker: 'alor',
        chartLayout: { mode: 'dock', orderbookId: 'ob-1', side: 'left', size: 280 },
      },
    ]
    expect(listDockedScalpCharts(withTape, 'ob-1', 'left', null).map((item) => item.id)).toEqual(['ch-1', 'tp-1'])
  })
})

describe('undockChartsForMissingOrderbooks', () => {
  it('отстыковывает график, если стакан закрыли', () => {
    const next = undockChartsForMissingOrderbooks([
      {
        id: 'ch-1',
        kind: 'chart',
        symbol: 'ED-3.27',
        tradeBroker: 'alor',
        chartLayout: { mode: 'dock', orderbookId: 'ob-gone', side: 'bottom', size: 260 },
      },
    ])
    expect(next[0]?.chartLayout?.mode).toBe('float')
  })

  it('отстыковывает TWAP, если стакан закрыли', () => {
    const next = undockChartsForMissingOrderbooks([
      {
        id: 'tw-1',
        kind: 'twap',
        symbol: 'SI-3.27',
        tradeBroker: 'alor',
        chartLayout: { mode: 'dock', orderbookId: 'ob-gone', side: 'right', size: 280 },
      },
    ])
    expect(next[0]?.chartLayout?.mode).toBe('float')
  })

  it('отстыковывает ленту, если стакан закрыли', () => {
    const next = undockChartsForMissingOrderbooks([
      {
        id: 'tp-1',
        kind: 'tape',
        symbol: 'SI-3.27',
        tradeBroker: 'alor',
        chartLayout: { mode: 'dock', orderbookId: 'ob-gone', side: 'right', size: 280 },
      },
    ])
    expect(next[0]?.chartLayout?.mode).toBe('float')
  })
})

describe('nextScalpChartZ', () => {
  it('поднимает новый график над остальными', () => {
    expect(
      nextScalpChartZ([
        {
          id: 'ch-1',
          kind: 'chart',
          symbol: 'SI-3.27',
          tradeBroker: 'alor',
          chartLayout: { mode: 'float', x: 0, y: 0, w: 100, h: 100, z: 4 },
        },
      ]),
    ).toBe(5)
  })
})

describe('scalpChartLayoutNamespace', () => {
  it('даёт отдельный ключ на тикер, не общий layout', () => {
    expect(scalpChartLayoutNamespace('si-3.27')).toBe('scalp-SI-3.27')
    expect(scalpChartLayoutNamespace('ED-3.27')).not.toBe(scalpChartLayoutNamespace('SI-3.27'))
  })
})
