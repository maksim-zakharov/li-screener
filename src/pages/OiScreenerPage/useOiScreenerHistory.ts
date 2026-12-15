import { useCallback, useEffect, useState } from 'react'
import {
  fetchOiRecentByTicker,
  getOiServiceToken,
  type OiHistoryPoint,
} from '@/api/oi-service'
import {
  OI_SCREENER_CNY_SYMBOL,
  OI_SCREENER_SI_SYMBOL,
} from '@/pages/OiScreenerPage/oi-screener-config'

const POLL_MS = 60_000
const LOOKBACK_DAYS = 3

/** История по двум активам скринера. */
export interface OiScreenerHistoryState {
  /** SI history */
  si: OiHistoryPoint[]
  /** CNY history */
  cny: OiHistoryPoint[]
  /** Загрузка */
  loading: boolean
  /** Ошибка */
  error: string | null
  /** Нет токена AlgoPack */
  tokenMissing: boolean
  /** Ручной refresh */
  reload: () => void
}

/**
 * Грузит FUTOI SI/CNY за 3 дня, poll раз в минуту.
 */
export function useOiScreenerHistory(): OiScreenerHistoryState {
  const [si, setSi] = useState<OiHistoryPoint[]>([])
  const [cny, setCny] = useState<OiHistoryPoint[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tokenMissing, setTokenMissing] = useState(() => !getOiServiceToken())
  const [tick, setTick] = useState(0)

  const reload = useCallback(() => {
    setTick((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    const load = async (showLoading: boolean) => {
      const token = getOiServiceToken()
      if (!token) {
        if (!cancelled) {
          setTokenMissing(true)
          setSi([])
          setCny([])
          setError(null)
          setLoading(false)
        }
        return
      }
      if (showLoading) {
        setLoading(true)
      }
      setTokenMissing(false)
      setError(null)
      try {
        const [siNext, cnyNext] = await Promise.all([
          fetchOiRecentByTicker(OI_SCREENER_SI_SYMBOL, LOOKBACK_DAYS),
          fetchOiRecentByTicker(OI_SCREENER_CNY_SYMBOL, LOOKBACK_DAYS),
        ])
        if (cancelled) {
          return
        }
        setSi(siNext)
        setCny(cnyNext)
        setLoading(false)
      } catch (err) {
        if (cancelled) {
          return
        }
        console.warn('OiScreener FUTOI:', err)
        setError(err instanceof Error ? err.message : String(err))
        setLoading(false)
      }
    }

    void load(true)
    timer = setInterval(() => {
      void load(false)
    }, POLL_MS)

    return () => {
      cancelled = true
      if (timer) {
        clearInterval(timer)
      }
    }
  }, [tick])

  return { si, cny, loading, error, tokenMissing, reload }
}
