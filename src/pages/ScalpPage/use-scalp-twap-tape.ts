import { useCallback, useEffect, useRef, useState } from 'react'
import { getAlorRefreshToken } from '@/api/alor-client'
import { subscribeAlorAlltrades } from '@/ClusterChart/cluster-chart-alor-data'
import {
  mapAlorAlltradeToClusterChartTrade,
  mergeClusterChartTrades,
} from '@/ClusterChart/cluster-chart-today'
import type { ClusterChartTrade } from '@/ClusterChart/cluster-chart-types'
import { ClusterTapeTwapDetector } from '@/ClusterChart/cluster-tape-twap-detect'
import type { AlorMoexAlltrade } from '@/ClusterChart/alor-moex-types'
import { fetchScalpTwapDayTrades } from '@/pages/ScalpPage/scalp-twap-day-trades'
import {
  filterScalpTwapTapeRows,
  type ScalpTwapChartFilters,
} from '@/pages/ScalpPage/scalp-twap-filters'
import { groupScalpTwapTableRows, type ScalpTwapTableGroup } from '@/pages/ScalpPage/scalp-twap-table'

/** Состояние ленты TWAP для виджета и overlay-окна. */
export interface ScalpTwapTapeState {
  /** Группы роботов */
  groups: ScalpTwapTableGroup[]
  /** Сообщение загрузки / ошибки */
  status: string
  /** Нет refresh token Alor */
  tokenMissing: boolean
  /** Текст пустой таблицы */
  emptyText: string
}

/**
 * Грузит сделки дня и live-ленту, считает роботов TWAP.
 */
export function useScalpTwapTape(
  symbol: string,
  filters: Pick<ScalpTwapChartFilters, 'minIntervalSec' | 'maxIntervalSec' | 'minVolumePerMin'>,
): ScalpTwapTapeState {
  const detectorRef = useRef(new ClusterTapeTwapDetector())
  const tradesRef = useRef<ClusterChartTrade[]>([])
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const [groups, setGroups] = useState<ScalpTwapTableGroup[]>([])
  const [status, setStatus] = useState('Подключение…')
  const tokenMissing = !getAlorRefreshToken()

  const bumpRows = useCallback(() => {
    detectorRef.current.sync(tradesRef.current)
    const rows = filterScalpTwapTapeRows(detectorRef.current.snapshotTapeRows(), filtersRef.current)
    setGroups(groupScalpTwapTableRows(rows))
  }, [])

  useEffect(() => {
    bumpRows()
  }, [bumpRows, filters.maxIntervalSec, filters.minIntervalSec, filters.minVolumePerMin])

  useEffect(() => {
    detectorRef.current.reset()
    tradesRef.current = []
    setGroups([])

    if (tokenMissing) {
      setStatus('Нужен токен Alor')
      return
    }

    setStatus('Загрузка дня…')
    const abort = new AbortController()
    let seedReady = false
    const wsBuffer: ClusterChartTrade[] = []
    let rafId = 0

    const scheduleBump = () => {
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        bumpRows()
      })
    }

    const applySeed = (trades: readonly ClusterChartTrade[]) => {
      tradesRef.current = mergeClusterChartTrades(trades, wsBuffer)
      scheduleBump()
    }

    const applyLiveTrade = (mapped: ClusterChartTrade) => {
      wsBuffer.push(mapped)
      tradesRef.current = mergeClusterChartTrades(tradesRef.current, [mapped])
      scheduleBump()
    }

    const tradesSub = subscribeAlorAlltrades(symbol).subscribe({
      next: (trade: AlorMoexAlltrade) => {
        const mapped = mapAlorAlltradeToClusterChartTrade(trade)
        if (!mapped) return
        if (!seedReady) {
          wsBuffer.push(mapped)
          return
        }
        applyLiveTrade(mapped)
      },
      error: () => {
        setStatus('Не удалось получить ленту')
      },
    })

    void fetchScalpTwapDayTrades(symbol, {
      signal: abort.signal,
      onChunk: (trades) => {
        if (abort.signal.aborted) return
        applySeed(trades)
        if (!seedReady) {
          seedReady = true
        }
      },
    })
      .then((seed) => {
        if (abort.signal.aborted) return
        seedReady = true
        applySeed(seed)
        setStatus('')
      })
      .catch(() => {
        if (!abort.signal.aborted) setStatus('Не удалось загрузить историю')
      })

    return () => {
      abort.abort()
      tradesSub.unsubscribe()
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [bumpRows, symbol, tokenMissing])

  const empty = groups.length === 0
  const emptyText = tokenMissing ? '' : status || (empty ? 'Нет TWAP' : '')

  return { groups, status, tokenMissing, emptyText }
}
