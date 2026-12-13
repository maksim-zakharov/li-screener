import { useEffect, useMemo, useState } from 'react'
import {
  fetchCtraderSymbolSwap,
  isFxproChartTicker,
  normalizeFxproTicker,
  type CtraderSymbolSwap,
} from '@/api/ctrader-fxpro'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Интервал обновления свопов FXPRO. */
const POLL_MS = 60_000

/**
 * FXPRO-ноги тикера (канон `FXPRO:…`).
 */
export function filterFxproLegCodes(codes: readonly string[]): string[] {
  if (!isTauriShell()) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const code of codes) {
    if (!isFxproChartTicker(code)) {
      continue
    }
    const key = normalizeFxproTicker(code)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(key)
  }
  return out
}

/**
 * Свопы на покупку/продажу по FXPRO-ногам (USD/лот/сутки).
 */
export function useFxproLegSwaps(codes: string[]): {
  /** code → своп */
  swapByCode: Record<string, CtraderSymbolSwap | null>
  /** Есть FXPRO-нога */
  hasFxpro: boolean
  loading: boolean
  error: string | null
} {
  const fxCodes = useMemo(() => filterFxproLegCodes(codes), [codes])
  const key = useMemo(() => fxCodes.join('|'), [fxCodes])
  const [swapByCode, setSwapByCode] = useState<Record<string, CtraderSymbolSwap | null>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (fxCodes.length === 0) {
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
          fxCodes.map(async (code) => {
            try {
              const swap = await fetchCtraderSymbolSwap(code)
              return [code, swap] as const
            } catch (err) {
              console.warn(`FXPRO swap ${code}:`, err)
              return [code, null] as const
            }
          }),
        )
        if (cancelled) {
          return
        }
        const next: Record<string, CtraderSymbolSwap | null> = {}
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
  }, [key])

  return {
    swapByCode,
    hasFxpro: fxCodes.length > 0,
    loading,
    error,
  }
}
