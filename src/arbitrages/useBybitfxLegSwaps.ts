import { useEffect, useMemo, useState } from 'react'
import {
  fetchBybitfxSymbolSwap,
  isBybitfxChartTicker,
  normalizeBybitfxTicker,
  type BybitFxSymbolSwap,
} from '@/api/bybitfx.api'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Интервал обновления свопов BybitFX. */
const POLL_MS = 60_000

/**
 * BybitFX-ноги тикера (канон `BYBITFX:…`).
 */
export function filterBybitfxLegCodes(codes: readonly string[]): string[] {
  if (!isTauriShell()) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const code of codes) {
    if (!isBybitfxChartTicker(code)) {
      continue
    }
    const key = normalizeBybitfxTicker(code)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(key)
  }
  return out
}

/**
 * Свопы на покупку/продажу по BybitFX-ногам.
 */
export function useBybitfxLegSwaps(codes: string[]): {
  /** code → своп */
  swapByCode: Record<string, BybitFxSymbolSwap | null>
  /** Есть BybitFX-нога */
  hasBybitfx: boolean
  loading: boolean
  error: string | null
} {
  const fxCodes = useMemo(() => filterBybitfxLegCodes(codes), [codes])
  const key = useMemo(() => fxCodes.join('|'), [fxCodes])
  const [swapByCode, setSwapByCode] = useState<Record<string, BybitFxSymbolSwap | null>>({})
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
              const swap = await fetchBybitfxSymbolSwap(code)
              return [code, swap] as const
            } catch (err) {
              console.warn(`BybitFX swap ${code}:`, err)
              return [code, null] as const
            }
          }),
        )
        if (cancelled) {
          return
        }
        const next: Record<string, BybitFxSymbolSwap | null> = {}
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
    hasBybitfx: fxCodes.length > 0,
    loading,
    error,
  }
}
