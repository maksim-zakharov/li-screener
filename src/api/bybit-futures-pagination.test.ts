import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchBybitCandles } from '@/api/bybit-futures'
import {
  historyFromSecForCountBack,
  selectBarsForTvPeriod,
} from '@/chart/alor-datafeed'
import type { Bar } from '@/assets/charting_library'

function barFromSec(timeSec: number): Bar {
  return {
    time: timeSec * 1000,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
    volume: 1,
  }
}

describe('Bybit getBars pagination (countBack > 1000)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('multi-page набирает countBack=2000 без clamp-стены', async () => {
    const tfSec = 60
    const toSec = 1_800_000_000
    const countBack = 2000
    /** TV часто шлёт узкий from — needFrom расширяет до countBack. */
    const tvFrom = toSec - 50 * tfSec
    const fromSec = historyFromSecForCountBack(tvFrom, toSec, String(tfSec), countBack)
    expect(fromSec).toBe(toSec - countBack * tfSec)

    /** Сетка open-time; list[0]=latest, как Bybit. */
    const lastBarSec = Math.floor((toSec - 1) / tfSec) * tfSec
    const allStarts: number[] = []
    for (let i = 0; i < 2500; i += 1) {
      allStarts.push((lastBarSec - i * tfSec) * 1000)
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        const end = Number(new URL(url, 'https://x').searchParams.get('end'))
        const page = allStarts.filter((t) => t <= end).slice(0, 1000)
        return {
          ok: true,
          json: async () => ({
            retCode: 0,
            result: {
              list: page.map((t) => [String(t), '1', '1', '1', '1', '1']),
            },
          }),
        }
      }),
    )

    const candles = await fetchBybitCandles({
      symbol: 'BTCUSDT',
      interval: '1',
      fromSec,
      toSec,
    })
    expect(candles.length).toBeGreaterThanOrEqual(countBack)

    const bars = candles.map((c) => barFromSec(c.time))
    const filtered = selectBarsForTvPeriod(bars, fromSec, toSec, countBack)
    expect(filtered.length).toBeGreaterThanOrEqual(countBack)

    /** Вторая страница TV: to = oldest первой выдачи. */
    const page1OldestSec = Math.floor(filtered[0]!.time / 1000)
    const page2From = historyFromSecForCountBack(0, page1OldestSec, String(tfSec), countBack)
    const page2 = await fetchBybitCandles({
      symbol: 'BTCUSDT',
      interval: '1',
      fromSec: page2From,
      toSec: page1OldestSec,
    })
    expect(page2.length).toBeGreaterThan(0)
    expect(page2[page2.length - 1]!.time).toBeLessThan(page1OldestSec)
    /** Стык без дыры: последний page2 + tf === oldest page1. */
    expect(page2[page2.length - 1]!.time + tfSec).toBe(page1OldestSec)
  })
})
