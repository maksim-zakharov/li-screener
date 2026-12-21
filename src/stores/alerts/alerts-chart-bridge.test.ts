import { describe, expect, it } from 'vitest'
import type { EntityId, IChartWidgetApi } from '@/assets/charting_library'

import {
  findAlertChartShapeByEntityId,
  registerAlertChartLine,
  removeAlertChartLine,
  removeAlertChartLinesOnChart,
} from './alerts-chart-bridge'
import type { Alert } from './alerts.types'
import { normalizeAlert } from './alerts.utils'

function makeChart(removed: { ids: string[] }): IChartWidgetApi {
  return {
    removeEntity: (id: EntityId) => {
      removed.ids.push(String(id))
    },
  } as IChartWidgetApi
}

function makeAlert(price: number): Alert {
  return normalizeAlert({
    ticker: 'SBER',
    price,
    condition: 'moreThen',
    trigger: 'once',
  })
}

describe('alerts-chart-bridge', () => {
  it('держит линию одного алерта на двух графиках сетки', () => {
    const removedA = { ids: [] as string[] }
    const removedB = { ids: [] as string[] }
    const chartA = makeChart(removedA)
    const chartB = makeChart(removedB)
    const alert = makeAlert(250.5)

    registerAlertChartLine(chartA, 'entity-a' as EntityId, alert)
    registerAlertChartLine(chartB, 'entity-b' as EntityId, alert)

    expect(removedA.ids).toEqual([])
    expect(removedB.ids).toEqual([])

    removeAlertChartLinesOnChart(chartA, [alert])
    expect(removedA.ids).toEqual(['entity-a'])
    expect(removedB.ids).toEqual([])

    removeAlertChartLine(alert)
    expect(removedB.ids).toEqual(['entity-b'])
  })

  it('заменяет линию того же алерта только на этом графике', () => {
    const removed = { ids: [] as string[] }
    const chart = makeChart(removed)
    const alert = makeAlert(100)

    registerAlertChartLine(chart, 'entity-a' as EntityId, alert)
    registerAlertChartLine(chart, 'entity-b' as EntityId, alert)

    expect(removed.ids).toEqual(['entity-a'])

    removeAlertChartLine(alert)
    expect(removed.ids).toEqual(['entity-a', 'entity-b'])
  })

  it('не путает одинаковый EntityId на разных графиках сетки', () => {
    const removedA = { ids: [] as string[] }
    const removedB = { ids: [] as string[] }
    const chartA = makeChart(removedA)
    const chartB = makeChart(removedB)
    const alertA = makeAlert(100)
    const alertB = makeAlert(200)

    registerAlertChartLine(chartA, 'same-id' as EntityId, alertA)
    registerAlertChartLine(chartB, 'same-id' as EntityId, alertB)

    expect(findAlertChartShapeByEntityId('same-id' as EntityId, [chartB])?.chart).toBe(chartB)
    expect(findAlertChartShapeByEntityId('same-id' as EntityId, [chartA])?.alert.price).toBe(100)
    expect(findAlertChartShapeByEntityId('same-id' as EntityId, [{} as IChartWidgetApi])).toBeNull()

    removeAlertChartLine(alertA)
    removeAlertChartLine(alertB)
  })
})
