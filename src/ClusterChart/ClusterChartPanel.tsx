import React from 'react'
import { cn } from '@/lib/utils'
import { ClusterChartCanvas } from '@/ClusterChart/ClusterChartCanvas'
import { useClusterChartLiveSession } from '@/ClusterChart/useClusterChartLiveSession'
import { chartTickerSupportsTwap } from '@/ClusterChart/deps/components/chart-twap-match'

export interface ClusterChartPanelProps {
  /** Тикер MOEX */
  symbol: string
  className?: string
}

/**
 * Панель кластерного графика (сегодня, Alor live) — паритет со ScalpingSiClusterChart.
 */
export const ClusterChartPanel: React.FC<ClusterChartPanelProps> = ({ symbol, className }) => {
  const session = useClusterChartLiveSession({ symbol })
  const hasData = session.columns.length > 0
  const initialLoading = session.loading && !hasData
  const loadingMore = session.loading && hasData

  return (
    <div className={cn('relative flex min-h-0 flex-1 flex-col gap-2', className)}>
      {session.error ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {session.error}
        </div>
      ) : null}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <ClusterChartCanvas
          className="h-full min-h-0 w-full"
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
          tapeAggregateMs={session.tapeAggregateMs}
          onTapeAggregateMsChange={session.onTapeAggregateMsChange}
          tapeQtyFormat={session.tapeQtyFormat}
          onTapeQtyFormatChange={session.onTapeQtyFormatChange}
          tapeMinVolumeFilter={session.tapeMinVolumeFilter}
          tapeMinVolumeFilterInput={session.tapeMinVolumeFilterInput}
          onTapeMinVolumeFilterInputChange={session.onTapeMinVolumeFilterInputChange}
          tapeHideFilteredTicks={session.tapeHideFilteredTicks}
          onTapeHideFilteredTicksChange={session.onTapeHideFilteredTicksChange}
          positionsEnabled={session.positionsEnabled}
          onPositionsEnabledChange={session.onPositionsEnabledChange}
          timingEnabled={session.timingEnabled}
          onTimingEnabledChange={session.onTimingEnabledChange}
          icesEnabled={session.icesEnabled}
          onIcesEnabledChange={session.onIcesEnabledChange}
          iceMinVolumeFilterInput={session.iceMinVolumeFilterInput}
          onIceMinVolumeFilterInputChange={session.setIceMinVolumeFilterInput}
          marketIcesEnabled={session.marketIcesEnabled}
          onMarketIcesEnabledChange={session.onMarketIcesEnabledChange}
          marketIceMinVolumeFilterInput={session.marketIceMinVolumeFilterInput}
          onMarketIceMinVolumeFilterInputChange={session.setMarketIceMinVolumeFilterInput}
          icebergPrices={session.icebergPrices}
          icebergMarks={session.icebergMarks}
          twapPatterns={session.twapPatterns}
          twapMinVolumePerMinInput={session.twapMinVolumePerMinInput}
          onTwapMinVolumePerMinInputChange={session.onTwapMinVolumePerMinInputChange}
          twapMinVolumePerMin={session.twapMinVolumePerMin}
          twapMinIntervalSecInput={session.twapMinIntervalSecInput}
          onTwapMinIntervalSecInputChange={session.onTwapMinIntervalSecInputChange}
          twapMinIntervalSec={session.twapMinIntervalSec}
          twapMaxIntervalSecInput={session.twapMaxIntervalSecInput}
          onTwapMaxIntervalSecInputChange={session.onTwapMaxIntervalSecInputChange}
          twapMaxIntervalSec={session.twapMaxIntervalSec}
          twapLanes={session.twapLanes}
          onTwapLanesChange={session.onTwapLanesChange}
          volumePanelH={session.volumePanelH}
          onVolumePanelHChange={session.onVolumePanelHChange}
          volumeColorMode={session.volumeColorMode}
          onVolumeColorModeChange={session.onVolumeColorModeChange}
          oiPanelH={session.oiPanelH}
          onOiPanelHChange={session.onOiPanelHChange}
          positionSegments={session.positionSegments}
          positionRow={session.positionRow}
          symbol={session.symbol}
          trades={session.trades}
          marketIceLevels={session.marketIcebergLevels}
          largeTradeSizes={session.largeTradeSizes}
          positionDayFromMs={session.positionDayFromMs}
          positionDayToMs={session.positionDayToMs}
          pnlScale={session.pnlScale}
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
          largeTradeMarkers={session.largeTradeMarkers}
          largeTradeZones={session.largeTradeZones}
          largeTradesAvailable={Boolean(symbol && chartTickerSupportsTwap(symbol))}
          largeTradesEnabled={session.largeTradesEnabled}
          onLargeTradesEnabledChange={session.onLargeTradesToggle}
          loading={initialLoading}
          loadingMore={loadingMore}
        />
      </div>
    </div>
  )
}
