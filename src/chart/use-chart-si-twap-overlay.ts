import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { IChartingLibraryWidget } from '@/assets/charting_library'
import {
  ARB_SI_TWAP_SETTINGS_CHANGED_EVENT,
  loadArbSiTwapEnabled,
} from '@/arbitrages/arb-si-twap-settings'
import {
  buildArbSiTwapMarks,
  clearArbSiTwapMarks,
  detectArbSiTwapPatterns,
  extractArbSiTwapLegs,
  listMoscowDaysInRange,
  patternsToArbSiTwapHits,
  setArbSiTwapMarks,
  type ArbSiTwapHit,
  type ArbSiTwapTrade,
} from '@/chart/arb-si-twap'
import {
  fetchArbSiTwapArchiveDays,
  loadArbSiTwapArchiveDayTrades,
  loadArbSiTwapTodayTrades,
  moscowTodayDay,
  subscribeArbSiTwapLiveTrades,
} from '@/chart/arb-si-twap-load'
import type { MoexAlgoPattern } from '@/pages/ScalpingMoex/detection/moex-algo-detection'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Дебаунс пересчёта live TWAP, ms. */
const LIVE_DETECT_DEBOUNCE_MS = 400

/** Состояние оверлея TWAP SI. */
export interface ChartSiTwapOverlayState {
  /** Идёт загрузка */
  loading: boolean
  /** Текст статуса / ошибки */
  status: string | null
}

/**
 * Подгрузка TWAP SI на график арбитража: qscalp / Alor → сделки → детекция → marks.
 */
export function useChartSiTwapOverlay(
  widgetRef: MutableRefObject<IChartingLibraryWidget | null>,
  chartReadyVersion: number,
  symbol: string,
): ChartSiTwapOverlayState {
  const [enabled, setEnabled] = useState(() => loadArbSiTwapEnabled())
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const genRef = useRef(0)

  useEffect(() => {
    const onChanged = () => setEnabled(loadArbSiTwapEnabled())
    window.addEventListener(ARB_SI_TWAP_SETTINGS_CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(ARB_SI_TWAP_SETTINGS_CHANGED_EVENT, onChanged)
  }, [])

  useEffect(() => {
    const chartTicker = symbol.trim()
    const legs = extractArbSiTwapLegs(chartTicker)
    const canRun = isTauriShell() && enabled && legs.length > 0 && chartReadyVersion > 0
    const widget = widgetRef.current

    const refreshMarks = () => {
      try {
        widgetRef.current?.activeChart().refreshMarks()
      } catch {
        // ignore
      }
    }

    if (!canRun || !widget) {
      if (chartTicker) {
        clearArbSiTwapMarks(chartTicker)
        refreshMarks()
      }
      setLoading(false)
      setStatus(null)
      return
    }

    const gen = ++genRef.current
    const abort = new AbortController()
    let cancelled = false
    const today = moscowTodayDay()
    const tradesByLegDay = new Map<string, ArbSiTwapTrade[]>()
    const loadedDays = new Set<string>()
    const liveUnsubs: Array<() => void> = []
    let liveTimer: number | null = null
    let liveStarted = false
    let archiveDays = new Set<string>()

    const dayKey = (leg: string, day: string) => `${leg}|${day}`

    const rebuildMarks = () => {
      if (cancelled || gen !== genRef.current) {
        return
      }
      const hits: ArbSiTwapHit[] = []
      const patterns: { symbol: string; pattern: MoexAlgoPattern }[] = []
      const multi = legs.length > 1
      for (const [key, trades] of tradesByLegDay) {
        const leg = key.split('|')[0] ?? ''
        if (!leg) {
          continue
        }
        const detected = detectArbSiTwapPatterns(trades)
        const label = multi ? leg : ''
        for (const pattern of detected) {
          patterns.push({ symbol: label, pattern })
        }
        hits.push(...patternsToArbSiTwapHits(label, detected))
      }
      setArbSiTwapMarks(chartTicker, buildArbSiTwapMarks(hits, patterns))
      refreshMarks()
    }

    const scheduleLiveDetect = () => {
      if (liveTimer != null) {
        window.clearTimeout(liveTimer)
      }
      liveTimer = window.setTimeout(() => {
        liveTimer = null
        rebuildMarks()
      }, LIVE_DETECT_DEBOUNCE_MS)
    }

    const startLiveIfNeeded = () => {
      if (liveStarted || !loadedDays.has(today)) {
        return
      }
      liveStarted = true
      for (const leg of legs) {
        const live = subscribeArbSiTwapLiveTrades(leg, (trade) => {
          if (cancelled || gen !== genRef.current) {
            return
          }
          const key = dayKey(leg, today)
          const prev = tradesByLegDay.get(key) ?? []
          prev.push(trade)
          tradesByLegDay.set(key, prev)
          scheduleLiveDetect()
        })
        liveUnsubs.push(live.unsubscribe)
      }
    }

    const loadDays = async (days: readonly string[]) => {
      for (const day of days) {
        if (cancelled || abort.signal.aborted || gen !== genRef.current) {
          return
        }
        if (loadedDays.has(day)) {
          continue
        }
        loadedDays.add(day)
        for (const leg of legs) {
          if (cancelled || abort.signal.aborted || gen !== genRef.current) {
            return
          }
          try {
            let trades: ArbSiTwapTrade[] = []
            if (day === today) {
              trades = await loadArbSiTwapTodayTrades(leg, abort.signal)
            } else if (archiveDays.has(day)) {
              trades = await loadArbSiTwapArchiveDayTrades(leg, day, abort.signal)
            }
            tradesByLegDay.set(dayKey(leg, day), trades)
          } catch (err) {
            if (abort.signal.aborted || cancelled) {
              return
            }
            console.warn(`TWAP SI: не удалось загрузить ${leg} ${day}`, err)
            tradesByLegDay.set(dayKey(leg, day), [])
          }
        }
        rebuildMarks()
      }
      startLiveIfNeeded()
    }

    const resolveVisibleDays = (): string[] => {
      let from = 0
      let to = 0
      try {
        const range = widgetRef.current?.activeChart().getVisibleRange()
        if (range && range.from > 0 && range.to > 0) {
          from = range.from
          to = range.to
        }
      } catch {
        // ignore
      }
      if (!(from > 0) || !(to > 0)) {
        const nowSec = Math.floor(Date.now() / 1000)
        to = nowSec
        from = nowSec - 5 * 86_400
      }
      return listMoscowDaysInRange(from, to).slice().reverse()
    }

    const onRange = () => {
      void loadDays(resolveVisibleDays())
    }

    setLoading(true)
    setStatus('TWAP SI: загрузка…')

    void (async () => {
      try {
        archiveDays = await fetchArbSiTwapArchiveDays(abort.signal)
        if (cancelled || gen !== genRef.current) {
          return
        }
        await loadDays(resolveVisibleDays())
        if (cancelled || gen !== genRef.current) {
          return
        }
        setLoading(false)
        setStatus(null)
        try {
          widget.activeChart().onVisibleRangeChanged().subscribe(null, onRange)
        } catch {
          // ignore
        }
      } catch (err) {
        if (cancelled || abort.signal.aborted) {
          return
        }
        setLoading(false)
        setStatus(err instanceof Error ? err.message : String(err))
      }
    })()

    return () => {
      cancelled = true
      abort.abort()
      genRef.current += 1
      if (liveTimer != null) {
        window.clearTimeout(liveTimer)
      }
      for (const unsub of liveUnsubs) {
        try {
          unsub()
        } catch {
          // ignore
        }
      }
      try {
        widget.activeChart().onVisibleRangeChanged().unsubscribe(null, onRange)
      } catch {
        // ignore
      }
      clearArbSiTwapMarks(chartTicker)
      refreshMarks()
    }
  }, [widgetRef, chartReadyVersion, symbol, enabled])

  return { loading, status }
}
