import React, { useEffect, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import {
  clampClusterChartTwapLanes,
  CLUSTER_CHART_TWAP_LANES_DEFAULT,
} from '@/ClusterChart/cluster-chart-build'
import { chartTickerSupportsTwap } from '@/ClusterChart/deps/components/chart-twap-match'
import { usesMoexTapeIceDetection } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-tape-ice-detection'
import { detectClusterChartTwapPatterns } from '@/ClusterChart/cluster-chart-twap'
import {
  parseClusterChartTwapMinVolumePerMin,
  readClusterChartTwapMinVolumePerMinForSymbol,
  writeClusterChartTwapMinVolumePerMinForSymbol,
} from '@/ClusterChart/cluster-chart-twap-filter'
import {
  buildClusterChartMarketIceMarkers,
  collectClusterChartMarketIceLevels,
  mapClusterChartMarketIceToIcebergLevels,
  mergeClusterChartTradeAndIceMarkers,
} from '@/ClusterChart/cluster-chart-market-ice'
import {
  parseClusterChartIceMinVolumeFilter,
  readClusterChartMarketIceMinVolumeFilterForSymbol,
  writeClusterChartIceMinVolumeFilterForSymbol,
  writeClusterChartMarketIceMinVolumeFilterForSymbol,
} from '@/ClusterChart/cluster-chart-ice-min-volume-filter'
import {
  filterClusterChartIcebergLevels,
  mapClusterChartIcebergLevelsToMarks,
  type ClusterChartIcebergMark,
} from '@/ClusterChart/use-cluster-chart-icebergs'
import { ClusterChartCanvas } from '@/ClusterChart/ClusterChartCanvas'
import { useClusterChartLiveSession } from '@/ClusterChart/useClusterChartLiveSession'

/** localStorage: число дорожек TWAP. */
const CLUSTER_CHART_TWAP_LANES_KEY = 'cluster-chart-twap-lanes'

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

export interface ClusterChartPanelProps {
  /** Тикер MOEX */
  symbol: string
  className?: string
}

/**
 * Панель кластерного графика (сегодня, Alor live).
 */
export const ClusterChartPanel: React.FC<ClusterChartPanelProps> = ({ symbol, className }) => {
  const session = useClusterChartLiveSession({ symbol })

  const [twapMinVolumePerMinInput, setTwapMinVolumePerMinInput] = useState(() =>
    readClusterChartTwapMinVolumePerMinForSymbol(symbol),
  )
  const twapMinVolumePerMin = useMemo(
    () => parseClusterChartTwapMinVolumePerMin(twapMinVolumePerMinInput),
    [twapMinVolumePerMinInput],
  )
  const [twapLanes, setTwapLanes] = useState(readClusterChartTwapLanes)

  const [marketIcesEnabled, setMarketIcesEnabled] = useState(false)
  const [marketIceMinVolumeFilterInput, setMarketIceMinVolumeFilterInput] = useState(() =>
    readClusterChartMarketIceMinVolumeFilterForSymbol(symbol),
  )
  const marketIceMinVolumeFilter = useMemo(
    () => parseClusterChartIceMinVolumeFilter(marketIceMinVolumeFilterInput),
    [marketIceMinVolumeFilterInput],
  )

  useEffect(() => {
    setTwapMinVolumePerMinInput(readClusterChartTwapMinVolumePerMinForSymbol(symbol))
    setMarketIceMinVolumeFilterInput(readClusterChartMarketIceMinVolumeFilterForSymbol(symbol))
  }, [symbol])

  useEffect(() => {
    try {
      localStorage.setItem(CLUSTER_CHART_TWAP_LANES_KEY, String(twapLanes))
    } catch {
      // ignore
    }
  }, [twapLanes])

  const twapPatterns = useMemo(() => {
    if (!chartTickerSupportsTwap(symbol) || !session.trades.length) return []
    return detectClusterChartTwapPatterns(session.trades)
  }, [symbol, session.trades])

  const marketIcebergLevels = useMemo(() => {
    if (!marketIcesEnabled || !usesMoexTapeIceDetection(symbol) || !session.trades.length) return []
    const priceEps = session.tick > 0 ? session.tick / 2 : 1e-9
    const levels = collectClusterChartMarketIceLevels(symbol, session.trades, { priceEps })
    return filterClusterChartIcebergLevels(
      mapClusterChartMarketIceToIcebergLevels(levels),
      marketIceMinVolumeFilter,
    )
  }, [marketIcesEnabled, symbol, session.trades, session.tick, marketIceMinVolumeFilter])

  const marketIceMarkers = useMemo(() => {
    if (!marketIcesEnabled || !marketIcebergLevels.length) return []
    return buildClusterChartMarketIceMarkers(marketIcebergLevels)
  }, [marketIcesEnabled, marketIcebergLevels])

  const sizeAndIceMarkers = useMemo(
    () => mergeClusterChartTradeAndIceMarkers(session.largeTradeMarkers, marketIceMarkers),
    [session.largeTradeMarkers, marketIceMarkers],
  )

  const icebergMarks = useMemo((): ClusterChartIcebergMark[] => {
    return mapClusterChartIcebergLevelsToMarks(marketIcebergLevels)
  }, [marketIcebergLevels])

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-2', className)}>
      {session.error ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {session.error}
        </div>
      ) : null}
      <ClusterChartCanvas
        className="min-h-0 flex-1 overflow-hidden rounded-md border border-border"
        columns={session.columns}
        tick={session.tick}
        bucketMs={session.bucketMs}
        centerPrice={session.centerPrice}
        scrollFromEnd={session.scrollFromEnd}
        colWidth={session.colWidth}
        priceRowH={session.priceRowH}
        minVolumeFilter={session.minVolumeFilter}
        minVolumeFilterInput={session.minVolumeFilterInput}
        onMinVolumeFilterInputChange={session.setMinVolumeFilterInput}
        tapeClusters={session.tapeClusters}
        tapeW={session.tapeW}
        tapeEnabled={session.tapeEnabled}
        icesEnabled={session.icesEnabled}
        onIcesEnabledChange={session.onIcesEnabledChange}
        iceMinVolumeFilterInput={session.iceMinVolumeFilterInput}
        onIceMinVolumeFilterInputChange={(v) => {
          session.setIceMinVolumeFilterInput(v)
          writeClusterChartIceMinVolumeFilterForSymbol(symbol, v)
        }}
        marketIcesEnabled={marketIcesEnabled}
        onMarketIcesEnabledChange={setMarketIcesEnabled}
        marketIceMinVolumeFilterInput={marketIceMinVolumeFilterInput}
        onMarketIceMinVolumeFilterInputChange={(v) => {
          setMarketIceMinVolumeFilterInput(v)
          writeClusterChartMarketIceMinVolumeFilterForSymbol(symbol, v)
        }}
        icebergPrices={session.icebergPrices}
        icebergMarks={icebergMarks}
        twapPatterns={twapPatterns}
        twapMinVolumePerMinInput={twapMinVolumePerMinInput}
        onTwapMinVolumePerMinInputChange={(v) => {
          setTwapMinVolumePerMinInput(v)
          writeClusterChartTwapMinVolumePerMinForSymbol(symbol, v)
        }}
        twapMinVolumePerMin={twapMinVolumePerMin}
        twapLanes={twapLanes}
        onTwapLanesChange={setTwapLanes}
        visualLevelPrices={session.visualLevelPrices}
        onToggleVisualLevel={session.onToggleVisualLevel}
        onCenterPriceChange={session.setCenterPrice}
        onScrollFromEndChange={session.setScrollFromEnd}
        onColWidthChange={session.setColWidth}
        onPriceRowHChange={session.setPriceRowH}
        onTapeWChange={session.onTapeWChange}
        onTapeEnabledChange={session.onTapeEnabledChange}
        onVisibleWindowChange={session.onVisibleWindowChange}
        onBucketMsChange={session.onBucketMsChange}
        largeTradeMarkers={sizeAndIceMarkers}
        largeTradeZones={session.largeTradeZones}
        largeTradesAvailable={Boolean(symbol && chartTickerSupportsTwap(symbol))}
        largeTradesEnabled={session.largeTradesEnabled}
        onLargeTradesEnabledChange={session.onLargeTradesToggle}
      />
    </div>
  )
}