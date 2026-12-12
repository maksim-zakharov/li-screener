import type { HistoryObject } from 'alor-api'
import { from, type Observable } from 'rxjs'
import { fetchAlorCandles } from '@/api/alor-candles'

/** Минимальный контракт DataService для replay (warmup-свечи Alor). */
export interface DataService {
  /**
   * История свечей (как TV datafeed).
   */
  getChartData(
    ticker: string,
    resolution: string,
    periodParams: {
      /** from unix sec */
      from: number
      /** to unix sec */
      to: number
      /** countBack */
      countBack?: number
      /** firstDataRequest */
      firstDataRequest?: boolean
    },
  ): Observable<HistoryObject[] | { history: HistoryObject[] }>
}

/**
 * Маппинг TV resolution → Alor tf.
 */
function resolutionToAlorTf(resolution: string): string {
  const r = String(resolution).trim().toUpperCase()
  if (r === '1S' || r === '1') return r === '1' ? '60' : '1'
  if (r.endsWith('S')) {
    const sec = Number(r.slice(0, -1))
    if (Number.isFinite(sec) && sec > 0) return String(sec)
  }
  const minutes = Number(r)
  if (Number.isFinite(minutes) && minutes > 0) {
    return String(Math.round(minutes * 60))
  }
  if (r === 'D' || r === '1D') return 'D'
  if (r === 'W' || r === '1W') return 'W'
  if (r === 'M' || r === '1M') return 'M'
  return '60'
}

/**
 * Тонкий DataService поверх Alor REST для warmup реплея.
 */
export class LiScreenerDataService implements DataService {
  getChartData(
    ticker: string,
    resolution: string,
    periodParams: {
      from: number
      to: number
      countBack?: number
      firstDataRequest?: boolean
    },
  ): Observable<HistoryObject[] | { history: HistoryObject[] }> {
    const symbol = String(ticker).split(':').pop() ?? ticker
    const tf = resolutionToAlorTf(resolution)
    return from(
      fetchAlorCandles({
        symbol,
        tf,
        from: periodParams.from,
        to: periodParams.to,
      }).then((bars) => {
        const history: HistoryObject[] = bars.map((b) => ({
          time: b.time,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
        })) as HistoryObject[]
        return { history }
      }),
    )
  }
}
