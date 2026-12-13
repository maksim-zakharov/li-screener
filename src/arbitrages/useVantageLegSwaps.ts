import { useEffect, useMemo, useState } from 'react'
import {
  fetchVantageSymbolSwap,
  isVantageChartTicker,
  normalizeVantageTicker,
  VANTAGE_SETTINGS_CHANGED_EVENT,
  type VantageSymbolSwap,
} from '@/api/vantage.api'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Интервал обновления свопов Vantage. */
const POLL_MS = 60_000

/**
 * Vantage-ноги тикера (канон `VANTAGE:…`).
 */
export function filterVantageLegCodes(codes: readonly string[]): string[] {
  if (!isTauriShell()) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const code of codes) {
    if (!isVantageChartTicker(code)) {
      continue
    }
    const key = normalizeVantageTicker(code)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(key)
  }
  return out
}

/**
 * Свопы на покупку/продажу по Vantage-ногам (USD/лот/сутки).
 */
export function useVantageLegSwaps(codes: string[]): {
  /** code → своп */
  swapByCode: Record<string, VantageSymbolSwap | null>
  /** Есть Vantage-нога */
  hasVantage: boolean
  loading: boolean
  error: string | null
} {
  const vantCodes = useMemo(() => filterVantageLegCodes(codes), [codes])
  const key = useMemo(() => vantCodes.join('|'), [vantCodes])
  const [sessionEpoch, setSessionEpoch] = useState(0)
  const [swapByCode, setSwapByCode] = useState<Record<string, VantageSymbolSwap | null>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onChange = () => setSessionEpoch((n) => n + 1)
    window.addEventListener(VANTAGE_SETTINGS_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(VANTAGE_SETTINGS_CHANGED_EVENT, onChange)
  }, [])

  useEffect(() => {
    if (vantCodes.length === 0) {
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
          vantCodes.map(async (code) => {
            try {
              const swap = await fetchVantageSymbolSwap(code)
              return [code, swap] as const
            } catch (err) {
              console.warn(`Vantage swap ${code}:`, err)
              return [code, null] as const
            }
          }),
        )
        if (cancelled) {
          return
        }
        const next: Record<string, VantageSymbolSwap | null> = {}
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
    hasVantage: vantCodes.length > 0,
    loading,
    error,
  }
}
