import { useEffect, useRef, useState } from 'react'
import { getAlorRefreshToken } from '@/api/alor-client'
import type { AlorMoexAlltrade } from '@/ClusterChart/alor-moex-types'
import {
  fetchAlorAlltrades,
  subscribeAlorAlltrades,
} from '@/ClusterChart/cluster-chart-alor-data'
import { resolveMoscowDayStartMs } from '@/ClusterChart/cluster-chart-today'
import {
  mergeAggregatedTrades,
  TRADES_AGGREGATE_MS,
  type AggregatedTradeRow,
  type RawTradePrint,
} from '@/pages/TradesPage/aggregate-trades'

/** Размер REST-чанка при загрузке дня (newest-first), мс. */
export const TRADES_DAY_FETCH_CHUNK_MS = 30 * 60 * 1000

/** Состояние ленты сделок инструмента. */
export interface InstrumentTradesState {
  /** Агрегированные строки (новые сверху) */
  rows: AggregatedTradeRow[]
  /** Идёт загрузка истории */
  loading: boolean
  /** Текст ошибки */
  error: string | null
  /** WS подключён */
  live: boolean
}

/**
 * Маппинг Alor alltrade → сырой принт.
 */
export function mapAlorTradeToPrint(trade: AlorMoexAlltrade): RawTradePrint | null {
  if (!(trade.price > 0) || !(trade.qty > 0)) return null
  const timeMs = trade.timestamp > 0 ? trade.timestamp : Date.now()
  const side = trade.side === 'sell' ? 'sell' : 'buy'
  const id =
    trade.id != null && String(trade.id).trim() !== '' ? String(trade.id).trim() : undefined
  return { timeMs, price: trade.price, qty: trade.qty, side, id }
}

/**
 * Режет день на чанки от новых к старым.
 */
export function splitTradesDayChunksNewestFirst(
  dayStartMs: number,
  nowMs: number,
  chunkMs: number = TRADES_DAY_FETCH_CHUNK_MS,
): Array<{ fromMs: number; toMs: number }> {
  const start = Math.min(dayStartMs, nowMs)
  const end = Math.max(dayStartMs, nowMs)
  const size = chunkMs > 0 ? chunkMs : TRADES_DAY_FETCH_CHUNK_MS
  const chunks: Array<{ fromMs: number; toMs: number }> = []
  let toMs = end
  while (toMs > start) {
    const fromMs = Math.max(start, toMs - size)
    chunks.push({ fromMs, toMs })
    if (fromMs <= start) break
    toMs = fromMs
  }
  return chunks
}

/**
 * История REST за сегодня (MSK) + live WS alltrades с агрегацией 200 мс.
 */
export function useInstrumentTrades(symbol: string | null): InstrumentTradesState {
  const [rows, setRows] = useState<AggregatedTradeRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [live, setLive] = useState(false)

  const seenIdsRef = useRef<Set<string>>(new Set())
  const seedReadyRef = useRef(false)
  const wsBufferRef = useRef<RawTradePrint[]>([])
  const flushRafRef = useRef<number | null>(null)
  const pendingWsRef = useRef<RawTradePrint[]>([])

  useEffect(() => {
    const ticker = symbol?.trim() ?? ''
    seenIdsRef.current = new Set()
    seedReadyRef.current = false
    wsBufferRef.current = []
    pendingWsRef.current = []
    if (flushRafRef.current != null) {
      cancelAnimationFrame(flushRafRef.current)
      flushRafRef.current = null
    }
    setRows([])
    setError(null)
    setLive(false)

    if (!ticker) {
      setLoading(false)
      return
    }

    if (!getAlorRefreshToken()) {
      setLoading(false)
      setError('Нужен Alor refresh token в Настройках')
      return
    }

    const abort = new AbortController()
    setLoading(true)

    const flushPending = () => {
      flushRafRef.current = null
      const batch = pendingWsRef.current
      if (!batch.length) return
      pendingWsRef.current = []
      setRows((prev) =>
        mergeAggregatedTrades(prev, batch, {
          aggregateMs: TRADES_AGGREGATE_MS,
          maxRows: 0,
        }),
      )
    }

    const enqueuePrint = (print: RawTradePrint) => {
      if (print.id) {
        if (seenIdsRef.current.has(print.id)) return
        seenIdsRef.current.add(print.id)
      }
      if (!seedReadyRef.current) {
        wsBufferRef.current.push(print)
        return
      }
      pendingWsRef.current.push(print)
      if (flushRafRef.current == null) {
        flushRafRef.current = requestAnimationFrame(flushPending)
      }
    }

    const flushWsBuffer = () => {
      if (!wsBufferRef.current.length) return
      const buffered = wsBufferRef.current
      wsBufferRef.current = []
      setRows((prev) =>
        mergeAggregatedTrades(prev, buffered, {
          aggregateMs: TRADES_AGGREGATE_MS,
          maxRows: 0,
        }),
      )
    }

    const ingestPrints = (raw: AlorMoexAlltrade[]) => {
      const prints: RawTradePrint[] = []
      for (const item of raw) {
        const print = mapAlorTradeToPrint(item)
        if (!print) continue
        if (print.id) {
          if (seenIdsRef.current.has(print.id)) continue
          seenIdsRef.current.add(print.id)
        }
        prints.push(print)
      }
      if (!prints.length) return
      // REST chunk descending → для merge нужен хронологический порядок
      prints.reverse()
      setRows((prev) =>
        mergeAggregatedTrades(prev, prints, {
          aggregateMs: TRADES_AGGREGATE_MS,
          maxRows: 0,
        }),
      )
    }

    void (async () => {
      const nowMs = Date.now()
      const dayStartMs = resolveMoscowDayStartMs(nowMs)
      const chunks = splitTradesDayChunksNewestFirst(dayStartMs, nowMs)
      try {
        for (const chunk of chunks) {
          if (abort.signal.aborted) return
          const raw = await fetchAlorAlltrades(ticker, {
            fromSec: Math.floor(chunk.fromMs / 1000),
            toSec: Math.ceil(chunk.toMs / 1000),
            descending: true,
            signal: abort.signal,
          })
          if (abort.signal.aborted) return
          ingestPrints(raw)
          if (!seedReadyRef.current) {
            seedReadyRef.current = true
            flushWsBuffer()
          }
        }
      } catch (err) {
        if (abort.signal.aborted) return
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (abort.signal.aborted) return
        setLoading(false)
        if (!seedReadyRef.current) {
          seedReadyRef.current = true
          flushWsBuffer()
        }
      }
    })()

    const sub = subscribeAlorAlltrades(ticker).subscribe({
      next: (item) => {
        const print = mapAlorTradeToPrint(item)
        if (!print) return
        // Live: биржевой timestamp может отставать — для текущих сделок берём wall-clock
        if (item.existing !== true) {
          print.timeMs = Date.now()
        }
        enqueuePrint(print)
      },
      error: (err) => {
        if (abort.signal.aborted) return
        setLive(false)
        setError(err instanceof Error ? err.message : String(err))
      },
    })
    setLive(true)

    return () => {
      abort.abort()
      sub.unsubscribe()
      setLive(false)
      if (flushRafRef.current != null) {
        cancelAnimationFrame(flushRafRef.current)
        flushRafRef.current = null
      }
    }
  }, [symbol])

  return { rows, loading, error, live }
}
