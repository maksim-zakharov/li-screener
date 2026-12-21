import { afterEach, describe, expect, it } from 'vitest'
import type { IBrokerConnectionAdapterHost } from '@/assets/charting_library'
import { setArbBrokerChartPositions } from '@/arbitrages/arb-broker-positions.store'

import {
  calcArbBracketMoneyPnl,
  createArbReadonlyBroker,
  resolveSpreadPipValue,
  SPREAD_MIN_TICK,
  SPREAD_PNL_PIP_SIZE,
} from './arb-readonly-broker'

const ED_SYMBOL = 'ED-3.27/BYBITFX:EURUSD+'
const ED_AVG = 100.475379
const ED_TP = 100.199
const ED_QTY = 100
/** Порядок как у ED 100 лот / EURUSD+: ~1 пункт спреда ≈ десятки тысяч ₽. */
const ED_POINT_VALUE_RUB = 97_600

function stubHost(): IBrokerConnectionAdapterHost {
  return {
    pipValueUpdate() {},
    positionUpdate() {},
    plUpdate() {},
    orderUpdate() {},
  } as unknown as IBrokerConnectionAdapterHost
}

describe('arb-readonly-broker pip / TP Money', () => {
  afterEach(() => {
    setArbBrokerChartPositions([])
  })

  it('TP Money совпадает с таблицей |tp−avg|×pointValueRub, не с |Δ|×qty', () => {
    setArbBrokerChartPositions([
      {
        id: 'ed-100',
        symbol: ED_SYMBOL,
        qty: ED_QTY,
        avgPrice: ED_AVG,
        side: 'sell',
        pointValueRub: ED_POINT_VALUE_RUB,
        takeProfit: ED_TP,
      },
    ])

    const pipValue = resolveSpreadPipValue(ED_SYMBOL, SPREAD_PNL_PIP_SIZE)
    const money = calcArbBracketMoneyPnl(
      ED_AVG,
      ED_TP,
      ED_QTY,
      SPREAD_PNL_PIP_SIZE,
      pipValue,
    )
    const tablePnl = Math.abs(ED_TP - ED_AVG) * ED_POINT_VALUE_RUB
    const brokenDefault = Math.abs(ED_TP - ED_AVG) * ED_QTY

    expect(brokenDefault).toBeGreaterThan(27)
    expect(brokenDefault).toBeLessThan(28)
    expect(money).not.toBeNull()
    expect(money!).toBeCloseTo(tablePnl, 6)
    expect(money!).toBeGreaterThan(20_000)
  })

  it('дефолт TV pipSize=1 / pipValue=1 даёт ~28 ₽ на ED TP', () => {
    const money = calcArbBracketMoneyPnl(ED_AVG, ED_TP, ED_QTY, 1, 1)
    expect(money).toBeGreaterThan(27)
    expect(money).toBeLessThan(28)
  })

  it('старая калибровка pipSize=0.001 при фактическом pipSize=1 занижает TP в 1000 раз', () => {
    setArbBrokerChartPositions([
      {
        id: 'ed-100',
        symbol: ED_SYMBOL,
        qty: ED_QTY,
        avgPrice: ED_AVG,
        side: 'sell',
        pointValueRub: ED_POINT_VALUE_RUB,
        takeProfit: ED_TP,
      },
    ])

    const stalePipValue = resolveSpreadPipValue(ED_SYMBOL, SPREAD_MIN_TICK)
    const staleMoney = calcArbBracketMoneyPnl(ED_AVG, ED_TP, ED_QTY, 1, stalePipValue)
    const tablePnl = Math.abs(ED_TP - ED_AVG) * ED_POINT_VALUE_RUB

    expect(staleMoney).not.toBeNull()
    expect(staleMoney!).toBeCloseTo(tablePnl / 1000, 6)
  })

  it('symbolInfo отдаёт pipSize=1 и minTick=0.001', async () => {
    setArbBrokerChartPositions([
      {
        id: 'ed-100',
        symbol: ED_SYMBOL,
        qty: ED_QTY,
        avgPrice: ED_AVG,
        side: 'sell',
        pointValueRub: ED_POINT_VALUE_RUB,
      },
    ])
    const broker = createArbReadonlyBroker(stubHost())
    const info = await broker.symbolInfo(ED_SYMBOL)
    broker.destroy()

    expect(info.pipSize).toBe(SPREAD_PNL_PIP_SIZE)
    expect(info.minTick).toBe(SPREAD_MIN_TICK)
    expect(info.pipValue).toBeCloseTo(ED_POINT_VALUE_RUB / ED_QTY, 8)
  })

  it('находит позицию по symbol с %2B', () => {
    setArbBrokerChartPositions([
      {
        id: 'ed-100',
        symbol: ED_SYMBOL,
        qty: ED_QTY,
        avgPrice: ED_AVG,
        side: 'sell',
        pointValueRub: ED_POINT_VALUE_RUB,
      },
    ])

    expect(resolveSpreadPipValue('ED-3.27/BYBITFX:EURUSD%2B', SPREAD_PNL_PIP_SIZE)).toBeCloseTo(
      ED_POINT_VALUE_RUB / ED_QTY,
      8,
    )
  })
})
