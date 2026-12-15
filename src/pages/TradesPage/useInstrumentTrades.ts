import { useEffect, useRef, useState } from 'react'
import { getAlorRefreshToken } from '@/api/alor-client'
import {
  canTryAlorTradesTauri,
  subscribeAlorTradesTauri,
  waitAlorTradesTauriReady,
} from '@/api/shared-ws/alor-trades-tauri-bridge'
import {
  subscribeTradesTapeShared,
  waitTradesSharedReady,
} from '@/api/shared-ws/trades-shared-bridge'
import { isTauriShell } from '@/tauri/is-tauri-shell'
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
import {
  applyTapeUpsert,
  mapAlorTradeToPrint,
  splitTradesDayChunksNewestFirst,
} from '@/pages/TradesPage/trades-tape-helpers'

export {
  mapAlorTradeToPrint,
  splitTradesDayChunksNewestFirst,
  TRADES_DAY_FETCH_CHUNK_MS,
} from '@/pages/TradesPage/trades-tape-helpers'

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
 * История REST за сегодня (MSK) + live WS alltrades с агрегацией 200 мс.
 * Tauri → Rust hub; иначе SharedWorker; иначе tab-fallback.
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

    let cancelled = false
    let sharedUnsub: (() => void) | null = null
    let tabCleanup: (() => void) | null = null

    const startTabFallback = () => {
      if (cancelled) return
      const abort = new AbortController()
      setLoading(true)
      setError(null)
      setLive(false)
      setRows([])
      seenIdsRef.current = new Set()
      seedReadyRef.current = false
      wsBufferRef.current = []
      pendingWsRef.current = []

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

      tabCleanup = () => {
        abort.abort()
        sub.unsubscribe()
        setLive(false)
        if (flushRafRef.current != null) {
          cancelAnimationFrame(flushRafRef.current)
          flushRafRef.current = null
        }
      }
    }

    const handlers = {
      onSnapshot: (nextRows: AggregatedTradeRow[]) => {
        if (cancelled) return
        setRows(nextRows)
      },
      onUpsert: (upsert: AggregatedTradeRow[]) => {
        if (cancelled) return
        setRows((prev) => applyTapeUpsert(prev, upsert))
      },
      onStatus: (status: { loading: boolean; live: boolean; error: string | null }) => {
        if (cancelled) return
        setLoading(status.loading)
        setLive(status.live)
        setError(status.error)
      },
    }

    void (async () => {
      setLoading(true)

      if (isTauriShell() && canTryAlorTradesTauri()) {
        const tauriOk = await waitAlorTradesTauriReady()
        if (cancelled) return
        if (tauriOk) {
          const unsub = subscribeAlorTradesTauri(ticker, handlers)
          if (unsub) {
            sharedUnsub = unsub
            return
          }
        }
      }

      const ok = await waitTradesSharedReady()
      if (cancelled) return

      if (!ok) {
        startTabFallback()
        return
      }

      const unsub = subscribeTradesTapeShared(ticker, handlers)
      if (!unsub) {
        startTabFallback()
        return
      }
      sharedUnsub = unsub
    })()

    return () => {
      cancelled = true
      sharedUnsub?.()
      tabCleanup?.()
      if (flushRafRef.current != null) {
        cancelAnimationFrame(flushRafRef.current)
        flushRafRef.current = null
      }
    }
  }, [symbol])

  return { rows, loading, error, live }
}
