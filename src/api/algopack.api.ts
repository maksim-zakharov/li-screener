import { useCallback, useState } from 'react'
import { fetchOiHistoryByTicker, type OiHistoryPoint } from '@/api/oi-service'

/** Точка истории OI (контракт smartmoney algopack). */
export interface IAlgopackOiHistoryPoint {
  /** Unix-время в секундах */
  time: number
  /** Лонг физлиц */
  fizLong?: number
  /** Шорт физлиц */
  fizShort?: number
  /** Клиенты-физлица в лонге */
  fizLongClients?: number
  /** Клиенты-физлица в шорте */
  fizShortClients?: number
  /** Лонг юрлиц */
  yurLong?: number
  /** Шорт юрлиц */
  yurShort?: number
  /** Клиенты-юрлица в лонге */
  yurLongClients?: number
  /** Клиенты-юрлица в шорте */
  yurShortClients?: number
  /** @deprecated = fizLong */
  fiz?: number
  /** @deprecated = yurLong */
  yur?: number
  /** @deprecated = fizLong+yurLong */
  value: number
}

function mapOiPoint(p: OiHistoryPoint): IAlgopackOiHistoryPoint {
  return {
    time: p.time,
    fizLong: p.fizLong,
    fizShort: p.fizShort,
    yurLong: p.yurLong,
    yurShort: p.yurShort,
    fiz: p.fizLong,
    yur: p.yurLong,
    value: p.value,
  }
}

interface LazyTriggerResult {
  unwrap: () => Promise<IAlgopackOiHistoryPoint[]>
}

/**
 * Lazy OI history (как RTK useLazyGetOiHistoryQuery), через oi-service / Tauri.
 */
export function useLazyGetOiHistoryQuery(): [
  (args: { symbol: string; from?: number; till?: number }) => LazyTriggerResult,
  { isFetching: boolean; isError: boolean },
] {
  const [isFetching, setFetching] = useState(false)
  const [isError, setError] = useState(false)

  const trigger = useCallback((args: { symbol: string; from?: number; till?: number }) => {
    const unwrap = async () => {
      setFetching(true)
      setError(false)
      try {
        const points = await fetchOiHistoryByTicker(args.symbol)
        const from = args.from ?? 0
        const till = args.till ?? Number.POSITIVE_INFINITY
        return points
          .filter((p) => p.time >= from && p.time <= till)
          .map(mapOiPoint)
      } catch (err) {
        setError(true)
        throw err
      } finally {
        setFetching(false)
      }
    }
    return { unwrap }
  }, [])

  return [trigger, { isFetching, isError }]
}
