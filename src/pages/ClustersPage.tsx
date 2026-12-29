import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { ClusterChartPanel } from '@/ClusterChart/ClusterChartPanel'
import { CLUSTER_CHART_TODAY_DAY, isClusterChartTodayDay } from '@/ClusterChart/cluster-chart-today'
import { DatePicker } from '@max89701/react-bybit-uikit/DatePicker'
import { GridSizeSelectorButton, type GridSize } from '@max89701/react-bybit-uikit/grid-size-selector'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@max89701/react-bybit-uikit/select'
import { Tabs, TabsList, TabsTrigger } from '@max89701/react-bybit-uikit/tabs'
import { cn } from '@/lib/utils'
import { isReplayPageEnabled } from '@/replay-page-access'
import {
  CLUSTER_TAB_SYMBOLS,
  resolveClusterTabSymbol,
  type ClusterTabSymbol,
} from '@/pages/cluster-tab-symbols'
import {
  CLUSTERS_MAX_GRID,
  loadClusterGridSymbols,
  loadClustersGridSize,
  saveClusterGridSymbols,
  saveClustersGridSize,
} from '@/pages/clusters-grid-storage'
import type { ReplayDayAvailability } from '@/pages/BacktestingReplayPage/replay-api'
import {
  formatReplayDayString,
  parseReplayDayString,
} from '@/pages/BacktestingReplayPage/replay-coverage'

const ClusterChartTestPage = lazy(() =>
  import('@/pages/ClusterChartTestPage/ClusterChartTestPage').then((m) => ({
    default: m.ClusterChartTestPage,
  })),
)

interface ClusterSymbolSelectProps {
  /** Тикер ячейки */
  symbol: ClusterTabSymbol
  /** Смена тикера */
  onSymbolChange: (symbol: ClusterTabSymbol) => void
}

/**
 * Компактный выбор инструмента в ячейке сетки.
 */
function ClusterSymbolSelect({ symbol, onSymbolChange }: ClusterSymbolSelectProps) {
  return (
    <Select value={symbol} onValueChange={(value) => onSymbolChange(resolveClusterTabSymbol(value))}>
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
  )
}

/**
 * Тикер из hash-query страницы «Кластера».
 */
function readClustersQuerySymbol(): ClusterTabSymbol {
  const hash = window.location.hash
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : ''
  return resolveClusterTabSymbol(new URLSearchParams(query).get('symbol'))
}

/**
 * Страница «Кластера».
 * Web: live Alor за сегодня.
 * Tauri: календарь (сегодня Alor, прошлые дни — qscalp).
 */
export function ClustersPage() {
  const isTauri = isReplayPageEnabled()
  const [symbol, setSymbol] = useState<ClusterTabSymbol>(
    () => loadClusterGridSymbols()[0] ?? CLUSTER_TAB_SYMBOLS[0],
  )
  const [gridSize, setGridSize] = useState<GridSize>(() => loadClustersGridSize())
  const [cellSymbols, setCellSymbols] = useState<ClusterTabSymbol[]>(() => loadClusterGridSymbols())
  const [sharedDay, setSharedDay] = useState(CLUSTER_CHART_TODAY_DAY)
  const [days, setDays] = useState<ReplayDayAvailability[]>([])
  const [loadingDays, setLoadingDays] = useState(false)

  const cellCount = gridSize.rows * gridSize.cols
  const isSingleChart = cellCount === 1
  const visibleSymbols = useMemo(() => {
    if (isSingleChart) {
      return [symbol]
    }
    return cellSymbols.slice(0, cellCount)
  }, [cellSymbols, cellCount, isSingleChart, symbol])

  useEffect(() => {
    saveClustersGridSize(gridSize)
  }, [gridSize])

  useEffect(() => {
    saveClusterGridSymbols(cellSymbols)
  }, [cellSymbols])

  useEffect(() => {
    if (!isTauri || isSingleChart) {
      return
    }
    let cancelled = false
    setLoadingDays(true)
    void import('@/pages/BacktestingReplayPage/replay-api')
      .then(({ ensureReplayApiBaseUrl, fetchReplayDays }) =>
        ensureReplayApiBaseUrl().then(() => fetchReplayDays()),
      )
      .then((list) => {
        if (cancelled) return
        setDays([...list].sort((a, b) => b.day.localeCompare(a.day)))
      })
      .catch(() => {
        if (!cancelled) setDays([])
      })
      .finally(() => {
        if (!cancelled) setLoadingDays(false)
      })
    return () => {
      cancelled = true
    }
  }, [isSingleChart, isTauri])

  const availableDayKeys = useMemo(() => new Set(days.map((item) => item.day)), [days])
  const selectedDayDate = useMemo(() => {
    if (isClusterChartTodayDay(sharedDay)) return new Date()
    return sharedDay ? parseReplayDayString(sharedDay) : undefined
  }, [sharedDay])
  const calendarDefaultMonth = useMemo(() => {
    if (selectedDayDate) return selectedDayDate
    const first = days[0]
    return (first ? parseReplayDayString(first.day) : undefined) ?? new Date()
  }, [days, selectedDayDate])

  const onSharedDayChange = useCallback(
    (next: Date | undefined) => {
      if (!next) return
      const nextDay = formatReplayDayString(next)
      if (nextDay === formatReplayDayString(new Date())) {
        setSharedDay(CLUSTER_CHART_TODAY_DAY)
        return
      }
      if (!availableDayKeys.has(nextDay)) return
      setSharedDay(nextDay)
    },
    [availableDayKeys],
  )

  const handleGridSizeChange = useCallback(
    (size: GridSize) => {
      const nextCount = size.rows * size.cols
      setGridSize(size)
      if (nextCount === 1) {
        setSymbol(cellSymbols[0] ?? symbol)
        return
      }
      const firstSymbol = isTauri && isSingleChart ? readClustersQuerySymbol() : symbol
      setCellSymbols((prev) => {
        if (prev[0] === firstSymbol) {
          return prev
        }
        const copy = [...prev]
        copy[0] = firstSymbol
        return copy
      })
      setSymbol(firstSymbol)
    },
    [cellSymbols, isSingleChart, isTauri, symbol],
  )

  const handleCellSymbolChange = useCallback((index: number, next: ClusterTabSymbol) => {
    setCellSymbols((prev) => {
      if (prev[index] === next) {
        return prev
      }
      const copy = [...prev]
      copy[index] = next
      return copy
    })
    if (index === 0) {
      setSymbol(next)
    }
  }, [])

  const handleTabSymbolChange = useCallback(
    (value: string) => {
      const next = resolveClusterTabSymbol(value)
      setSymbol(next)
      handleCellSymbolChange(0, next)
    },
    [handleCellSymbolChange],
  )

  const gridButton = (
    <GridSizeSelectorButton
      value={gridSize}
      onSelect={handleGridSizeChange}
      maxRows={CLUSTERS_MAX_GRID}
      maxCols={CLUSTERS_MAX_GRID}
      compact
      triggerVariant="ghost"
    />
  )

  if (isTauri && isSingleChart) {
    return (
      <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col">
        <div className="flex shrink-0 items-center justify-end px-3 pt-2">{gridButton}</div>
        <Suspense
          fallback={
            <div className="p-4 text-sm text-muted-foreground">Загрузка кластеров…</div>
          }
        >
          <ClusterChartTestPage embeddedInClusters />
        </Suspense>
      </div>
    )
  }

  if (isTauri) {
    return (
      <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 pt-2 pb-0">
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-3">
          <DatePicker
            id="clusters-grid-day"
            className="min-w-[220px]"
            value={selectedDayDate}
            defaultMonth={calendarDefaultMonth}
            disabled={loadingDays}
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
              if (isClusterChartTodayDay(sharedDay) && key === formatReplayDayString(new Date())) {
                return 'сегодня (Alor)'
              }
              const weekday = date.toLocaleDateString('ru-RU', { weekday: 'long' })
              return `${date.toLocaleDateString('ru-RU')}, ${weekday}`
            }}
            onChange={onSharedDayChange}
          />
          <div className="min-w-0 flex-1 text-xs text-muted-foreground">
            Сетка кластеров · {gridSize.rows} × {gridSize.cols}
          </div>
          {gridButton}
        </div>
        <div
          className="grid min-h-0 flex-1 gap-px overflow-hidden"
          style={{
            gridTemplateColumns: `repeat(${gridSize.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${gridSize.rows}, minmax(0, 1fr))`,
          }}
        >
          {visibleSymbols.map((cellSymbol, index) => (
            <div key={`cluster-tauri-${index}`} className="min-h-0 overflow-hidden">
              <Suspense
                fallback={
                  <div className="p-2 text-xs text-muted-foreground">Загрузка…</div>
                }
              >
                <ClusterChartTestPage
                  embeddedInClusters
                  gridCell
                  cellSymbol={cellSymbol}
                  sharedDay={sharedDay}
                  onCellSymbolChange={(next) =>
                    handleCellSymbolChange(index, resolveClusterTabSymbol(next))
                  }
                />
              </Suspense>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 pt-3 pb-0">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-3">
        {isSingleChart ? (
          <Tabs
            value={symbol}
            onValueChange={handleTabSymbolChange}
            className="min-w-0 flex-1"
          >
            <TabsList>
              {CLUSTER_TAB_SYMBOLS.map((tab) => (
                <TabsTrigger key={tab} value={tab}>
                  {tab}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        ) : (
          <div className="min-w-0 flex-1 text-xs text-muted-foreground">
            Сетка кластеров · {gridSize.rows} × {gridSize.cols}
          </div>
        )}
        {gridButton}
      </div>
      {isSingleChart ? (
        <ClusterChartPanel key={symbol} symbol={symbol} className={cn('min-h-0 flex-1')} />
      ) : (
        <div
          className="grid min-h-0 flex-1 gap-px overflow-hidden"
          style={{
            gridTemplateColumns: `repeat(${gridSize.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${gridSize.rows}, minmax(0, 1fr))`,
          }}
        >
          {visibleSymbols.map((cellSymbol, index) => (
            <div
              key={`cluster-web-${index}`}
              className="flex min-h-0 flex-col overflow-hidden border border-border/40"
            >
              <div className="flex shrink-0 items-center px-1 py-0.5">
                <ClusterSymbolSelect
                  symbol={cellSymbol}
                  onSymbolChange={(next) => handleCellSymbolChange(index, next)}
                />
              </div>
              <ClusterChartPanel symbol={cellSymbol} className={cn('min-h-0 flex-1')} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
