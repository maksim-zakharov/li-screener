import { useEffect, useMemo, useState } from 'react'
import {
  fetchMetatraderSymbolSwap,
  isMetatraderChartTicker,
  MT5_SETTINGS_CHANGED_EVENT,
  normalizeMetatraderTicker,
  type MetatraderSymbolSwap,
} from '@/api/metatrader.api'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Интервал обновления свопов MT5. */
const POLL_MS = 60_000

/**
 * MT5-ноги тикера (канон `ALFAFX:…` / `BCSFX:…`).
 */
export function filterMetatraderLegCodes(codes: readonly string[]): string[] {
  if (!isTauriShell()) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const code of codes) {
    if (!isMetatraderChartTicker(code)) {
      continue
    }
    const key = normalizeMetatraderTicker(code)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(key)
  }
  return out
}

/**
 * Свопы на покупку/продажу по MT5-ногам (валюта прибыли / лот / сутки).
 */
export function useMetatraderLegSwaps(codes: string[]): {
  /** code → своп */
  swapByCode: Record<string, MetatraderSymbolSwap | null>
  /** Есть MT5-нога */
  hasMetatrader: boolean
  loading: boolean
  error: string | null
} {
  const mtCodes = useMemo(() => filterMetatraderLegCodes(codes), [codes])
  const key = useMemo(() => mtCodes.join('|'), [mtCodes])
  const [sessionEpoch, setSessionEpoch] = useState(0)
  const [swapByCode, setSwapByCode] = useState<Record<string, MetatraderSymbolSwap | null>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onMt = () => setSessionEpoch((n) => n + 1)
    window.addEventListener(MT5_SETTINGS_CHANGED_EVENT, onMt)
    return () => window.removeEventListener(MT5_SETTINGS_CHANGED_EVENT, onMt)
  }, [])

  useEffect(() => {
    if (mtCodes.length === 0) {
      setSwapByCode({})
      setLoading(false)
      setError(null)
      return
    }

    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    const load = async (showLoading: boolean) => {
      if (showLoading) {
        setLoading(true)
      }
      setError(null)
      try {
        const entries = await Promise.all(
          mtCodes.map(async (code) => {
            try {
              const swap = await fetchMetatraderSymbolSwap(code)
              return [code, swap] as const
            } catch (err) {
              console.warn(`MetaTrader swap ${code}:`, err)
              return [code, null] as const
            }
          }),
        )
        if (cancelled) {
          return
        }
        const next: Record<string, MetatraderSymbolSwap | null> = {}
        for (const [code, swap] of entries) {
          next[code] = swap
        }
        setSwapByCode(next)
        setLoading(false)
      } catch (err) {
        if (cancelled) {
          return
        }
        setError(err instanceof Error ? err.message : String(err))
        setSwapByCode({})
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, sessionEpoch])

  return {
    swapByCode,
    hasMetatrader: mtCodes.length > 0,
    loading,
    error,
  }
}
