import { describe, expect, it } from 'vitest'
import type { IChartingLibraryWidget, IChartWidgetApi } from '@/assets/charting_library'

import { listStableWidgetCharts, resetStableWidgetCharts } from './stable-widget-charts'

describe('stable-widget-charts', () => {
  it('возвращает тот же chart API при повторном widget.chart(i)', () => {
    let calls = 0
    const widget = {
      chartsCount: () => 2,
      chart: (index: number) => {
        calls += 1
        return { index, calls } as unknown as IChartWidgetApi
      },
    } as unknown as IChartingLibraryWidget

    const first = listStableWidgetCharts(widget)
    const second = listStableWidgetCharts(widget)

    expect(first).toHaveLength(2)
    expect(second[0]).toBe(first[0])
    expect(second[1]).toBe(first[1])
    expect(calls).toBe(2)

    resetStableWidgetCharts(widget)
    const third = listStableWidgetCharts(widget)
    expect(third[0]).not.toBe(first[0])
  })
})
