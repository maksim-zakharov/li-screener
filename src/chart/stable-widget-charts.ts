import type { IChartingLibraryWidget, IChartWidgetApi } from '@/assets/charting_library'

/**
 * widget.chart(i) на каждом вызове может отдавать новый wrapper.
 * Кэшируем первый, иначе реестр линий алертов не узнаёт ту же ячейку.
 */
const stableChartsByWidget = new WeakMap<IChartingLibraryWidget, Map<number, IChartWidgetApi>>()

/** Стабильный IChartWidgetApi ячейки. */
export function stableWidgetChart(widget: IChartingLibraryWidget, index: number): IChartWidgetApi | null {
  let byIndex = stableChartsByWidget.get(widget)
  if (!byIndex) {
    byIndex = new Map()
    stableChartsByWidget.set(widget, byIndex)
  }
  const cached = byIndex.get(index)
  if (cached) {
    return cached
  }
  try {
    const chart = widget.chart(index)
    if (!chart) {
      return null
    }
    byIndex.set(index, chart)
    return chart
  } catch {
    return null
  }
}

/** Стабильные chart API всех видимых ячеек. */
export function listStableWidgetCharts(widget: IChartingLibraryWidget): IChartWidgetApi[] {
  let count = 1
  try {
    count = Math.max(1, Number(widget.chartsCount?.() ?? 1))
  } catch {
    count = 1
  }
  const charts: IChartWidgetApi[] = []
  for (let index = 0; index < count; index += 1) {
    const chart = stableWidgetChart(widget, index)
    if (chart) {
      charts.push(chart)
    }
  }
  if (charts.length === 0) {
    try {
      const active = widget.activeChart()
      if (active) {
        charts.push(active)
      }
    } catch {
      // ignore
    }
  }
  return charts
}

/** Сбрасывает кэш после layout_changed: ячейки могли пересоздаться. */
export function resetStableWidgetCharts(widget: IChartingLibraryWidget): void {
  stableChartsByWidget.delete(widget)
}
