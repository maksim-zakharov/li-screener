// @ts-nocheck
import React, { memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelLeft } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@max89701/react-bybit-uikit/button';
import type {
  AlorServerIceLevel,
  AlorServerSizeHit,
  AlorServerTwapPattern,
} from '../../api/private-ws/alor-moex.ws-client';
import { buildReplayAlgoChartMarkers } from '../../pages/BacktestingReplayPage/replay-algos';
import { CryptoArbsScalpingOrderbookWidget } from '../../CryptoArbs/components/CryptoArbsScalpingOrderbookWidget';
import { TWChart } from '../../components/TWChart';
import { resolveTwChartThemeColors, withAlpha } from '../../components/tw-chart-theme';
import {
  filterIcesByInstrumentFilters,
  filterPatternsByInstrumentFilters,
  filterSizesByInstrumentFilters,
} from './apply-instrument-twap-filters';
import { ScalpingOrderbookPaneHeader } from '../../CryptoArbs/components/ScalpingOrderbookPaneHeader';
import {
  resolveCexTwapFuturesExchange,
  resolveCexTwapOrderbookPanes,
  resolveCexTwapSpotExchange,
} from './cex-twap-orderbook';
import type { CexTwapSymbolListFilters } from './cex-twap-symbol-list';
import { TWAP_SYMBOL_QUERY_KEY } from './use-twap-selected-symbol';
import {
  filterCexTwapSymbolListRows,
  nextCexTwapSymbolSortState,
  readCexTwapSymbolSort,
  sortCexTwapSymbolRows,
  writeCexTwapSymbolSort,
  type CexTwapListViewFilter,
  type CexTwapSymbolSortKey,
  type CexTwapSymbolSortState,
} from './cex-twap-symbol-sort';
import type { TwapStatsExchange } from './futures-day-stats';
import { IceList } from './IceList';
import {
  createInstrumentTwapFiltersStorage,
  hasActiveInstrumentTwapFilters,
  type InstrumentTwapFilters,
} from './instrument-twap-filters';
import { isServerTwapLive } from './server-twap-live';
import { TwapBottomListHeader } from './TwapBottomListHeader';
import { TwapInstrumentFiltersDialog } from './TwapInstrumentFiltersDialog';
import { TwapListCanvas } from './TwapListCanvas';
import type { TwapListCanvasLabels } from './twap-list-canvas-draw';
import { TwapSymbolTable, type TwapSymbolMarketTabs } from './TwapSymbolTable';
import { useCexIces } from './use-cex-ices';
import { useCexTwapSelectedSlice } from './use-cex-twap-selected-slice';
import { useCexTwapSymbolList } from './use-cex-twap-symbol-list';
import { useFuturesDayStats } from './use-futures-day-stats';
import { useTwapChartData } from './use-twap-chart-overlays';
import type { TwapTransferPeer } from './twap-transfers';

/** Высота блока списков TWAP + Sizes под графиком. */
const LISTS_PANEL_HEIGHT_PX = 280;
/** Макс. строк в каждом нижнем списке (TWAP / Sizes / Ice) — самые свежие. */
const CEX_TWAP_BOTTOM_LIST_MAX = 100;
/** Ширина одного скальперского стакана справа от графика (как Stocks/MoexPage). */
const ORDERBOOK_PANE_WIDTH_CLASS = 'w-80';
const LIVE_TICK_MS = 1000;
const NO_FUNDING_EXCHANGES: string[] = [];
const EMPTY_TRANSFER_MAP: ReadonlyMap<string, TwapTransferPeer> = new Map();

let liveClockMs = Date.now();

function subscribeLiveClock(onStoreChange: () => void): () => void {
  const id = window.setInterval(() => {
    liveClockMs = Date.now();
    onStoreChange();
  }, LIVE_TICK_MS);
  return () => clearInterval(id);
}

function getLiveClockSnapshot(): number {
  return liveClockMs;
}

/** localStorage: свёрнут ли левый список тикеров на CEX TWAP. */
const CEX_TWAP_SYMBOL_LIST_COLLAPSED_KEY = 'scalping-cex-twaps-symbol-list-collapsed';

function readCexTwapSymbolListCollapsed(): boolean {
  try {
    return localStorage.getItem(CEX_TWAP_SYMBOL_LIST_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCexTwapSymbolListCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(CEX_TWAP_SYMBOL_LIST_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // ignore
  }
}

/** Левый список: только list-стор, без подписки на сырые sizes. */
export const CexTwapSymbolSidebar = memo(function CexTwapSymbolSidebar({
  exchange,
  filters,
  listViewFilter,
  selectedSymbol,
  onSelect,
  onOpenFilters,
  filtersActive = false,
  marketTabs,
}: {
  exchange: TwapStatsExchange;
  filters: CexTwapSymbolListFilters;
  /** Мин. TWAP и мин/макс оборот 24ч списка. */
  listViewFilter: CexTwapListViewFilter;
  selectedSymbol: string;
  onSelect: (symbol: string) => void;
  /** Открыть диалог фильтров. */
  onOpenFilters?: () => void;
  /** Есть ли активные фильтры. */
  filtersActive?: boolean;
  /** Underline-табы futures/spot в карточке списка. */
  marketTabs?: TwapSymbolMarketTabs;
}) {
  const { t } = useTranslation();
  const { rows, loading } = useCexTwapSymbolList(exchange, filters, true);
  const [searchParams] = useSearchParams();
  const hasSymbolQuery = Boolean((searchParams.get(TWAP_SYMBOL_QUERY_KEY) ?? '').trim());
  const [sort, setSort] = useState<CexTwapSymbolSortState>(() => readCexTwapSymbolSort(exchange));
  const [collapsed, setCollapsed] = useState(readCexTwapSymbolListCollapsed);

  useEffect(() => {
    setSort(readCexTwapSymbolSort(exchange));
  }, [exchange]);

  const sortedRows = useMemo(() => {
    const filtered = filterCexTwapSymbolListRows(rows, listViewFilter);
    return sortCexTwapSymbolRows(filtered, sort);
  }, [listViewFilter, rows, sort]);

  /**
   * Без `?symbol=` — fallback на первую строку списка.
   * С query — не подменяем (тикер из URL/storage остаётся, даже если его нет в отфильтрованном списке).
   */
  useEffect(() => {
    if (loading || sortedRows.length === 0 || hasSymbolQuery) return;
    if (!selectedSymbol || !sortedRows.some((row) => row.symbol === selectedSymbol)) {
      onSelect(sortedRows[0].symbol);
    }
  }, [hasSymbolQuery, loading, onSelect, selectedSymbol, sortedRows]);

  const handleSortColumn = useCallback(
    (key: CexTwapSymbolSortKey) => {
      setSort((prev) => {
        const next = nextCexTwapSymbolSortState(prev, key);
        writeCexTwapSymbolSort(exchange, next);
        return next;
      });
    },
    [exchange],
  );

  const setListCollapsed = useCallback((next: boolean) => {
    setCollapsed(next);
    writeCexTwapSymbolListCollapsed(next);
  }, []);

  if (collapsed) {
    return (
      <aside className="flex w-8 shrink-0 min-h-0 flex-col items-center overflow-hidden rounded-[2px] bg-card pt-1.5">
        <Button
          type="button"
          variant="icon"
          size="icon-sm"
          title={t('scalpingCexTwaps.showList')}
          aria-label={t('scalpingCexTwaps.showList')}
          onClick={() => setListCollapsed(false)}
        >
          <PanelLeft />
        </Button>
      </aside>
    );
  }

  return (
    <aside className="flex w-[430px] shrink-0 min-h-0 flex-col overflow-hidden rounded-[2px] bg-card">
      <TwapSymbolTable
        rows={sortedRows}
        selectedSymbol={selectedSymbol}
        onSelect={onSelect}
        sort={sort}
        onSortColumn={handleSortColumn}
        filtersActive={filtersActive}
        onOpenFilters={onOpenFilters}
        loading={loading}
        marketTabs={marketTabs}
        onHideList={() => setListCollapsed(true)}
      />
    </aside>
  );
});

/** График + нижние canvas: только срез выбранного тикера. */
export const CexTwapMainPanel = memo(function CexTwapMainPanel({
  exchange,
  selectedSymbol,
  filters,
  chartTicker,
  listLabels,
  instrumentFiltersPageKey,
  aboveChart,
}: {
  exchange: TwapStatsExchange;
  selectedSymbol: string;
  filters: CexTwapSymbolListFilters;
  chartTicker: string;
  listLabels: TwapListCanvasLabels;
  /** Ключ LS для фильтров по инструменту (`scalping-binance-twaps`). */
  instrumentFiltersPageKey: string;
  /** Опциональный блок над графиком (карточка инструмента и т.п.). */
  aboveChart?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const instrumentStorage = useMemo(
    () => createInstrumentTwapFiltersStorage(instrumentFiltersPageKey),
    [instrumentFiltersPageKey],
  );
  const [instrumentFilters, setInstrumentFilters] = useState<InstrumentTwapFilters>(() =>
    instrumentStorage.readSymbol(selectedSymbol),
  );
  const [instrumentFiltersOpen, setInstrumentFiltersOpen] = useState(false);

  useEffect(() => {
    setInstrumentFilters(instrumentStorage.readSymbol(selectedSymbol));
  }, [instrumentStorage, selectedSymbol]);

  const handleApplyInstrumentFilters = useCallback(
    (next: InstrumentTwapFilters) => {
      instrumentStorage.writeSymbol(selectedSymbol, next);
      setInstrumentFilters(next);
    },
    [instrumentStorage, selectedSymbol],
  );

  const slice = useCexTwapSelectedSlice(exchange, selectedSymbol, filters, true);
  const icesState = useCexIces(exchange, Boolean(selectedSymbol.trim()), selectedSymbol);

  const filteredPatterns = useMemo(
    () => filterPatternsByInstrumentFilters(slice.patterns, instrumentFilters),
    [instrumentFilters, slice.patterns],
  );
  const filteredSizes = useMemo(
    () => filterSizesByInstrumentFilters(slice.sizes, instrumentFilters),
    [instrumentFilters, slice.sizes],
  );
  const filteredIces = useMemo(
    () => filterIcesByInstrumentFilters(icesState.items, instrumentFilters),
    [instrumentFilters, icesState.items],
  );

  const { candles, algos } = useTwapChartData(chartTicker, slice.day, filteredPatterns, filteredSizes);

  /** Только TWAP-буквы; крупные сделки — через стандартные настройки графика (showLargeTrades). */
  const algoLetterMarkers = useMemo(() => {
    const colors = resolveTwChartThemeColors();
    return buildReplayAlgoChartMarkers(algos, candles, {
      buy: colors.success,
      sell: colors.destructive,
      buyFill: withAlpha(colors.success, 0.35),
      sellFill: withAlpha(colors.destructive, 0.35),
    });
  }, [algos, candles]);

  const filtersActive = hasActiveInstrumentTwapFilters(instrumentFilters);
  const orderbookPanes = useMemo(
    () => resolveCexTwapOrderbookPanes(exchange, selectedSymbol),
    [exchange, selectedSymbol],
  );
  const futuresExchange = resolveCexTwapFuturesExchange(exchange);
  const spotExchange = resolveCexTwapSpotExchange(exchange);
  /** Только 24ч % для шапок стаканов — без второго TWAP/sizes-стора. */
  const futuresDayStats = useFuturesDayStats(futuresExchange);
  const spotDayStats = useFuturesDayStats(spotExchange ?? futuresExchange, spotExchange != null);
  const changePercentByKind = useMemo(() => {
    const symbol = selectedSymbol.trim().toUpperCase();
    return {
      futures: futuresDayStats.get(symbol)?.changePercent ?? null,
      spot: spotExchange != null ? (spotDayStats.get(symbol)?.changePercent ?? null) : null,
    };
  }, [futuresDayStats, selectedSymbol, spotDayStats, spotExchange]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1">
        {slice.error ? (
          <div className="shrink-0 rounded-[2px] border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {slice.error}
          </div>
        ) : null}
        {aboveChart}
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-[2px] bg-card">
          {chartTicker ? (
            <div className="absolute inset-0">
              <TWChart
                key={chartTicker}
                ticker={chartTicker}
                height="100%"
                multiple={1}
                fundingExchanges={NO_FUNDING_EXCHANGES}
                algoLetterMarkers={algoLetterMarkers}
              />
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              {t('scalpingMoexTwaps.selectSymbol')}
            </div>
          )}
        </div>
        <CexTwapBottomLists
          patterns={filteredPatterns}
          sizes={filteredSizes}
          ices={filteredIces}
          listLabels={listLabels}
          loading={slice.loading || icesState.loading}
          filtersActive={filtersActive}
          onOpenFilters={selectedSymbol ? () => setInstrumentFiltersOpen(true) : undefined}
        />
      </div>
      <aside className="relative flex shrink-0 flex-row gap-1 overflow-hidden">
        {orderbookPanes.length === 0 ? (
          <div
            className={`flex h-full ${ORDERBOOK_PANE_WIDTH_CLASS} items-center justify-center rounded-[2px] bg-background p-3 text-center text-sm text-muted-foreground`}
          >
            {t('scalpingMoexTwaps.selectSymbol')}
          </div>
        ) : (
          orderbookPanes.map((pane) => (
            <div
              key={pane.kind}
              className={`flex ${ORDERBOOK_PANE_WIDTH_CLASS} min-h-0 shrink-0 flex-col overflow-hidden rounded-[2px] bg-background`}
            >
              <ScalpingOrderbookPaneHeader
                exchange={pane.leg.exchange}
                quoteSymbol={pane.leg.quoteSymbol}
                changePercent={
                  pane.kind === 'spot' ? changePercentByKind.spot : changePercentByKind.futures
                }
              />
              <div className="relative min-h-0 flex-1 overflow-hidden">
                <div className="absolute inset-0">
                  <CryptoArbsScalpingOrderbookWidget
                    exchange={pane.leg.exchange}
                    ticker={pane.leg.ticker}
                    quoteSymbol={pane.leg.quoteSymbol}
                    showHeader={false}
                  />
                </div>
              </div>
            </div>
          ))
        )}
      </aside>
      <TwapInstrumentFiltersDialog
        open={instrumentFiltersOpen}
        onOpenChange={setInstrumentFiltersOpen}
        symbol={selectedSymbol}
        values={instrumentFilters}
        usdtUnits
        onApply={handleApplyInstrumentFilters}
      />
    </div>
  );
});

/** Нижние canvas TWAP/Sizes/Ice со своим live-тиком (не трогает график). */
const CexTwapBottomLists = memo(function CexTwapBottomLists({
  patterns,
  sizes,
  ices,
  listLabels,
  loading,
  filtersActive = false,
  onOpenFilters,
}: {
  patterns: readonly AlorServerTwapPattern[];
  sizes: readonly AlorServerSizeHit[];
  ices: readonly AlorServerIceLevel[];
  listLabels: TwapListCanvasLabels;
  loading: boolean;
  filtersActive?: boolean;
  onOpenFilters?: () => void;
}) {
  const { t } = useTranslation();
  const nowMs = useSyncExternalStore(subscribeLiveClock, getLiveClockSnapshot, getLiveClockSnapshot);

  const sortedPatterns = useMemo(
    () =>
      [...patterns]
        .sort((left, right) => {
          const leftLive = isServerTwapLive(left, nowMs) ? 1 : 0;
          const rightLive = isServerTwapLive(right, nowMs) ? 1 : 0;
          if (leftLive !== rightLive) return rightLive - leftLive;
          return right.lastTime - left.lastTime;
        })
        .slice(0, CEX_TWAP_BOTTOM_LIST_MAX),
    [patterns, nowMs],
  );

  const sortedSizes = useMemo(
    () =>
      [...sizes]
        .sort((left, right) => right.timeMs - left.timeMs || right.qty - left.qty)
        .slice(0, CEX_TWAP_BOTTOM_LIST_MAX),
    [sizes],
  );

  const activeIces = useMemo(
    () =>
      ices
        .filter((item) => item.active)
        .sort((left, right) => right.appearedAtMs - left.appearedAtMs)
        .slice(0, CEX_TWAP_BOTTOM_LIST_MAX),
    [ices],
  );

  return (
    <div
      className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,12rem)] gap-1 overflow-hidden"
      style={{ height: LISTS_PANEL_HEIGHT_PX }}
    >
      <section className="flex min-h-0 min-w-0 flex-col gap-1 overflow-hidden rounded-[2px] bg-card p-2">
        <TwapBottomListHeader
          title={t('scalpingMoexTwaps.tabTwap')}
          count={sortedPatterns.length}
          filtersActive={filtersActive}
          onOpenFilters={onOpenFilters}
        />
        <div className="min-h-0 flex-1 overflow-hidden">
          <TwapListCanvas
            mode="twap"
            patterns={sortedPatterns}
            sizes={[]}
            nowMs={nowMs}
            transferByKey={EMPTY_TRANSFER_MAP}
            labels={listLabels}
            emptyMessage={loading ? undefined : t('scalpingMoexTwaps.empty')}
          />
        </div>
      </section>
      <section className="flex min-h-0 min-w-0 flex-col gap-1 overflow-hidden rounded-[2px] bg-card p-2">
        <TwapBottomListHeader
          title={t('scalpingMoexTwaps.tabSizes')}
          count={sortedSizes.length}
          filtersActive={filtersActive}
          onOpenFilters={onOpenFilters}
        />
        <div className="min-h-0 flex-1 overflow-hidden">
          <TwapListCanvas
            mode="sizes"
            patterns={[]}
            sizes={sortedSizes}
            nowMs={nowMs}
            transferByKey={EMPTY_TRANSFER_MAP}
            labels={listLabels}
            emptyMessage={loading ? undefined : t('scalpingMoexTwaps.sizesEmpty')}
          />
        </div>
      </section>
      <section className="flex min-h-0 min-w-0 flex-col gap-1 overflow-hidden rounded-[2px] bg-card p-2">
        <TwapBottomListHeader
          title={t('scalpingMoexTwaps.tabIces')}
          count={activeIces.length}
          filtersActive={filtersActive}
          onOpenFilters={onOpenFilters}
        />
        <div className="min-h-0 flex-1 overflow-hidden">
          <IceList
            items={activeIces}
            nowMs={nowMs}
            emptyMessage={loading ? undefined : t('scalpingMoexTwaps.icesEmpty')}
          />
        </div>
      </section>
    </div>
  );
});
