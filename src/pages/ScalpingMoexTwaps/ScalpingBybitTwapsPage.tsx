// @ts-nocheck
import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsMobile } from '../../useIsMobile';
import { AsterTwapFiltersDialog, type AsterTwapFiltersApplyPayload } from './AsterTwapFiltersDialog';
import { BybitFuturesIndexCard } from './BybitFuturesIndexCard';
import { createCexTwapFilterStorage } from './cex-twap-filter-storage';
import { CexTwapMainPanel, CexTwapSymbolSidebar } from './CexTwapPagePanels';
import type { TwapStatsExchange } from './futures-day-stats';
import type { TwapListCanvasLabels } from './twap-list-canvas-draw';
import { useNotifyLiveCexTwaps } from './use-notify-live-cex-twaps';
import { useTwapSelectedSymbol } from './use-twap-selected-symbol';

const SELECTED_SYMBOL_KEY = 'scalping-bybit-twaps-symbol';
const MARKET_KEY = 'scalping-bybit-twaps-market';
const filterStorage = createCexTwapFilterStorage('scalping-bybit-twaps');

type BybitMarket = 'linear' | 'spot';

function readMarket(): BybitMarket {
  try {
    return localStorage.getItem(MARKET_KEY) === 'spot' ? 'spot' : 'linear';
  } catch {
    return 'linear';
  }
}

function exchangeForMarket(market: BybitMarket): TwapStatsExchange {
  return market === 'spot' ? 'BYBIT_SPOT' : 'BYBIT';
}

function chartTickerFor(market: BybitMarket, symbol: string): string {
  const ticker = symbol.trim().toUpperCase();
  if (!ticker) return '';
  return market === 'spot' ? `BYBIT_SPOT:${ticker}` : `BYBIT:${ticker}`;
}

/**
 * Страница «Скальпинг → Bybit Twaps» (linear / spot).
 */
export function ScalpingBybitTwapsPage() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [market, setMarket] = useState<BybitMarket>(readMarket);
  const [selectedSymbol, setSelectedSymbol] = useTwapSelectedSymbol({ storageKey: SELECTED_SYMBOL_KEY });
  const initialFilters = useMemo(() => filterStorage.read(), []);
  const [minVolume, setMinVolume] = useState(initialFilters.minVolume);
  const [minDurationSec, setMinDurationSec] = useState(initialFilters.minDurationSec);
  const [minSizeUsdt, setMinSizeUsdt] = useState(initialFilters.minSizeUsdt);
  const [minListTwapCount, setMinListTwapCount] = useState(initialFilters.minListTwapCount);
  const [minListTurnoverUsdt, setMinListTurnoverUsdt] = useState(initialFilters.minListTurnoverUsdt);
  const [maxListTurnoverUsdt, setMaxListTurnoverUsdt] = useState(initialFilters.maxListTurnoverUsdt);
  const [minListChangePercent, setMinListChangePercent] = useState(initialFilters.minListChangePercent);
  const [maxListChangePercent, setMaxListChangePercent] = useState(initialFilters.maxListChangePercent);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const exchange = exchangeForMarket(market);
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
  const filtersResetKey = `${market}|${minVolume}|${minDurationSec}|${minSizeUsdt}`;
  const filtersActive =
    minVolume > 0 ||
    minDurationSec > 0 ||
    minSizeUsdt > 0 ||
    minListTwapCount > 0 ||
    minListTurnoverUsdt > 0 ||
    maxListTurnoverUsdt > 0 ||
    minListChangePercent != null ||
    maxListChangePercent != null;
  const chartTicker = selectedSymbol ? chartTickerFor(market, selectedSymbol) : '';

  useNotifyLiveCexTwaps(exchange, filters, !isMobile, filtersResetKey);

  const handleMarket = useCallback((next: string) => {
    const marketNext: BybitMarket = next === 'spot' ? 'spot' : 'linear';
    setMarket(marketNext);
    try {
      localStorage.setItem(MARKET_KEY, marketNext);
    } catch {
      // ignore
    }
  }, []);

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

  const marketTabs = useMemo(
    () => ({
      value: market,
      onValueChange: handleMarket,
      items: [
        { value: 'linear', label: t('scalpingBybitTwaps.futures') },
        { value: 'spot', label: t('scalpingBybitTwaps.spot') },
      ],
    }),
    [handleMarket, market, t],
  );

  const handleApplyFilters = (next: AsterTwapFiltersApplyPayload) => {
    setMinVolume(next.minVolume);
    setMinDurationSec(next.minDurationSec);
    setMinSizeUsdt(next.minSizeUsdt);
    setMinListTwapCount(next.minListTwapCount);
    setMinListTurnoverUsdt(next.minListTurnoverUsdt);
    setMaxListTurnoverUsdt(next.maxListTurnoverUsdt);
    setMinListChangePercent(next.minListChangePercent);
    setMaxListChangePercent(next.maxListChangePercent);
    filterStorage.write(next);
  };

  if (isMobile) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-sm text-muted-foreground">
        {t('scalpingBybitTwaps.desktopOnly')}
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-52px)] min-h-0 flex-col gap-1 overflow-hidden p-1">
      <div className="flex shrink-0 items-center gap-2 rounded-[2px] bg-card px-3 py-2">
        <h1 className="shrink-0 text-lg font-semibold text-foreground">{t('scalpingBybitTwaps.title')}</h1>
      </div>

      <div className="flex min-h-0 flex-1 gap-1">
        <CexTwapSymbolSidebar
          exchange={exchange}
          filters={filters}
          listViewFilter={listViewFilter}
          selectedSymbol={selectedSymbol}
          onSelect={setSelectedSymbol}
          filtersActive={filtersActive}
          onOpenFilters={() => setFiltersOpen(true)}
          marketTabs={marketTabs}
        />
        <CexTwapMainPanel
          exchange={exchange}
          selectedSymbol={selectedSymbol}
          filters={filters}
          chartTicker={chartTicker}
          listLabels={listLabels}
          instrumentFiltersPageKey={`scalping-bybit-twaps-${market}`}
          aboveChart={
            market === 'linear' ? (
              <BybitFuturesIndexCard symbol={selectedSymbol} enabled={Boolean(selectedSymbol)} />
            ) : undefined
          }
        />
      </div>

      <AsterTwapFiltersDialog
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
