import { describe, expect, it } from 'vitest'
import dayjs from 'dayjs'
import timezone from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'
import { CHART_SESSION_TZ } from '@/chart/chart-session'
import {
  collectChartWeekendBandsForVisibleRange,
  collectChartWeekendBandsMsk,
} from '@/chart/chart-weekend-highlight'
import { shouldHighlightChartWeekendsForTicker } from '@/chart/use-chart-weekend-highlight'

dayjs.extend(utc)
dayjs.extend(timezone)

describe('chart-weekend-highlight', () => {
  it('собирает полосу сб–пн по Москве', () => {
    const friday = dayjs.tz('2026-10-02 12:00:00', CHART_SESSION_TZ).unix()
    const monday = dayjs.tz('2026-10-05 12:00:00', CHART_SESSION_TZ).unix()
    const bands = collectChartWeekendBandsMsk(friday, monday)
    expect(bands).toHaveLength(1)
    expect(bands[0]?.startSec).toBe(dayjs.tz('2026-10-03 00:00:00', CHART_SESSION_TZ).unix())
    expect(bands[0]?.endSec).toBe(dayjs.tz('2026-10-05 00:00:00', CHART_SESSION_TZ).unix())
  })

  it('для видимого диапазона добавляет pad и находит соседние выходные', () => {
    const mondayNoon = dayjs.tz('2026-10-05 12:00:00', CHART_SESSION_TZ).unix()
    const tuesdayNoon = dayjs.tz('2026-10-06 12:00:00', CHART_SESSION_TZ).unix()
    const bands = collectChartWeekendBandsForVisibleRange(mondayNoon, tuesdayNoon, 3)
    expect(bands.some((band) => band.startSec === dayjs.tz('2026-10-03 00:00:00', CHART_SESSION_TZ).unix())).toBe(
      true,
    )
  })
})

describe('shouldHighlightChartWeekendsForTicker', () => {
  it('включает подсветку только для MOEX + Hyperliquid', () => {
    expect(shouldHighlightChartWeekendsForTicker('GOLD-3.27/HYPERLIQUID:xyz:GOLD')).toBe(true)
    expect(shouldHighlightChartWeekendsForTicker('BTCUSDF/HYPERLIQUID:BTC')).toBe(true)
    expect(shouldHighlightChartWeekendsForTicker('GOLD-3.27/FXPRO:XAUUSD')).toBe(false)
    expect(shouldHighlightChartWeekendsForTicker('HYPERLIQUID:BTC/ASTER:BTCUSDT')).toBe(false)
    expect(shouldHighlightChartWeekendsForTicker('SI-12.26')).toBe(false)
  })
})
