import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@max89701/react-bybit-uikit/button'
import { DatePicker } from '@max89701/react-bybit-uikit/DatePicker'
import { Label } from '@max89701/react-bybit-uikit/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@max89701/react-bybit-uikit/select'
import { Tabs, TabsList, TabsTrigger } from '@max89701/react-bybit-uikit/tabs';


import { cn } from '@/lib/utils'
import { CLUSTER_TAB_SYMBOLS, resolveClusterTabSymbol } from '@/pages/cluster-tab-symbols'
import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types'
import {
  fetchAlorAlltrades,
  subscribeAlorAlltrades,
} from '@/ClusterChart/cluster-chart-alor-data'
import {
  fetchMoexSecurityMinstep,
  getSecurity,
} from '@/ClusterChart/cluster-chart-moex-meta'
import { parseMoexPnlScaleFromSecurity } from '@/ClusterChart/cluster-chart-pnl-scale'
import type { ClusterChartPnlScale } from '@/ClusterChart/cluster-chart-position'
import {
  ensureReplayApiBaseUrl,
  fetchReplayDayStats,
  fetchReplayDays,
  fetchReplayDetections,
  fetchReplayEventsPages,
  fetchReplaySymbols,
  type ReplayDayAvailability,
  type ReplaySymbolInfo,
} from '@/pages/BacktestingReplayPage/replay-api'
import { usesMoexTapeIceDetection } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-tape-ice-detection'
import {
  mapReplayTradeToScalping,
  replayEventTimeMs,
} from '@/pages/BacktestingReplayPage/replay-map'
import {
  formatReplayDayString,
  parseReplayDayString,
  resolveReplayLoadWindow,
} from '@/pages/BacktestingReplayPage/replay-coverage'
import { useChartOverlayQuickHideStore } from '@/ClusterChart/deps/components/chart-overlay-quick-hide'
import {
  getChartTwapTickerSetting,
  useChartTwapSettingsStore,
} from '@/ClusterChart/deps/components/chart-twap-settings'
import { filterSizesForChartTicker } from '@/ClusterChart/deps/components/useChartLargeTradeMarks'
import { serverTwapsStore } from '@/ClusterChart/server-twaps.store'
import { chartTickerSupportsTwap } from '@/ClusterChart/deps/components/chart-twap-match'
import {
  buildClusterChartColumns,
  clampClusterChartOiH,
  clampClusterChartTwapLanes,
  clampClusterChartVolumeH,
  CLUSTER_CHART_BUCKET_MS,
  CLUSTER_CHART_COL_WIDTH,
  CLUSTER_CHART_OI_H,
  CLUSTER_CHART_TWAP_LANES_DEFAULT,
  CLUSTER_CHART_VOLUME_H,
  formatClusterChartTfLabel,
  normalizeClusterChartBucketMs,
  resolveClusterChartMaxColumns,
  type ClusterChartColumn,
} from '@/ClusterChart/cluster-chart-build'
import {
  mergeScalpingOrderbookTradeClusters,
  type ScalpingOrderbookQtyFormat,
} from '@/ClusterChart/deps/Scalping/scalping-orderbook-draw'
import type { ScalpingOrderbookTradeCluster } from '@/ClusterChart/deps/Scalping/scalping-orderbook-types'
import {
  normalizeClusterChartTapeAggregateMs,
  normalizeClusterChartTapeHideFiltered,
  normalizeClusterChartTapeMinVolumeInput,
  normalizeClusterChartTapeQtyFormat,
  readClusterChartTapeAggregateMs,
  readClusterChartTapeHideFiltered,
  readClusterChartTapeMinVolumeInput,
  readClusterChartTapeQtyFormat,
  writeClusterChartTapeAggregateMs,
  writeClusterChartTapeHideFiltered,
  writeClusterChartTapeMinVolumeInput,
  writeClusterChartTapeQtyFormat,
} from '@/ClusterChart/cluster-chart-tape-settings'
import {
  scalpingVisualLevelsApi,
  useScalpingVisualLevelPrices,
} from '@/ClusterChart/deps/stores/scalping-visual-levels/scalping-visual-levels.store'
import { ClusterChartCanvas } from '@/ClusterChart/ClusterChartCanvas'
import {
  readClusterChartVolumeColorMode,
  writeClusterChartVolumeColorMode,
} from '@/ClusterChart/cluster-chart-volume-settings'
import {
  parseClusterChartIceMinVolumeFilter,
  readClusterChartIceMinVolumeFilterForSymbol,
  readClusterChartMarketIceMinVolumeFilterForSymbol,
  writeClusterChartIceMinVolumeFilterForSymbol,
  writeClusterChartMarketIceMinVolumeFilterForSymbol,
} from '@/ClusterChart/cluster-chart-ice-min-volume-filter'
import { mergeClusterChartTradeAndIceMarkers } from '@/ClusterChart/cluster-chart-market-ice'
import {
  parseClusterChartTwapMaxIntervalSec,
  parseClusterChartTwapMinIntervalSec,
  parseClusterChartTwapMinVolumePerMin,
  readClusterChartTwapMaxIntervalSecForSymbol,
  readClusterChartTwapMinIntervalSecForSymbol,
  readClusterChartTwapMinVolumePerMinForSymbol,
  writeClusterChartTwapMaxIntervalSecForSymbol,
  writeClusterChartTwapMinIntervalSecForSymbol,
  writeClusterChartTwapMinVolumePerMinForSymbol,
} from '@/ClusterChart/cluster-chart-twap-filter'
import { useClusterChartTwapAndPosition } from '@/ClusterChart/use-cluster-chart-twap-position'
import {
  readClusterChartMinVolumeFilterForSymbol,
  writeClusterChartMinVolumeFilterForSymbol,
} from '@/ClusterChart/cluster-chart-min-volume-filter'
import {
  clampClusterChartTapeW,
  CLUSTER_CHART_MIN_ROW_H,
  CLUSTER_CHART_TAPE_W,
  inferClusterChartTick,
  roundClusterChartPriceToTick,
} from '@/ClusterChart/cluster-chart-draw'
import {
  buildClusterChartLargeTradeMarkers,
  buildClusterChartLargeTradeZones,
  buildClusterChartSizeHitsFromTrades,
  mergeClusterChartSizeHits,
  resolveClusterChartLargeTradeInterest,
  resolveClusterChartLargeTradesEnabled,
} from '@/ClusterChart/cluster-chart-large-trades'
import type { ClusterChartTrade } from '@/ClusterChart/cluster-chart-types'
import {
  CLUSTER_CHART_TODAY_DAY,
  isClusterChartTodayDay,
  mapAlorAlltradeToClusterChartTrade,
  mergeClusterChartCoverage,
  mergeClusterChartTrades,
  resolveClusterChartChunkCoverageAfterFetch,
  resolveClusterChartDayMaxScroll,
  resolveClusterChartCoverageGaps,
  resolveClusterChartFetchChunkMs,
  resolveClusterChartTodayNeededWindow,
  resolveMoscowDayStartMs,
  splitClusterChartCoverageNewestFirst,
  type ClusterChartLoadedCoverage,
} from '@/ClusterChart/cluster-chart-today'
import {
  collectClusterChartIcebergLevelsFromDetections,
  ClusterChartTapeIceSession,
  filterClusterChartIcebergLevels,
  mapClusterChartIcebergLevelsToMarks,
  useClusterChartIcebergLevels,
  type ClusterChartIcebergLevel,
} from '@/ClusterChart/use-cluster-chart-icebergs'
import { getAlorRefreshToken } from '@/api/alor-client'

/** localStorage: ширина ленты принтов, px. */
const CLUSTER_CHART_TAPE_W_KEY = 'cluster-chart-tape-w'

/** localStorage: число дорожек TWAP. */
const CLUSTER_CHART_TWAP_LANES_KEY = 'cluster-chart-twap-lanes'

/** localStorage: высота панели Vol, px. */
const CLUSTER_CHART_VOLUME_H_KEY = 'cluster-chart-volume-h'

/** localStorage: высота панели OI, px. */
const CLUSTER_CHART_OI_H_KEY = 'cluster-chart-oi-h'

/** localStorage: лента принтов вкл/выкл. */
const CLUSTER_CHART_TAPE_ENABLED_KEY = 'cluster-chart-tape-enabled'

/** localStorage: док позиций вкл/выкл. */
const CLUSTER_CHART_POSITIONS_ENABLED_KEY = 'cluster-chart-positions-enabled'

/** localStorage: таймлайн (тайминг) вкл/выкл. */
const CLUSTER_CHART_TIMING_ENABLED_KEY = 'cluster-chart-timing-enabled'

/** localStorage: подсветка айсбергов вкл/выкл. */
const CLUSTER_CHART_ICES_ENABLED_KEY = 'cluster-chart-ices-enabled'

/** localStorage: айс по рынку вкл/выкл. */
const CLUSTER_CHART_MARKET_ICES_ENABLED_KEY = 'cluster-chart-market-ices-enabled'

/**
 * Читает сохранённую ширину ленты.
 */
function readClusterChartTapeW(): number {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_TAPE_W_KEY)
    if (raw == null) return CLUSTER_CHART_TAPE_W
    const n = Number(raw)
    return Number.isFinite(n) ? clampClusterChartTapeW(n, 2000) : CLUSTER_CHART_TAPE_W
  } catch {
    return CLUSTER_CHART_TAPE_W
  }
}

/**
 * Читает число дорожек TWAP (1–10, по умолчанию 3).
 */
function readClusterChartTwapLanes(): number {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_TWAP_LANES_KEY)
    if (raw == null) return CLUSTER_CHART_TWAP_LANES_DEFAULT
    const n = Number(raw)
    return Number.isFinite(n) ? clampClusterChartTwapLanes(n) : CLUSTER_CHART_TWAP_LANES_DEFAULT
  } catch {
    return CLUSTER_CHART_TWAP_LANES_DEFAULT
  }
}

/**
 * Читает высоту панели Vol.
 */
function readClusterChartVolumeH(): number {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_VOLUME_H_KEY)
    if (raw == null) return CLUSTER_CHART_VOLUME_H
    const n = Number(raw)
    return Number.isFinite(n) ? clampClusterChartVolumeH(n) : CLUSTER_CHART_VOLUME_H
  } catch {
    return CLUSTER_CHART_VOLUME_H
  }
}

/**
 * Читает высоту панели OI.
 */
function readClusterChartOiH(): number {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_OI_H_KEY)
    if (raw == null) return CLUSTER_CHART_OI_H
    const n = Number(raw)
    return Number.isFinite(n) ? clampClusterChartOiH(n) : CLUSTER_CHART_OI_H
  } catch {
    return CLUSTER_CHART_OI_H
  }
}

/**
 * Читает флаг «лента принтов включена» (по умолчанию false).
 */
function readClusterChartTapeEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_TAPE_ENABLED_KEY)
    if (raw == null) return false
    return raw !== '0' && raw !== 'false'
  } catch {
    return false
  }
}

/**
 * Читает флаг «позиции» (по умолчанию false).
 */
function readClusterChartPositionsEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_POSITIONS_ENABLED_KEY)
    if (raw == null) return false
    return raw === '1' || raw === 'true'
  } catch {
    return false
  }
}

/**
 * Читает флаг «тайминг» (по умолчанию false).
 */
function readClusterChartTimingEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_TIMING_ENABLED_KEY)
    if (raw == null) return false
    return raw === '1' || raw === 'true'
  } catch {
    return false
  }
}

/**
 * Читает флаг «отображать айсы» (по умолчанию false).
 */
function readClusterChartIcesEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_ICES_ENABLED_KEY)
    if (raw == null) return false
    return raw === '1' || raw === 'true'
  } catch {
    return false
  }
}

/**
 * Читает флаг «айс по рынку» (по умолчанию false).
 */
function readClusterChartMarketIcesEnabled(): boolean {
  try {
    const raw = localStorage.getItem(CLUSTER_CHART_MARKET_ICES_ENABLED_KEY)
    if (raw == null) return false
    return raw === '1' || raw === 'true'
  } catch {
    return false
  }
}

export interface ClusterChartTestPageProps {
  /**
   * Встройка в «Кластера»: вкладки пресета + календарь (без отдельного Select всех тикеров).
   */
  embeddedInClusters?: boolean
  /** Ячейка сетки: компактный UI, без записи в URL */
  gridCell?: boolean
  /** Тикер ячейки сетки */
  cellSymbol?: string
  /** Смена тикера ячейки */
  onCellSymbolChange?: (symbol: string) => void
  /** Общий день сетки (календарь на странице «Кластера») */
  sharedDay?: string
}

/**
 * Кластер-график (Tauri): сегодня — Alor, прошлые дни — локальный qscalp Replay API.
 */
export const ClusterChartTestPage: React.FC<ClusterChartTestPageProps> = ({
  embeddedInClusters = false,
  gridCell = false,
  cellSymbol,
  onCellSymbolChange,
  sharedDay,
}) => {
  const hasAlorToken = Boolean(getAlorRefreshToken())
  const [searchParams, setSearchParams] = useSearchParams()
  const [symbols, setSymbols] = useState<ReplaySymbolInfo[]>([])
  const [days, setDays] = useState<ReplayDayAvailability[]>([])
  const [symbol, setSymbol] = useState(() => {
    if (cellSymbol) {
      return embeddedInClusters || gridCell ? resolveClusterTabSymbol(cellSymbol) : cellSymbol
    }
    const fromQuery = searchParams.get('symbol')?.trim()
    if (embeddedInClusters) return resolveClusterTabSymbol(fromQuery)
    if (fromQuery) return fromQuery
    return 'CNYRUB_TOM'
  })
  const [day, setDay] = useState(() => {
    if (sharedDay?.trim()) return sharedDay.trim()
    if (gridCell) return CLUSTER_CHART_TODAY_DAY
    return searchParams.get('day')?.trim() ?? CLUSTER_CHART_TODAY_DAY
  })
  const [bucketMs, setBucketMs] = useState(
    normalizeClusterChartBucketMs(Number(searchParams.get('tf') || CLUSTER_CHART_BUCKET_MS)),
  )
  const [loadingMeta, setLoadingMeta] = useState(false)
  const [loadingDays, setLoadingDays] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [trades, setTrades] = useState<ClusterChartTrade[]>([])
  const tradesRef = useRef(trades)
  tradesRef.current = trades
  const [priceTick, setPriceTick] = useState<number | null>(null)
  const [pnlScale, setPnlScale] = useState<ClusterChartPnlScale | null>(null)
  const [centerPrice, setCenterPrice] = useState<number | null>(null)
  const [scrollFromEnd, setScrollFromEnd] = useState(0)
  const [colWidth, setColWidth] = useState(CLUSTER_CHART_COL_WIDTH)
  const [priceRowH, setPriceRowH] = useState(CLUSTER_CHART_MIN_ROW_H)
  const [minVolumeFilterInput, setMinVolumeFilterInput] = useState(() =>
    readClusterChartMinVolumeFilterForSymbol(symbol),
  )
  const minVolumeFilter = useMemo(() => {
    const n = Number(minVolumeFilterInput.replace(',', '.'))
    return Number.isFinite(n) && n > 0 ? n : 0
  }, [minVolumeFilterInput])
  const [twapMinVolumePerMinInput, setTwapMinVolumePerMinInput] = useState(() =>
    readClusterChartTwapMinVolumePerMinForSymbol(symbol),
  )
  const twapMinVolumePerMin = useMemo(
    () => parseClusterChartTwapMinVolumePerMin(twapMinVolumePerMinInput),
    [twapMinVolumePerMinInput],
  )
  const [twapMinIntervalSecInput, setTwapMinIntervalSecInput] = useState(() =>
    readClusterChartTwapMinIntervalSecForSymbol(symbol),
  )
  const twapMinIntervalSec = useMemo(
    () => parseClusterChartTwapMinIntervalSec(twapMinIntervalSecInput),
    [twapMinIntervalSecInput],
  )
  const [twapMaxIntervalSecInput, setTwapMaxIntervalSecInput] = useState(() =>
    readClusterChartTwapMaxIntervalSecForSymbol(symbol),
  )
  const twapMaxIntervalSec = useMemo(
    () => parseClusterChartTwapMaxIntervalSec(twapMaxIntervalSecInput),
    [twapMaxIntervalSecInput],
  )
  const [tradeCount, setTradeCount] = useState(0)
  const [visibleColumnCount, setVisibleColumnCount] = useState(24)
  const [wsLive, setWsLive] = useState(false)
  const [tapeClusters, setTapeClusters] = useState<ScalpingOrderbookTradeCluster[]>([])
  const [tapeW, setTapeW] = useState(readClusterChartTapeW)
  const [twapLanes, setTwapLanes] = useState(readClusterChartTwapLanes)
  const [volumePanelH, setVolumePanelH] = useState(readClusterChartVolumeH)
  const [volumeColorMode, setVolumeColorMode] = useState(readClusterChartVolumeColorMode)
  const [oiPanelH, setOiPanelH] = useState(readClusterChartOiH)
  const [tapeEnabled, setTapeEnabled] = useState(readClusterChartTapeEnabled)
  const [tapeAggregateMs, setTapeAggregateMs] = useState(readClusterChartTapeAggregateMs)
  const tapeAggregateMsRef = useRef(tapeAggregateMs)
  tapeAggregateMsRef.current = tapeAggregateMs
  const [tapeQtyFormat, setTapeQtyFormat] = useState(readClusterChartTapeQtyFormat)
  const [tapeMinVolumeFilterInput, setTapeMinVolumeFilterInput] = useState(
    readClusterChartTapeMinVolumeInput,
  )
  const tapeMinVolumeFilter = useMemo(() => {
    const n = Number(tapeMinVolumeFilterInput.replace(',', '.'))
    return Number.isFinite(n) && n > 0 ? n : 0
  }, [tapeMinVolumeFilterInput])
  const [tapeHideFilteredTicks, setTapeHideFilteredTicks] = useState(
    readClusterChartTapeHideFiltered,
  )
  const [positionsEnabled, setPositionsEnabled] = useState(readClusterChartPositionsEnabled)
  const [timingEnabled, setTimingEnabled] = useState(readClusterChartTimingEnabled)
  const [icesEnabled, setIcesEnabled] = useState(readClusterChartIcesEnabled)
  const [iceMinVolumeFilterInput, setIceMinVolumeFilterInput] = useState(() =>
    readClusterChartIceMinVolumeFilterForSymbol(symbol),
  )
  const iceMinVolumeFilter = useMemo(
    () => parseClusterChartIceMinVolumeFilter(iceMinVolumeFilterInput),
    [iceMinVolumeFilterInput],
  )
  const [marketIcesEnabled, setMarketIcesEnabled] = useState(readClusterChartMarketIcesEnabled)
  const [marketIceMinVolumeFilterInput, setMarketIceMinVolumeFilterInput] = useState(() =>
    readClusterChartMarketIceMinVolumeFilterForSymbol(symbol),
  )
  const marketIceMinVolumeFilter = useMemo(
    () => parseClusterChartIceMinVolumeFilter(marketIceMinVolumeFilterInput),
    [marketIceMinVolumeFilterInput],
  )
  const [storedIcebergLevels, setStoredIcebergLevels] = useState<
    readonly ClusterChartIcebergLevel[]
  >([])
  const abortRef = useRef<AbortController | null>(null)
  const loadGenRef = useRef(0)
  const coverageRef = useRef<ClusterChartLoadedCoverage | null>(null)
  const todayFetchInFlightRef = useRef(false)
  const todayQueueRef = useRef(false)
  const todaySeedReadyRef = useRef(false)
  const wsBufferRef = useRef<ClusterChartTrade[]>([])
  const wsFlushRafRef = useRef<number | null>(null)
  const columnsRef = useRef<ClusterChartColumn[]>([])
  const bucketMsRef = useRef(bucketMs)
  bucketMsRef.current = bucketMs

  const isToday = isClusterChartTodayDay(day)
  const visualLevelPrices = useScalpingVisualLevelPrices(symbol)
  const twapByTicker = useChartTwapSettingsStore((s) => s.byTicker)
  const patchTwapSetting = useChartTwapSettingsStore((s) => s.patchTwapSetting)
  const quickHideByTicker = useChartOverlayQuickHideStore((s) => s.byTicker)
  const twapSetting = useMemo(
    () => (symbol ? getChartTwapTickerSetting(twapByTicker, symbol) : null),
    [twapByTicker, symbol],
  )

  const syncQuery = useCallback(
    (patch: { symbol?: string; day?: string; tf?: number }) => {
      if (gridCell) return
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (patch.symbol != null) next.set('symbol', patch.symbol)
          if (patch.day != null) next.set('day', patch.day)
          if (patch.tf != null) next.set('tf', String(patch.tf))
          return next
        },
        { replace: true },
      )
    },
    [gridCell, setSearchParams],
  )

  const onMinVolumeFilterInputChange = useCallback(
    (value: string) => {
      setMinVolumeFilterInput(value)
      writeClusterChartMinVolumeFilterForSymbol(symbol, value)
    },
    [symbol],
  )

  const onTwapMinVolumePerMinInputChange = useCallback(
    (value: string) => {
      setTwapMinVolumePerMinInput(value)
      writeClusterChartTwapMinVolumePerMinForSymbol(symbol, value)
    },
    [symbol],
  )

  const onTwapMinIntervalSecInputChange = useCallback(
    (value: string) => {
      setTwapMinIntervalSecInput(value)
      writeClusterChartTwapMinIntervalSecForSymbol(symbol, value)
    },
    [symbol],
  )

  const onTwapMaxIntervalSecInputChange = useCallback(
    (value: string) => {
      setTwapMaxIntervalSecInput(value)
      writeClusterChartTwapMaxIntervalSecForSymbol(symbol, value)
    },
    [symbol],
  )

  const onIceMinVolumeFilterInputChange = useCallback(
    (value: string) => {
      setIceMinVolumeFilterInput(value)
      writeClusterChartIceMinVolumeFilterForSymbol(symbol, value)
    },
    [symbol],
  )

  const onMarketIceMinVolumeFilterInputChange = useCallback(
    (value: string) => {
      setMarketIceMinVolumeFilterInput(value)
      writeClusterChartMarketIceMinVolumeFilterForSymbol(symbol, value)
    },
    [symbol],
  )

  const onTapeWChange = useCallback((next: number) => {
    const clamped = clampClusterChartTapeW(next, 2000)
    setTapeW(clamped)
    try {
      localStorage.setItem(CLUSTER_CHART_TAPE_W_KEY, String(clamped))
    } catch {
      // ignore
    }
  }, [])

  const onTapeEnabledChange = useCallback((enabled: boolean) => {
    setTapeEnabled(enabled)
    try {
      localStorage.setItem(CLUSTER_CHART_TAPE_ENABLED_KEY, enabled ? '1' : '0')
    } catch {
      // ignore
    }
  }, [])

  const onPositionsEnabledChange = useCallback((enabled: boolean) => {
    setPositionsEnabled(enabled)
    try {
      localStorage.setItem(CLUSTER_CHART_POSITIONS_ENABLED_KEY, enabled ? '1' : '0')
    } catch {
      // ignore
    }
  }, [])

  const onTimingEnabledChange = useCallback((enabled: boolean) => {
    setTimingEnabled(enabled)
    try {
      localStorage.setItem(CLUSTER_CHART_TIMING_ENABLED_KEY, enabled ? '1' : '0')
    } catch {
      // ignore
    }
  }, [])

  const onIcesEnabledChange = useCallback((enabled: boolean) => {
    setIcesEnabled(enabled)
    try {
      localStorage.setItem(CLUSTER_CHART_ICES_ENABLED_KEY, enabled ? '1' : '0')
    } catch {
      // ignore
    }
  }, [])

  const onMarketIcesEnabledChange = useCallback((enabled: boolean) => {
    setMarketIcesEnabled(enabled)
    try {
      localStorage.setItem(CLUSTER_CHART_MARKET_ICES_ENABLED_KEY, enabled ? '1' : '0')
    } catch {
      // ignore
    }
  }, [])

  const onTapeAggregateMsChange = useCallback((ms: number) => {
    const next = normalizeClusterChartTapeAggregateMs(ms)
    setTapeAggregateMs(next)
    writeClusterChartTapeAggregateMs(next)
  }, [])

  const onTapeQtyFormatChange = useCallback((fmt: ScalpingOrderbookQtyFormat) => {
    const next = normalizeClusterChartTapeQtyFormat(fmt)
    setTapeQtyFormat(next)
    writeClusterChartTapeQtyFormat(next)
  }, [])

  const onTapeMinVolumeFilterInputChange = useCallback((value: string) => {
    const next = normalizeClusterChartTapeMinVolumeInput(value)
    setTapeMinVolumeFilterInput(next)
    writeClusterChartTapeMinVolumeInput(next)
  }, [])

  const onTapeHideFilteredTicksChange = useCallback((hide: boolean) => {
    const next = normalizeClusterChartTapeHideFiltered(hide)
    setTapeHideFilteredTicks(next)
    writeClusterChartTapeHideFiltered(next)
  }, [])

  const onLargeTradesToggle = useCallback(
    (enabled: boolean) => {
      if (!symbol) return
      patchTwapSetting(symbol, { showLargeTrades: enabled })
    },
    [symbol, patchTwapSetting],
  )

  // Календарь архива (день → потом тикеры).
  useEffect(() => {
    let cancelled = false
    setLoadingDays(true)
    void ensureReplayApiBaseUrl()
      .then(() => fetchReplayDays())
      .then((list) => {
        if (cancelled) return
        const sorted = [...list].sort((a, b) => b.day.localeCompare(a.day))
        setDays(sorted)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoadingDays(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Тикеры за день; для «сегодня» — последний день архива (пул селекта).
  useEffect(() => {
    if (embeddedInClusters) return
    let cancelled = false
    const archiveDay = isClusterChartTodayDay(day) ? days[0]?.day : day
    if (!archiveDay) {
      if (!isClusterChartTodayDay(day)) setSymbols([])
      return
    }
    setLoadingMeta(true)
    void ensureReplayApiBaseUrl()
      .then(() => fetchReplaySymbols({ counts: false, day: archiveDay }))
      .then((list) => {
        if (cancelled) return
        const sorted = [...list].sort((a, b) => a.symbol.localeCompare(b.symbol))
        setSymbols(sorted)
        setSymbol((prev) => {
          if (prev && sorted.some((item) => item.symbol === prev)) return prev
          return (
            sorted.find((item) => item.symbol === 'CNYRUB_TOM')?.symbol ??
            sorted[0]?.symbol ??
            prev
          )
        })
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoadingMeta(false)
      })
    return () => {
      cancelled = true
    }
  }, [day, days, embeddedInClusters])

  useEffect(() => {
    let cancelled = false
    setPriceTick(null)
    setPnlScale(null)
    const ticker = symbol.trim()
    if (!ticker) return

    const scaleFromMinstep = (minstep: number | null): ClusterChartPnlScale | null => {
      if (minstep == null || !(minstep > 0)) return null
      if (minstep >= 0.1) return { priceStep: minstep, stepPrice: minstep }
      return null
    }

    const applyScale = (scale: ClusterChartPnlScale | null, minstepFallback: number | null) => {
      if (cancelled) return
      const resolved = scale ?? scaleFromMinstep(minstepFallback)
      setPnlScale(resolved)
      setPriceTick(resolved?.priceStep ?? minstepFallback)
    }

    void getSecurity(ticker)
      .then((row: unknown) => {
        const raw =
          Array.isArray(row) && row.length > 0
            ? (row[0] as Record<string, unknown>)
            : typeof row === 'object' && row != null
              ? (row as Record<string, unknown>)
              : null
        const scale = parseMoexPnlScaleFromSecurity(raw)
        if (scale) {
          applyScale(scale, scale.priceStep)
          return
        }
        return fetchMoexSecurityMinstep(ticker).then((minstep) => {
          applyScale(null, minstep)
        })
      })
      .catch(() =>
        fetchMoexSecurityMinstep(ticker).then((minstep) => {
          applyScale(null, minstep)
        }),
      )

    return () => {
      cancelled = true
    }
  }, [symbol])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  const tick = useMemo(() => {
    if (priceTick != null && priceTick > 0) return priceTick
    if (!trades.length) return 1
    return inferClusterChartTick(trades.map((t) => t.price))
  }, [priceTick, trades])

  const onToggleVisualLevel = useCallback(
    (price: number) => {
      if (!symbol || !(price > 0)) return
      const eps = tick > 0 ? tick / 2 : 1e-9
      const rounded = roundClusterChartPriceToTick(price, tick > 0 ? tick : 1)
      scalpingVisualLevelsApi.toggleLevel(symbol, rounded, eps)
    },
    [symbol, tick],
  )

  const columns = useMemo(() => {
    if (!trades.length || !(tick > 0)) return []
    const built = buildClusterChartColumns(trades, {
      tick,
      bucketMs,
      maxColumns: resolveClusterChartMaxColumns(bucketMs),
    })
    columnsRef.current = built
    return built
  }, [trades, bucketMs, tick])

  useEffect(() => {
    if (!isToday) return
    const max = resolveClusterChartDayMaxScroll(bucketMs, visibleColumnCount)
    setScrollFromEnd((prev) => Math.min(prev, max))
  }, [isToday, bucketMs, visibleColumnCount])

  const positionDayBounds = useMemo(() => {
    if (isToday) {
      const start = resolveMoscowDayStartMs(Date.now())
      return { fromMs: start, toMs: Date.now() + 60_000 }
    }
    const parsed = parseReplayDayString(day)
    if (!parsed) return { fromMs: 0, toMs: 0 }
    const fromMs = parsed.getTime()
    return { fromMs, toMs: fromMs + 24 * 60 * 60 * 1000 }
  }, [isToday, day])

  const bookIcebergLevelsRaw = useClusterChartIcebergLevels({
    symbol,
    enabled: isToday && icesEnabled && !usesMoexTapeIceDetection(symbol),
  })

  const bookIcebergLevels = useMemo(() => {
    if (!icesEnabled || usesMoexTapeIceDetection(symbol)) return []
    if (isToday) {
      return filterClusterChartIcebergLevels(bookIcebergLevelsRaw, iceMinVolumeFilter)
    }
    return filterClusterChartIcebergLevels(storedIcebergLevels, iceMinVolumeFilter)
  }, [
    isToday,
    icesEnabled,
    symbol,
    bookIcebergLevelsRaw,
    storedIcebergLevels,
    iceMinVolumeFilter,
  ])

  const tapeIceSessionRef = useRef(new ClusterChartTapeIceSession())

  const tapeIcebergLevels = useMemo(() => {
    if (!icesEnabled || !usesMoexTapeIceDetection(symbol) || !trades.length) {
      tapeIceSessionRef.current.reset()
      return []
    }
    tapeIceSessionRef.current.sync(symbol, trades)
    return filterClusterChartIcebergLevels(tapeIceSessionRef.current.levels(), iceMinVolumeFilter)
  }, [icesEnabled, symbol, trades, iceMinVolumeFilter])

  useEffect(() => {
    if (isToday || !symbol || !day || usesMoexTapeIceDetection(symbol)) {
      setStoredIcebergLevels([])
      return
    }
    let cancelled = false
    const ac = new AbortController()
    void ensureReplayApiBaseUrl()
      .then(() => fetchReplayDetections({ symbol, day, kind: 'ice', signal: ac.signal }))
      .then((rows) => {
        if (cancelled) return
        setStoredIcebergLevels(collectClusterChartIcebergLevelsFromDetections(rows))
      })
      .catch(() => {
        if (!cancelled) setStoredIcebergLevels([])
      })
    return () => {
      cancelled = true
      ac.abort()
    }
  }, [isToday, symbol, day])

  const largeTradesEnabled = useMemo(
    () =>
      Boolean(
        symbol &&
          twapSetting &&
          resolveClusterChartLargeTradesEnabled(symbol, twapSetting, quickHideByTicker),
      ),
    [symbol, twapSetting, quickHideByTicker],
  )

  const [serverSizes, setServerSizes] = useState<readonly AlorServerSizeHit[]>(
    () => serverTwapsStore.getSnapshot().sizes,
  )

  useEffect(() => {
    if (!largeTradesEnabled || !symbol || !isToday) {
      setServerSizes([])
      return
    }
    const interest = resolveClusterChartLargeTradeInterest(symbol)
    serverTwapsStore.acquire(interest)
    setServerSizes(serverTwapsStore.getSnapshot().sizes)
    const unsub = serverTwapsStore.subscribe(() => {
      setServerSizes(serverTwapsStore.getSnapshot().sizes)
    })
    return () => {
      unsub()
      serverTwapsStore.release(interest)
    }
  }, [largeTradesEnabled, symbol, isToday])

  const largeTradeSizes = useMemo(() => {
    if (!largeTradesEnabled || !symbol || !twapSetting) return []
    const minVolume = twapSetting.largeTradesMinVolume
    const fromServer = filterSizesForChartTicker(serverSizes, symbol, minVolume)
    const fromTrades = buildClusterChartSizeHitsFromTrades(symbol, trades, minVolume)
    return mergeClusterChartSizeHits(fromServer, fromTrades)
  }, [largeTradesEnabled, symbol, twapSetting, trades, serverSizes])

  const largeTradeMarkers = useMemo(() => {
    if (!largeTradesEnabled || !symbol || !twapSetting) return []
    return buildClusterChartLargeTradeMarkers(symbol, largeTradeSizes, twapSetting, bucketMs)
  }, [largeTradesEnabled, symbol, twapSetting, largeTradeSizes, bucketMs])

  const largeTradeZones = useMemo(() => {
    if (!largeTradesEnabled || !symbol || !twapSetting) return []
    return buildClusterChartLargeTradeZones(symbol, largeTradeSizes, twapSetting)
  }, [largeTradesEnabled, symbol, twapSetting, largeTradeSizes])

  const {
    twapPatterns,
    positionRow,
    positionSegments: _positionSegments,
    marketIcebergLevels,
    marketIceMarkers,
  } = useClusterChartTwapAndPosition({
    symbol,
    trades,
    marketIcesEnabled,
    marketIceMinVolume: marketIceMinVolumeFilter,
    tick,
    pnlScale,
    largeTradeSizes,
  })

  const icebergMarks = useMemo(
    () =>
      icesEnabled
        ? mapClusterChartIcebergLevelsToMarks([
            ...bookIcebergLevels,
            ...tapeIcebergLevels,
            ...marketIcebergLevels,
          ])
        : [],
    [icesEnabled, bookIcebergLevels, tapeIcebergLevels, marketIcebergLevels],
  )

  const icebergPrices = useMemo(
    () => (icesEnabled ? icebergMarks.map((mark) => mark.price) : []),
    [icesEnabled, icebergMarks],
  )

  const sizeAndIceMarkers = useMemo(
    () => mergeClusterChartTradeAndIceMarkers(largeTradeMarkers, marketIceMarkers),
    [largeTradeMarkers, marketIceMarkers],
  )

  const resetSession = useCallback(() => {
    abortRef.current?.abort()
    loadGenRef.current += 1
    coverageRef.current = null
    todayFetchInFlightRef.current = false
    todayQueueRef.current = false
    todaySeedReadyRef.current = false
    wsBufferRef.current = []
    if (wsFlushRafRef.current != null) {
      cancelAnimationFrame(wsFlushRafRef.current)
      wsFlushRafRef.current = null
    }
    setTrades([])
    setTradeCount(0)
    setScrollFromEnd(0)
    setCenterPrice(null)
    setError(null)
    setWsLive(false)
    setTapeClusters([])
  }, [])

  const flushWsBuffer = useCallback(() => {
    wsFlushRafRef.current = null
    const batch = wsBufferRef.current
    if (!batch.length) return
    wsBufferRef.current = []
    setTrades((prev) => {
      const next = mergeClusterChartTrades(prev, batch)
      if (next.length === prev.length) return prev
      setTradeCount(next.length)
      return next
    })
    setTapeClusters((prev) =>
      mergeScalpingOrderbookTradeClusters(prev, batch, tapeAggregateMsRef.current),
    )
    const coverage = coverageRef.current
    if (coverage) {
      let toMs = coverage.toMs
      for (const trade of batch) {
        if (trade.timeMs > toMs) toMs = trade.timeMs
      }
      coverageRef.current = mergeClusterChartCoverage(coverage, {
        fromMs: coverage.fromMs,
        toMs,
      })
    }
    const last = batch[batch.length - 1]
    if (last) {
      setCenterPrice((prev) => (prev != null && prev > 0 ? prev : last.price))
    }
  }, [])

  const enqueueWsTrade = useCallback(
    (trade: ClusterChartTrade) => {
      wsBufferRef.current.push(trade)
      if (wsFlushRafRef.current != null) return
      wsFlushRafRef.current = requestAnimationFrame(() => {
        flushWsBuffer()
      })
    },
    [flushWsBuffer],
  )

  const loadDay = useCallback(async () => {
    if (!symbol || !day) {
      setError('Выберите инструмент и день')
      return
    }
    if (isClusterChartTodayDay(day)) {
      resetSession()
      syncQuery({ symbol, day: CLUSTER_CHART_TODAY_DAY, tf: bucketMs })
      return
    }
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    const gen = ++loadGenRef.current
    coverageRef.current = null
    setLoading(true)
    setError(null)
    setTrades([])
    setTapeClusters([])
    setTradeCount(0)
    setScrollFromEnd(0)

    try {
      await ensureReplayApiBaseUrl()
      let dayMeta = days.find((item) => item.day === day) ?? null
      if (!dayMeta?.minTime || !dayMeta?.maxTime) {
        dayMeta = await fetchReplayDayStats(symbol, day, ac.signal)
      }
      const window = resolveReplayLoadWindow({
        day,
        minTime: dayMeta?.minTime,
        maxTime: dayMeta?.maxTime,
      })
      if (!window) {
        throw new Error('Не удалось определить окно дня')
      }

      const collected: ClusterChartTrade[] = []
      let flushRaf: number | null = null
      let centerSeeded = false

      const flushIncremental = () => {
        flushRaf = null
        if (ac.signal.aborted || loadGenRef.current !== gen) return
        const snapshot = collected.slice()
        setTrades(snapshot)
        setTradeCount(snapshot.length)
        setTapeClusters(
          mergeScalpingOrderbookTradeClusters([], snapshot, tapeAggregateMsRef.current),
        )
        if (!centerSeeded && snapshot.length) {
          centerSeeded = true
          const last = snapshot[snapshot.length - 1]
          if (last) setCenterPrice(last.price)
        }
      }

      await fetchReplayEventsPages({
        symbol,
        day,
        from: new Date(window.fromMs).toISOString(),
        to: new Date(window.toMs).toISOString(),
        direction: 'asc',
        stream: 'trades',
        signal: ac.signal,
        onPage: (page) => {
          if (ac.signal.aborted || loadGenRef.current !== gen) return
          for (const event of page.events) {
            if (!event.trade && event.kind !== 'trade') continue
            if (!event.trade) continue
            const timeMs = replayEventTimeMs(event)
            if (!(timeMs > 0)) continue
            const mapped = mapReplayTradeToScalping(event.trade, timeMs)
            collected.push({
              timeMs: mapped.timeMs,
              price: mapped.price,
              qty: mapped.qty,
              quoteQty: mapped.quoteQty,
              side: mapped.side,
            })
          }
          setTradeCount(collected.length)
          if (flushRaf == null) {
            flushRaf = requestAnimationFrame(flushIncremental)
          }
        },
      })

      if (flushRaf != null) {
        cancelAnimationFrame(flushRaf)
        flushRaf = null
      }
      if (ac.signal.aborted || loadGenRef.current !== gen) return
      flushIncremental()
      syncQuery({ symbol, day, tf: bucketMs })
    } catch (err) {
      if (ac.signal.aborted) return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (loadGenRef.current === gen) setLoading(false)
    }
  }, [symbol, day, days, bucketMs, syncQuery, resetSession])

  const ensureTodayCoverage = useCallback(async () => {
    if (!isToday || !symbol) return
    if (!hasAlorToken) {
      setError('Нужен Alor refresh token в Настройках')
      return
    }
    if (todayFetchInFlightRef.current) {
      todayQueueRef.current = true
      return
    }

    const nowMs = Date.now()
    const dayStartMs = resolveMoscowDayStartMs(nowMs)
    const needed = resolveClusterChartTodayNeededWindow({
      columns: columnsRef.current,
      scrollFromEnd,
      visibleColumnCount,
      bucketMs,
      nowMs,
      dayStartMs,
    })
    const gaps = resolveClusterChartCoverageGaps(needed, coverageRef.current)
    if (!gaps.length) {
      if (!todaySeedReadyRef.current) {
        todaySeedReadyRef.current = true
        if (wsBufferRef.current.length) flushWsBuffer()
      }
      return
    }

    todayFetchInFlightRef.current = true
    const ac = new AbortController()
    abortRef.current?.abort()
    abortRef.current = ac
    const gen = loadGenRef.current
    setLoading(true)
    setError(null)

    const historyBuffer: ClusterChartTrade[][] = []
    try {
      let centerSeeded = false
      /** Первый непустой чанк показываем сразу; остальные копим и вливаем одним merge. */
      let shownSeedEdge = tradesRef.current.length > 0
      const fetchChunkMs = resolveClusterChartFetchChunkMs(bucketMs)
      for (const gap of gaps) {
        const chunks = splitClusterChartCoverageNewestFirst(gap, fetchChunkMs)
        for (const chunk of chunks) {
          if (ac.signal.aborted || loadGenRef.current !== gen) return
          const truncatedOut = { value: false }
          const raw = await fetchAlorAlltrades(symbol, {
            fromSec: Math.floor(chunk.fromMs / 1000),
            toSec: Math.ceil(chunk.toMs / 1000),
            descending: false,
            signal: ac.signal,
            truncatedOut,
          })
          if (ac.signal.aborted || loadGenRef.current !== gen) return
          const mapped = raw
            .map(mapAlorAlltradeToClusterChartTrade)
            .filter((t): t is ClusterChartTrade => t != null)
          if (!shownSeedEdge) {
            if (mapped.length) {
              setTrades((prev) => {
                const next = mergeClusterChartTrades(prev, mapped)
                setTradeCount(next.length)
                return next
              })
              setTapeClusters((prev) =>
                mergeScalpingOrderbookTradeClusters(prev, mapped, tapeAggregateMsRef.current),
              )
              shownSeedEdge = true
            }
          } else if (mapped.length) {
            historyBuffer.push(mapped)
          }
          if (!centerSeeded && mapped.length) {
            const last = mapped.reduce((a, b) => (a.timeMs >= b.timeMs ? a : b))
            setCenterPrice((prev) => (prev != null && prev > 0 ? prev : last.price))
            centerSeeded = true
          }
          const applied = resolveClusterChartChunkCoverageAfterFetch({
            chunk,
            trades: mapped,
            truncated: truncatedOut.value,
            descending: false,
          })
          coverageRef.current = mergeClusterChartCoverage(coverageRef.current, applied)
        }
      }
      if (!todaySeedReadyRef.current) {
        todaySeedReadyRef.current = true
        if (wsBufferRef.current.length) flushWsBuffer()
      }
      syncQuery({ symbol, day: CLUSTER_CHART_TODAY_DAY, tf: bucketMs })
    } catch (err) {
      if (ac.signal.aborted) return
      setError(err instanceof Error ? err.message : String(err))
      if (!todaySeedReadyRef.current) {
        todaySeedReadyRef.current = true
        if (wsBufferRef.current.length) flushWsBuffer()
      }
    } finally {
      todayFetchInFlightRef.current = false
      if (loadGenRef.current === gen) {
        if (historyBuffer.length) {
          const buffered: ClusterChartTrade[] = []
          for (const chunk of historyBuffer) {
            for (const trade of chunk) buffered.push(trade)
          }
          setTrades((prev) => {
            const next = mergeClusterChartTrades(prev, buffered)
            setTradeCount(next.length)
            return next
          })
          setTapeClusters((prev) =>
            mergeScalpingOrderbookTradeClusters(prev, buffered, tapeAggregateMsRef.current),
          )
        }
      }
      setLoading(false)
      if (todayQueueRef.current) {
        todayQueueRef.current = false
        void ensureTodayCoverage()
      }
    }
  }, [
    isToday,
    symbol,
    hasAlorToken,
    scrollFromEnd,
    visibleColumnCount,
    bucketMs,
    flushWsBuffer,
    syncQuery,
  ])

  // Автозагрузка при смене дня/символа
  useEffect(() => {
    if (isToday) {
      resetSession()
      void ensureTodayCoverage()
      return
    }
    void loadDay()
  }, [symbol, day]) // eslint-disable-line react-hooks/exhaustive-deps

  // Догрузка истории при скролле «сегодня»
  useEffect(() => {
    if (!isToday) return
    void ensureTodayCoverage()
  }, [isToday, scrollFromEnd, visibleColumnCount, bucketMs, ensureTodayCoverage])

  // Live WS alltrades (сегодня)
  useEffect(() => {
    if (!isToday || !symbol || !hasAlorToken) {
      setWsLive(false)
      return
    }
    const sub = subscribeAlorAlltrades(symbol).subscribe({
      next: (raw) => {
        const trade = mapAlorAlltradeToClusterChartTrade(raw)
        if (!trade) return
        const coverage = coverageRef.current
        const padMs = bucketMsRef.current
        if (coverage && trade.timeMs < coverage.fromMs - padMs) return
        if (!todaySeedReadyRef.current) {
          wsBufferRef.current.push(trade)
          return
        }
        enqueueWsTrade(trade)
      },
      error: (err) => {
        setWsLive(false)
        console.warn('Кластер-график: ошибка alltrades Alor', err)
      },
      complete: () => {
        setWsLive(false)
      },
    })
    setWsLive(true)
    return () => {
      sub.unsubscribe()
      setWsLive(false)
      if (wsFlushRafRef.current != null) {
        cancelAnimationFrame(wsFlushRafRef.current)
        wsFlushRafRef.current = null
      }
    }
  }, [isToday, symbol, hasAlorToken, enqueueWsTrade])

  const onVisibleWindowChange = useCallback(
    (info: { visibleColumnCount: number; fromMs: number | null; toMs: number | null }) => {
      setVisibleColumnCount(info.visibleColumnCount)
    },
    [],
  )

  useEffect(() => {
    if (centerPrice != null && centerPrice > 0) return
    if (!columns.length) return
    const last = columns[columns.length - 1]
    setCenterPrice(last?.close ?? last?.open ?? null)
  }, [columns, centerPrice])

  useEffect(() => {
    setMinVolumeFilterInput(readClusterChartMinVolumeFilterForSymbol(symbol))
    setTwapMinVolumePerMinInput(readClusterChartTwapMinVolumePerMinForSymbol(symbol))
    setTwapMinIntervalSecInput(readClusterChartTwapMinIntervalSecForSymbol(symbol))
    setTwapMaxIntervalSecInput(readClusterChartTwapMaxIntervalSecForSymbol(symbol))
    setIceMinVolumeFilterInput(readClusterChartIceMinVolumeFilterForSymbol(symbol))
    setMarketIceMinVolumeFilterInput(readClusterChartMarketIceMinVolumeFilterForSymbol(symbol))
  }, [symbol])

  useEffect(() => {
    if (!cellSymbol) return
    const next = embeddedInClusters || gridCell ? resolveClusterTabSymbol(cellSymbol) : cellSymbol
    setSymbol((prev) => (prev === next ? prev : next))
  }, [cellSymbol, embeddedInClusters, gridCell])

  useEffect(() => {
    if (!sharedDay?.trim()) return
    const next = sharedDay.trim()
    setDay((prev) => (prev === next ? prev : next))
  }, [sharedDay])

  const availableDayKeys = useMemo(() => new Set(days.map((item) => item.day)), [days])
  const selectedDayDate = useMemo(() => {
    if (isClusterChartTodayDay(day)) return new Date()
    return day ? parseReplayDayString(day) : undefined
  }, [day])
  const calendarDefaultMonth = useMemo(() => {
    if (selectedDayDate) return selectedDayDate
    const first = days[0]
    return (first ? parseReplayDayString(first.day) : undefined) ?? new Date()
  }, [selectedDayDate, days])

  const onDayChange = useCallback(
    (next: Date | undefined) => {
      if (!next) return
      const nextDay = formatReplayDayString(next)
      if (nextDay === formatReplayDayString(new Date())) {
        setDay(CLUSTER_CHART_TODAY_DAY)
        syncQuery({ day: CLUSTER_CHART_TODAY_DAY })
        return
      }
      if (!availableDayKeys.has(nextDay)) return
      setDay(nextDay)
      syncQuery({ day: nextDay })
      resetSession()
    },
    [availableDayKeys, syncQuery, resetSession],
  )

  const controlsDisabled = loading && !isToday

  const onPresetSymbolChange = useCallback(
    (value: string) => {
      const next = resolveClusterTabSymbol(value)
      setSymbol(next)
      onCellSymbolChange?.(next)
      syncQuery({ symbol: next, day })
    },
    [day, onCellSymbolChange, syncQuery],
  )

  const rootClassName = gridCell
    ? 'flex h-full min-h-0 flex-col gap-1 overflow-hidden'
    : embeddedInClusters
      ? 'flex min-h-0 flex-1 flex-col gap-2 overflow-hidden pt-1 pb-0'
      : 'flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 overflow-hidden pt-3 pb-0'

  return (
    <div className={rootClassName}>
      {gridCell ? (
        <div className="flex shrink-0 items-center gap-2 px-1 py-0.5">
          <Select
            value={resolveClusterTabSymbol(symbol)}
            onValueChange={onPresetSymbolChange}
          >
            <SelectTrigger size="xs" className="h-7 min-w-[120px]" aria-label="Инструмент кластера">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CLUSTER_TAB_SYMBOLS.map((tab) => (
                <SelectItem key={tab} value={tab}>
                  {tab}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="min-w-0 truncate text-[10px] text-muted-foreground">
            {isToday ? 'Alor' : 'qscalp'} · {tradeCount}
            {isToday && wsLive ? ' · WS' : ''}
            {isToday && !hasAlorToken ? ' · нет token' : ''}
          </div>
        </div>
      ) : embeddedInClusters ? (
        <div className="flex flex-wrap items-end gap-3 px-3">
          <DatePicker
            id="cluster-chart-day"
            className="min-w-[220px]"
            value={selectedDayDate}
            defaultMonth={calendarDefaultMonth}
            disabled={loadingDays || controlsDisabled}
            placeholder={
              loadingDays ? 'Загрузка дней…' : days.length === 0 ? 'Нет дней' : 'Выберите день'
            }
            isDateDisabled={(date) => {
              const key = formatReplayDayString(date)
              if (key === formatReplayDayString(new Date())) return false
              return !availableDayKeys.has(key)
            }}
            formatValue={(date) => {
              const key = formatReplayDayString(date)
              if (isToday && key === formatReplayDayString(new Date())) {
                return 'сегодня (Alor)'
              }
              const weekday = date.toLocaleDateString('ru-RU', { weekday: 'long' })
              return `${date.toLocaleDateString('ru-RU')}, ${weekday}`
            }}
            onChange={onDayChange}
          />
          <Tabs
            value={resolveClusterTabSymbol(symbol)}
            onValueChange={onPresetSymbolChange}
            className="min-w-0 flex-1"
          >
            <TabsList>
              {CLUSTER_TAB_SYMBOLS.map((tab) => (
                <TabsTrigger key={tab} value={tab} disabled={controlsDisabled}>
                  {tab}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {!isToday ? (
            <Button onClick={() => void loadDay()} disabled={loading || !symbol || !day}>
              {loading ? 'Загрузка…' : 'Загрузить'}
            </Button>
          ) : (
            <Button
              onClick={() => {
                resetSession()
                void ensureTodayCoverage()
              }}
              disabled={!symbol || !hasAlorToken}
            >
              {loading ? 'Догрузка…' : 'Обновить окно'}
            </Button>
          )}
          <div className="w-full text-xs text-muted-foreground sm:ml-auto sm:w-auto">
            {isToday ? 'Alor · ' : 'Tauri qscalp · '}
            {formatClusterChartTfLabel(bucketMs)} · tick {tick} · сделок {tradeCount}
            {columns.length ? ` · колонок ${columns.length}` : ''}
            {loading && isToday ? ' · loading' : ''}
            {isToday && wsLive ? ' · WS live' : ''}
            {isToday && !hasAlorToken ? ' · нет Alor token' : ''}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-3 px-3">
          <div className="flex min-w-[200px] flex-col gap-1">
            <Label htmlFor="cluster-chart-day-full">День</Label>
            <DatePicker
              id="cluster-chart-day-full"
              className="min-w-[220px]"
              value={selectedDayDate}
              defaultMonth={calendarDefaultMonth}
              disabled={loadingDays || controlsDisabled}
              placeholder={
                loadingDays ? 'Загрузка дней…' : days.length === 0 ? 'Нет дней' : 'Выберите день'
              }
              isDateDisabled={(date) => {
                const key = formatReplayDayString(date)
                if (key === formatReplayDayString(new Date())) return false
                return !availableDayKeys.has(key)
              }}
              formatValue={(date) => {
                const key = formatReplayDayString(date)
                if (isToday && key === formatReplayDayString(new Date())) {
                  return 'сегодня (Alor)'
                }
                const weekday = date.toLocaleDateString('ru-RU', { weekday: 'long' })
                return `${date.toLocaleDateString('ru-RU')}, ${weekday}`
              }}
              onChange={onDayChange}
            />
          </div>

          <div className="flex min-w-[140px] flex-col gap-1">
            <Label htmlFor="cluster-chart-symbol">Инструмент</Label>
            <Select
              value={symbol || undefined}
              disabled={loadingMeta || controlsDisabled || symbols.length === 0}
              onValueChange={(value) => {
                setSymbol(value)
                syncQuery({ symbol: value, day })
              }}
            >
              <SelectTrigger id="cluster-chart-symbol" className="min-w-[160px]">
                <SelectValue
                  placeholder={
                    loadingMeta ? 'Загрузка…' : symbols.length === 0 ? 'Нет тикеров' : 'Выберите'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {symbol && !symbols.some((item) => item.symbol === symbol) ? (
                  <SelectItem value={symbol}>{symbol}</SelectItem>
                ) : null}
                {symbols.map((item) => (
                  <SelectItem key={item.symbol} value={item.symbol}>
                    {item.symbol}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {!isToday ? (
            <Button onClick={() => void loadDay()} disabled={loading || !symbol || !day}>
              {loading ? 'Загрузка…' : 'Загрузить'}
            </Button>
          ) : (
            <Button
              onClick={() => {
                resetSession()
                void ensureTodayCoverage()
              }}
              disabled={!symbol || !hasAlorToken}
            >
              {loading ? 'Догрузка…' : 'Обновить окно'}
            </Button>
          )}

          <div className="ml-auto text-xs text-muted-foreground">
            {isToday ? 'Alor · ' : 'Tauri qscalp · '}
            {formatClusterChartTfLabel(bucketMs)} · tick {tick} · сделок {tradeCount}
            {columns.length ? ` · колонок ${columns.length}` : ''}
            {minVolumeFilter > 0 ? ` · filter ≥ ${minVolumeFilter}` : ''}
            {largeTradesEnabled || marketIcesEnabled
              ? ` · L/S ${sizeAndIceMarkers.length}`
              : symbol && chartTickerSupportsTwap(symbol)
                ? ' · L/S выкл'
                : ''}
            {icesEnabled
              ? ` · ice ${bookIcebergLevels.length + tapeIcebergLevels.length}${iceMinVolumeFilter > 0 ? ` ≥${iceMinVolumeFilter}` : ''}`
              : ' · ice выкл'}
            {marketIcesEnabled
              ? ` · mkt-ice ${marketIcebergLevels.length}${marketIceMinVolumeFilter > 0 ? ` ≥${marketIceMinVolumeFilter}` : ''}`
              : ''}
            {loading && isToday ? ' · loading' : ''}
            {isToday && wsLive ? ' · WS live' : ''}
            {isToday && !hasAlorToken ? ' · нет Alor token' : ''}
          </div>
        </div>
      )}

      {error ? (
        <div className="mx-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <ClusterChartCanvas
        className={cn('min-h-0 flex-1 overflow-hidden')}
        columns={columns}
        tick={tick}
        bucketMs={bucketMs}
        centerPrice={centerPrice}
        scrollFromEnd={scrollFromEnd}
        colWidth={colWidth}
        priceRowH={priceRowH}
        minVolumeFilter={minVolumeFilter}
        minVolumeFilterInput={minVolumeFilterInput}
        onMinVolumeFilterInputChange={onMinVolumeFilterInputChange}
        tapeClusters={tapeClusters}
        tapeW={tapeEnabled ? tapeW : 0}
        tapeEnabled={tapeEnabled}
        positionsEnabled={positionsEnabled}
        onPositionsEnabledChange={onPositionsEnabledChange}
        timingEnabled={timingEnabled}
        onTimingEnabledChange={onTimingEnabledChange}
        icesEnabled={icesEnabled}
        onIcesEnabledChange={onIcesEnabledChange}
        iceMinVolumeFilterInput={iceMinVolumeFilterInput}
        onIceMinVolumeFilterInputChange={onIceMinVolumeFilterInputChange}
        marketIcesEnabled={marketIcesEnabled}
        onMarketIcesEnabledChange={onMarketIcesEnabledChange}
        marketIceMinVolumeFilterInput={marketIceMinVolumeFilterInput}
        onMarketIceMinVolumeFilterInputChange={onMarketIceMinVolumeFilterInputChange}
        icebergPrices={icebergPrices}
        icebergMarks={icebergMarks}
        twapPatterns={twapPatterns}
        twapMinVolumePerMinInput={twapMinVolumePerMinInput}
        onTwapMinVolumePerMinInputChange={onTwapMinVolumePerMinInputChange}
        twapMinVolumePerMin={twapMinVolumePerMin}
        twapMinIntervalSecInput={twapMinIntervalSecInput}
        onTwapMinIntervalSecInputChange={onTwapMinIntervalSecInputChange}
        twapMinIntervalSec={twapMinIntervalSec}
        twapMaxIntervalSecInput={twapMaxIntervalSecInput}
        onTwapMaxIntervalSecInputChange={onTwapMaxIntervalSecInputChange}
        twapMaxIntervalSec={twapMaxIntervalSec}
        twapLanes={twapLanes}
        onTwapLanesChange={(n) => {
          const next = clampClusterChartTwapLanes(n)
          setTwapLanes(next)
          try {
            localStorage.setItem(CLUSTER_CHART_TWAP_LANES_KEY, String(next))
          } catch {
            // ignore
          }
        }}
        volumePanelH={volumePanelH}
        onVolumePanelHChange={(n) => {
          const next = clampClusterChartVolumeH(n)
          setVolumePanelH(next)
          try {
            localStorage.setItem(CLUSTER_CHART_VOLUME_H_KEY, String(next))
          } catch {
            // ignore
          }
        }}
        volumeColorMode={volumeColorMode}
        onVolumeColorModeChange={(mode) => {
          setVolumeColorMode(mode)
          writeClusterChartVolumeColorMode(mode)
        }}
        oiPanelH={oiPanelH}
        onOiPanelHChange={(n) => {
          const next = clampClusterChartOiH(n)
          setOiPanelH(next)
          try {
            localStorage.setItem(CLUSTER_CHART_OI_H_KEY, String(next))
          } catch {
            // ignore
          }
        }}
        positionRow={positionRow}
        symbol={symbol}
        trades={trades}
        marketIceLevels={marketIcebergLevels}
        largeTradeSizes={largeTradeSizes}
        positionDayFromMs={positionDayBounds.fromMs}
        positionDayToMs={positionDayBounds.toMs}
        pnlScale={pnlScale}
        visualLevelPrices={visualLevelPrices}
        onToggleVisualLevel={onToggleVisualLevel}
        onCenterPriceChange={setCenterPrice}
        onScrollFromEndChange={setScrollFromEnd}
        onColWidthChange={setColWidth}
        onPriceRowHChange={setPriceRowH}
        onTapeWChange={onTapeWChange}
        onTapeEnabledChange={onTapeEnabledChange}
        tapeAggregateMs={tapeAggregateMs}
        onTapeAggregateMsChange={onTapeAggregateMsChange}
        tapeQtyFormat={tapeQtyFormat}
        onTapeQtyFormatChange={onTapeQtyFormatChange}
        tapeMinVolumeFilter={tapeMinVolumeFilter}
        tapeMinVolumeFilterInput={tapeMinVolumeFilterInput}
        onTapeMinVolumeFilterInputChange={onTapeMinVolumeFilterInputChange}
        tapeHideFilteredTicks={tapeHideFilteredTicks}
        onTapeHideFilteredTicksChange={onTapeHideFilteredTicksChange}
        onVisibleWindowChange={onVisibleWindowChange}
        onBucketMsChange={(next) => {
          setBucketMs(next)
          syncQuery({ tf: next })
        }}
        largeTradeMarkers={sizeAndIceMarkers}
        largeTradeZones={largeTradeZones}
        largeTradesAvailable={Boolean(symbol && chartTickerSupportsTwap(symbol))}
        largeTradesEnabled={twapSetting?.showLargeTrades === true}
        onLargeTradesEnabledChange={onLargeTradesToggle}
        loading={loading && columns.length === 0}
        loadingMore={loading && columns.length > 0}
      />
    </div>
  )
}

export default ClusterChartTestPage
