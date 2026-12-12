// @ts-nocheck
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsMobile } from '../../useIsMobile';
import { BinanceTwapFiltersDialog, type BinanceTwapFiltersApplyPayload } from './BinanceTwapFiltersDialog';
import { CexTwapMainPanel, CexTwapSymbolSidebar } from './CexTwapPagePanels';
import type { TwapListCanvasLabels } from './twap-list-canvas-draw';
import { useNotifyLiveCexTwaps } from './use-notify-live-cex-twaps';
import { useTwapSelectedSymbol } from './use-twap-selected-symbol';
import {
  binanceChartTicker,
  readBinanceTwapFilters,
  writeBinanceTwapFilters,
} from './binance-twap-page';

const SELECTED_SYMBOL_KEY = 'scalping-binance-twaps-symbol';

/**
 * Страница «Скальпинг → Binance Twaps & Sizes».
 * Список и график на разных внешних подписках — без ререндера всего экрана на чужие size-update.
 */
export function ScalpingBinanceTwapsPage() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [selectedSymbol, setSelectedSymbol] = useTwapSelectedSymbol({ storageKey: SELECTED_SYMBOL_KEY });
  const initialFilters = useMemo(() => readBinanceTwapFilters(), []);
  const [minVolume, setMinVolume] = useState(initialFilters.minVolume);
  const [minDurationSec, setMinDurationSec] = useState(initialFilters.minDurationSec);
  const [minSizeUsdt, setMinSizeUsdt] = useState(initialFilters.minSizeUsdt);
  const [minListTwapCount, setMinListTwapCount] = useState(initialFilters.minListTwapCount);
  const [minListTurnoverUsdt, setMinListTurnoverUsdt] = useState(initialFilters.minListTurnoverUsdt);
  const [maxListTurnoverUsdt, setMaxListTurnoverUsdt] = useState(initialFilters.maxListTurnoverUsdt);
  const [minListChangePercent, setMinListChangePercent] = useState(initialFilters.minListChangePercent);
  const [maxListChangePercent, setMaxListChangePercent] = useState(initialFilters.maxListChangePercent);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const filters = useMemo(
    () => ({ minVolume, minDurationSec, minSizeUsdt }),
    [minVolume, minDurationSec, minSizeUsdt],
  );
  const listViewFilter = useMemo(
    () => ({
      minTwapCount: minListTwapCount,
      minTurnoverUsdt: minListTurnoverUsdt,
      maxTurnoverUsdt: maxListTurnoverUsdt,
      minChangePercent: minListChangePercent,
      maxChangePercent: maxListChangePercent,
    }),
    [minListTwapCount, minListTurnoverUsdt, maxListTurnoverUsdt, minListChangePercent, maxListChangePercent],
  );
  const filtersResetKey = `${minVolume}|${minDurationSec}|${minSizeUsdt}`;
  const filtersActive =
    minVolume > 0 ||
    minDurationSec > 0 ||
    minSizeUsdt > 0 ||
    minListTwapCount > 0 ||
    minListTurnoverUsdt > 0 ||
    maxListTurnoverUsdt > 0 ||
    minListChangePercent != null ||
    maxListChangePercent != null;
  const chartTicker = selectedSymbol ? binanceChartTicker(selectedSymbol) : '';

  useNotifyLiveCexTwaps('BINANCE', filters, !isMobile, filtersResetKey);

  const listLabels = useMemo<TwapListCanvasLabels>(
    () => ({
      live: t('scalpingMoexTwaps.live'),
      transfer: t('scalpingMoexTwaps.transfer'),
      formatStartedAt: (time) => t('scalpingMoex.algoStartedAt', { time }),
      formatNextHit: (sec) => t('scalpingMoex.algoNextHit', { sec }),
      nextHitIdle: t('scalpingMoex.algoNextHitIdle'),
    }),
    [t],
  );

  const handleApplyFilters = (next: BinanceTwapFiltersApplyPayload) => {
    setMinVolume(next.minVolume);
    setMinDurationSec(next.minDurationSec);
    setMinSizeUsdt(next.minSizeUsdt);
    setMinListTwapCount(next.minListTwapCount);
    setMinListTurnoverUsdt(next.minListTurnoverUsdt);
    setMaxListTurnoverUsdt(next.maxListTurnoverUsdt);
    setMinListChangePercent(next.minListChangePercent);
    setMaxListChangePercent(next.maxListChangePercent);
    writeBinanceTwapFilters(next);
  };

  if (isMobile) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-sm text-muted-foreground">
        {t('scalpingBinanceTwaps.desktopOnly')}
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-52px)] min-h-0 flex-col gap-1 overflow-hidden p-1">
      <div className="flex shrink-0 items-center gap-2 rounded-[2px] bg-card px-3 py-2">
        <h1 className="shrink-0 text-lg font-semibold text-foreground">{t('scalpingBinanceTwaps.title')}</h1>
      </div>

      <div className="flex min-h-0 flex-1 gap-1">
        <CexTwapSymbolSidebar
          exchange="BINANCE"
          filters={filters}
          listViewFilter={listViewFilter}
          selectedSymbol={selectedSymbol}
          onSelect={setSelectedSymbol}
          filtersActive={filtersActive}
          onOpenFilters={() => setFiltersOpen(true)}
        />
        <CexTwapMainPanel
          exchange="BINANCE"
          selectedSymbol={selectedSymbol}
          filters={filters}
          chartTicker={chartTicker}
          listLabels={listLabels}
          instrumentFiltersPageKey="scalping-binance-twaps"
        />
      </div>

      <BinanceTwapFiltersDialog
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        minVolume={minVolume}
        minDurationSec={minDurationSec}
        minSizeUsdt={minSizeUsdt}
        minListTwapCount={minListTwapCount}
        minListTurnoverUsdt={minListTurnoverUsdt}
        maxListTurnoverUsdt={maxListTurnoverUsdt}
        minListChangePercent={minListChangePercent}
        maxListChangePercent={maxListChangePercent}
        onApply={handleApplyFilters}
      />
    </div>
  );
}
