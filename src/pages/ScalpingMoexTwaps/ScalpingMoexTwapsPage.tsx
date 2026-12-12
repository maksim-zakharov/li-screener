// @ts-nocheck
import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useDataService } from '../../api/market-clients';
import { useIsMobile } from '../../useIsMobile';
import { useTwapSelectedSymbol } from './use-twap-selected-symbol';
import { TWChart } from '../../components/TWChart';
import { resolveTwChartThemeColors, withAlpha } from '../../components/tw-chart-theme';
import { buildReplayAlgoChartMarkers } from '../../pages/BacktestingReplayPage/replay-algos';
import { MoexScalpingOrderbookWidget } from '../ScalpingMoex/MoexScalpingOrderbookWidget';
import { useServerTwaps } from './use-server-twaps';
import { useServerIces } from './use-server-ices';
import { SCALPING_TWAP_SYMBOLS } from './twap-chart-algos';
import { mergeMoexScreenSymbols } from './moex-screen-symbols';
import { buildMoexTwapSymbolListRows } from './moex-twap-symbol-list';
import { useTwapChartData } from './use-twap-chart-overlays';
import { lookupMoexFortsSecurity } from '../../api/utils/moex-forts-securities-catalog';
import { CHART_ICE_BACKEND_SYMBOLS, chartTickerSupportsIce } from '../../components/TWChart/modules/chart-ice-constants/chart-ice-constants';
import { ensureStockLotsizesLoaded } from './stock-lotsizes';
import { getChartIceSetting, useChartIceSettingsStore } from '../../components/TWChart/modules/chart-ice-settings/chart-ice-settings';
import { buildChartIceOverlays, resolveChartIcePointSize } from '../../components/TWChart/modules/chart-ice-overlays/chart-ice-overlays';
import type { TWChartTrendlineOverlay } from '../../components/TWChart';
import { isServerTwapLive } from './server-twap-live';
import {
  EMPTY_INSTRUMENT_TWAP_FILTERS,
  hasActiveInstrumentTwapFilters,
  type InstrumentTwapFilters,
} from './instrument-twap-filters';
import { TwapBottomListHeader } from './TwapBottomListHeader';
import { TwapFiltersDialog } from './TwapFiltersDialog';
import { TwapInstrumentFiltersDialog } from './TwapInstrumentFiltersDialog';
import { TwapListCanvas } from './TwapListCanvas';
import { IceList } from './IceList';
import { TwapSymbolTable } from './TwapSymbolTable';
import { useNotifyLiveServerTwaps } from './use-notify-live-server-twaps';
import type { TwapListCanvasLabels } from './twap-list-canvas-draw';
import {
  DEFAULT_CEX_TWAP_SYMBOL_SORT,
  nextCexTwapSymbolSortState,
  sortCexTwapSymbolRows,
  type CexTwapSymbolSortKey,
  type CexTwapSymbolSortState,
} from './cex-twap-symbol-sort';
import {
  effectiveIceMinVolume,
  hasActiveTwapOrSizeFilters,
  passesIceMinVolume,
  passesSizeMinVolume,
  passesTwapMinDuration,
  passesTwapMinVolume,
  readIceMinVolumes,
  readSizeMinVolumes,
  readTwapMinDurationSec,
  readTwapMinVolumes,
  writeIceMinVolumes,
  writeSizeMinVolumes,
  writeTwapMinDurationSec,
  writeTwapMinVolumes,
  type IceMinVolumeBySymbol,
  type SizeMinVolumeBySymbol,
  type TwapMinVolumeBySymbol,
} from './twap-filters';
import { buildTwapTransferMap } from './twap-transfers';
import type { TwapFiltersApplyPayload } from './TwapFiltersDialog';

const SELECTED_SYMBOL_KEY = 'scalping-moex-twaps-symbol';
const SORT_STORAGE_KEY = 'scalping-moex-twaps-symbol-sort';
/** Ширина скальперского стакана справа от графика. */
const ORDERBOOK_PANEL_WIDTH_CLASS = 'w-80';

/** MOEX-тикеры регистрозависимы (`SI-12.26`) — только trim. */
function normalizeMoexTwapSymbol(raw: string): string {
  return raw.trim();
}
/** Тик часов для live-бейджей без новых WS-сообщений. */
const LIVE_TICK_MS = 1000;
/** Высота блока списков TWAP + Айсы + Sizes под графиком. */
const LISTS_PANEL_HEIGHT_PX = 280;
/** Стабильная ссылка: `fundingExchanges={[]}` на каждом рендере ломает memo в TWChart. */
const NO_FUNDING_EXCHANGES: string[] = [];

/**
 * Кэш «сейчас» для useSyncExternalStore.
 * getSnapshot обязан возвращать тот же Object.is-снимок между тиками —
 * иначе Date.now() на каждом рендере даёт Maximum update depth exceeded.
 */
let liveClockMs = Date.now();

/** Тик времени для пересчёта live-бейджей без новых WS-сообщений. */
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

function readMoexTwapSymbolSort(): CexTwapSymbolSortState {
  try {
    const raw = localStorage.getItem(SORT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CEX_TWAP_SYMBOL_SORT };
    const parsed = JSON.parse(raw) as Partial<CexTwapSymbolSortState>;
    const sortKey =
      parsed.sortKey === 'symbol' ||
      parsed.sortKey === 'twapCount' ||
      parsed.sortKey === 'sizeCount' ||
      parsed.sortKey === 'changePercent' ||
      parsed.sortKey === 'turnoverUsdt'
        ? parsed.sortKey
        : DEFAULT_CEX_TWAP_SYMBOL_SORT.sortKey;
    const sortDir = parsed.sortDir === 'asc' || parsed.sortDir === 'desc'
      ? parsed.sortDir
      : DEFAULT_CEX_TWAP_SYMBOL_SORT.sortDir;
    return { sortKey, sortDir };
  } catch {
    return { ...DEFAULT_CEX_TWAP_SYMBOL_SORT };
  }
}

function writeMoexTwapSymbolSort(state: CexTwapSymbolSortState): void {
  try {
    localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

/**
 * Страница «Скальпинг → Twaps & Sizes»: список слева + график + L/S маркеры.
 */
export function ScalpingMoexTwapsPage() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const dataService = useDataService();
  const { day, items, sizes, loading, error } = useServerTwaps();
  const [selectedSymbol, setSelectedSymbol] = useTwapSelectedSymbol({
    storageKey: SELECTED_SYMBOL_KEY,
    defaultSymbol: SCALPING_TWAP_SYMBOLS[0] ?? 'SI-12.26',
    normalize: normalizeMoexTwapSymbol,
  });
  const iceEnabled = chartTickerSupportsIce(selectedSymbol);
  const byTickerIce = useChartIceSettingsStore((state) => state.byTicker);
  const iceZonePoints = useMemo(
    () => getChartIceSetting(byTickerIce, selectedSymbol).zonePoints,
    [byTickerIce, selectedSymbol],
  );
  /** minstep выбранного фьючерса: зона ice = пункты тикера × шаг. */
  const [icePointSize, setIcePointSize] = useState(1);
  /** Инкремент после загрузки lotsize — пересчёт номиналов акций. */
  const [lotsVersion, setLotsVersion] = useState(0);
  useEffect(() => {
    void ensureStockLotsizesLoaded().then(() => setLotsVersion((v) => v + 1));
  }, []);
  useEffect(() => {
    if (!iceEnabled) {
      setIcePointSize(1);
      return;
    }
    let cancelled = false;
    void lookupMoexFortsSecurity(selectedSymbol).then((row) => {
      if (cancelled) return;
      setIcePointSize(resolveChartIcePointSize(row?.minstep));
    });
    return () => {
      cancelled = true;
    };
  }, [iceEnabled, selectedSymbol]);
  const { items: iceItems, loading: iceLoading } = useServerIces(true);
  const [minVolumeBySymbol, setMinVolumeBySymbol] = useState<TwapMinVolumeBySymbol>(readTwapMinVolumes);
  const [minDurationSec, setMinDurationSec] = useState(readTwapMinDurationSec);
  const [sizeMinVolumeBySymbol, setSizeMinVolumeBySymbol] = useState<SizeMinVolumeBySymbol>(readSizeMinVolumes);
  const [iceMinVolumeBySymbol, setIceMinVolumeBySymbol] = useState<IceMinVolumeBySymbol>(readIceMinVolumes);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [instrumentFiltersOpen, setInstrumentFiltersOpen] = useState(false);
  const [sort, setSort] = useState<CexTwapSymbolSortState>(readMoexTwapSymbolSort);
  const nowMs = useSyncExternalStore(subscribeLiveClock, getLiveClockSnapshot, getLiveClockSnapshot);

  const filteredItems = useMemo(
    () =>
      items.filter(
        (item) =>
          passesTwapMinVolume(item.volume, item.symbol, minVolumeBySymbol) &&
          passesTwapMinDuration(item.startTime, item.lastTime, minDurationSec),
      ),
    [items, minVolumeBySymbol, minDurationSec],
  );

  const filteredSizes = useMemo(
    () =>
      sizes.filter((hit) =>
        passesSizeMinVolume(hit.qty, hit.symbol, sizeMinVolumeBySymbol, {
          minPrice: hit.minPrice,
          maxPrice: hit.maxPrice,
        }),
      ),
    [sizes, sizeMinVolumeBySymbol, lotsVersion],
  );

  /** Известный экранный список + любые тикеры из snapshot, чтобы UI не прятал серверные данные. */
  const visibleSymbols = useMemo(
    () => mergeMoexScreenSymbols(SCALPING_TWAP_SYMBOLS, items, sizes, iceItems),
    [items, sizes, iceItems],
  );

  const symbolRows = useMemo(
    () =>
      buildMoexTwapSymbolListRows({
        symbols: visibleSymbols,
        items,
        sizes,
        filters: {
          minVolumeBySymbol,
          minDurationSec,
          sizeMinVolumeBySymbol,
        },
        nowMs,
      }),
    [visibleSymbols, items, sizes, minVolumeBySymbol, minDurationSec, sizeMinVolumeBySymbol, nowMs],
  );

  const sortedRows = useMemo(() => sortCexTwapSymbolRows(symbolRows, sort), [symbolRows, sort]);

  /** Пока snapshot грузится — оставляем тикер из query; после — fallback на первую строку. */
  useEffect(() => {
    if (loading || sortedRows.length === 0) return;
    if (!selectedSymbol || !sortedRows.some((row) => row.symbol === selectedSymbol)) {
      setSelectedSymbol(sortedRows[0]!.symbol);
    }
  }, [loading, sortedRows, selectedSymbol, setSelectedSymbol]);

  const filtersResetKey = useMemo(
    () =>
      `${visibleSymbols.map((symbol) => `${symbol}:${minVolumeBySymbol[symbol] ?? 0}`).join('|')}|d:${minDurationSec}|s:${visibleSymbols.map((symbol) => `${symbol}:${sizeMinVolumeBySymbol[symbol] ?? 0}`).join('|')}`,
    [visibleSymbols, minVolumeBySymbol, minDurationSec, sizeMinVolumeBySymbol],
  );

  useNotifyLiveServerTwaps(filteredItems, !loading, filtersResetKey);

  /** Переливы: buy на одном тикере + sell на другом, тот же объём, близкий старт. */
  const transferByKey = useMemo(() => buildTwapTransferMap(filteredItems), [filteredItems]);

  const selectedPatterns = useMemo(
    () => filteredItems.filter((item) => item.symbol === selectedSymbol),
    [filteredItems, selectedSymbol],
  );

  const selectedSizes = useMemo(
    () => filteredSizes.filter((hit) => hit.symbol === selectedSymbol),
    [filteredSizes, selectedSymbol],
  );

  /** Live сверху, затем по времени окончания (lastTime) — новые окончания выше. */
  const sortedSelectedPatterns = useMemo(
    () =>
      [...selectedPatterns].sort((a, b) => {
        const aLive = isServerTwapLive(a, nowMs) ? 1 : 0;
        const bLive = isServerTwapLive(b, nowMs) ? 1 : 0;
        if (aLive !== bLive) return bLive - aLive;
        return b.lastTime - a.lastTime;
      }),
    [selectedPatterns, nowMs],
  );

  const sortedSelectedSizes = useMemo(
    () => [...selectedSizes].sort((a, b) => b.timeMs - a.timeMs || b.qty - a.qty),
    [selectedSizes],
  );

  const selectedIces = useMemo(
    () =>
      iceItems.filter(
        (item) =>
          item.active &&
          item.symbol === selectedSymbol &&
          passesIceMinVolume(
            item.volume,
            iceMinVolumeBySymbol[item.symbol] ?? 0,
            item.symbol,
            item.price,
          ),
      ),
    [iceItems, selectedSymbol, iceMinVolumeBySymbol, lotsVersion],
  );

  const { candles, algos } = useTwapChartData(selectedSymbol, day, selectedPatterns, selectedSizes);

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

  const filtersActive = hasActiveTwapOrSizeFilters(
    minVolumeBySymbol,
    minDurationSec,
    sizeMinVolumeBySymbol,
    iceMinVolumeBySymbol,
  );

  /** На странице TWAP для SI/CNY — отрезки ice (старт+size → жив/умер). */
  const iceTrendlineOverlays = useMemo((): TWChartTrendlineOverlay[] => {
    if (!iceEnabled) return [];
    return buildChartIceOverlays({
      items: iceItems,
      setting: {
        enabled: true,
        minVolume: effectiveIceMinVolume(iceMinVolumeBySymbol[selectedSymbol] ?? 0, selectedSymbol),
        zonePoints: iceZonePoints,
        renderMode: 'tv',
      },
      chartTicker: selectedSymbol,
      nowMs,
      pointSize: icePointSize,
    });
  }, [iceEnabled, iceItems, selectedSymbol, nowMs, iceMinVolumeBySymbol, icePointSize, iceZonePoints]);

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

  const handleSortColumn = useCallback((key: CexTwapSymbolSortKey) => {
    setSort((prev) => {
      const next = nextCexTwapSymbolSortState(prev, key);
      writeMoexTwapSymbolSort(next);
      return next;
    });
  }, []);

  const handleApplyFilters = (next: TwapFiltersApplyPayload) => {
    setMinVolumeBySymbol(next.minVolumeBySymbol);
    writeTwapMinVolumes(next.minVolumeBySymbol);
    setMinDurationSec(next.minDurationSec);
    writeTwapMinDurationSec(next.minDurationSec);
    setSizeMinVolumeBySymbol(next.sizeMinVolumeBySymbol);
    writeSizeMinVolumes(next.sizeMinVolumeBySymbol);
    setIceMinVolumeBySymbol(next.iceMinVolumeBySymbol);
    writeIceMinVolumes(next.iceMinVolumeBySymbol);
  };

  const selectedInstrumentFilters = useMemo<InstrumentTwapFilters>(() => {
    if (!selectedSymbol) return { ...EMPTY_INSTRUMENT_TWAP_FILTERS };
    return {
      minTwapVolume: minVolumeBySymbol[selectedSymbol] ?? 0,
      minDurationSec,
      minSizeVolume: sizeMinVolumeBySymbol[selectedSymbol] ?? 0,
      minIceVolume: iceMinVolumeBySymbol[selectedSymbol] ?? 0,
    };
  }, [selectedSymbol, minVolumeBySymbol, minDurationSec, sizeMinVolumeBySymbol, iceMinVolumeBySymbol]);

  const selectedInstrumentFiltersActive = hasActiveInstrumentTwapFilters(selectedInstrumentFilters);
  const selectedSupportsIce = CHART_ICE_BACKEND_SYMBOLS.includes(selectedSymbol);

  const handleApplyInstrumentFilters = useCallback(
    (next: InstrumentTwapFilters) => {
      if (!selectedSymbol) return;
      const nextTwap = { ...minVolumeBySymbol, [selectedSymbol]: next.minTwapVolume };
      const nextSize = { ...sizeMinVolumeBySymbol, [selectedSymbol]: next.minSizeVolume };
      const nextIce = { ...iceMinVolumeBySymbol, [selectedSymbol]: next.minIceVolume };
      setMinVolumeBySymbol(nextTwap);
      writeTwapMinVolumes(nextTwap);
      setMinDurationSec(next.minDurationSec);
      writeTwapMinDurationSec(next.minDurationSec);
      setSizeMinVolumeBySymbol(nextSize);
      writeSizeMinVolumes(nextSize);
      setIceMinVolumeBySymbol(nextIce);
      writeIceMinVolumes(nextIce);
    },
    [selectedSymbol, minVolumeBySymbol, sizeMinVolumeBySymbol, iceMinVolumeBySymbol],
  );

  const openInstrumentFilters = useCallback(() => {
    if (!selectedSymbol) return;
    setInstrumentFiltersOpen(true);
  }, [selectedSymbol]);

  if (isMobile) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-sm text-muted-foreground">
        {t('scalpingMoexTwaps.desktopOnly')}
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-52px)] min-h-0 flex-col gap-1 overflow-hidden p-1">
      <div className="flex shrink-0 items-center gap-2 rounded-[2px] bg-card px-3 py-2">
        <h1 className="shrink-0 text-lg font-semibold text-foreground">{t('scalpingMoexTwaps.title')}</h1>
      </div>

      {error ? (
        <div className="shrink-0 rounded-[2px] border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 gap-1">
        <aside className="flex w-[370px] shrink-0 min-h-0 flex-col overflow-hidden rounded-[2px] bg-card">
          <TwapSymbolTable
            rows={sortedRows}
            selectedSymbol={selectedSymbol}
            onSelect={setSelectedSymbol}
            sort={sort}
            onSortColumn={handleSortColumn}
            showMarketStats={false}
            filtersActive={filtersActive}
            onOpenFilters={() => setFiltersOpen(true)}
            loading={loading}
          />
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1">
          <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-[2px] bg-card">
            {selectedSymbol ? (
              <div className="absolute inset-0">
                <TWChart
                  key={selectedSymbol}
                  ticker={selectedSymbol}
                  height="100%"
                  multiple={1}
                  fundingExchanges={NO_FUNDING_EXCHANGES}
                  algoLetterMarkers={algoLetterMarkers}
                  trendlineOverlays={iceTrendlineOverlays}
                />
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                {t('scalpingMoexTwaps.selectSymbol')}
              </div>
            )}
          </div>

          <div
            className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,12rem)_minmax(0,1fr)] gap-1 overflow-hidden"
            style={{ height: LISTS_PANEL_HEIGHT_PX }}
          >
            <section className="flex min-h-0 min-w-0 flex-col gap-1 overflow-hidden rounded-[2px] bg-card p-2">
              <TwapBottomListHeader
                title={t('scalpingMoexTwaps.tabTwap')}
                count={sortedSelectedPatterns.length}
                filtersActive={selectedInstrumentFiltersActive}
                onOpenFilters={openInstrumentFilters}
              />
              <div className="min-h-0 flex-1 overflow-hidden">
                <TwapListCanvas
                  mode="twap"
                  patterns={sortedSelectedPatterns}
                  sizes={[]}
                  nowMs={nowMs}
                  transferByKey={transferByKey}
                  labels={listLabels}
                  onTransferSymbolClick={setSelectedSymbol}
                  emptyMessage={loading ? undefined : t('scalpingMoexTwaps.empty')}
                />
              </div>
            </section>

            <section className="flex min-h-0 min-w-0 flex-col gap-1 overflow-hidden rounded-[2px] bg-card p-2">
              <TwapBottomListHeader
                title={t('scalpingMoexTwaps.tabIces')}
                count={selectedIces.length}
                filtersActive={selectedInstrumentFiltersActive}
                onOpenFilters={openInstrumentFilters}
              />
              <div className="min-h-0 flex-1 overflow-hidden">
                <IceList
                  items={selectedIces}
                  nowMs={nowMs}
                  emptyMessage={iceLoading ? undefined : t('scalpingMoexTwaps.icesEmpty')}
                />
              </div>
            </section>

            <section className="flex min-h-0 min-w-0 flex-col gap-1 overflow-hidden rounded-[2px] bg-card p-2">
              <TwapBottomListHeader
                title={t('scalpingMoexTwaps.tabSizes')}
                count={sortedSelectedSizes.length}
                filtersActive={selectedInstrumentFiltersActive}
                onOpenFilters={openInstrumentFilters}
              />
              <div className="min-h-0 flex-1 overflow-hidden">
                <TwapListCanvas
                  mode="sizes"
                  patterns={[]}
                  sizes={sortedSelectedSizes}
                  nowMs={nowMs}
                  transferByKey={transferByKey}
                  labels={listLabels}
                  onTransferSymbolClick={setSelectedSymbol}
                  emptyMessage={loading ? undefined : t('scalpingMoexTwaps.sizesEmpty')}
                />
              </div>
            </section>
          </div>
        </div>

        <aside
          className={`relative flex ${ORDERBOOK_PANEL_WIDTH_CLASS} shrink-0 flex-col overflow-hidden rounded-[2px] bg-background`}
        >
          {selectedSymbol ? (
            <MoexScalpingOrderbookWidget dataService={dataService ?? undefined} symbol={selectedSymbol} />
          ) : (
            <div className="flex h-full items-center justify-center p-3 text-center text-sm text-muted-foreground">
              {t('scalpingMoexTwaps.selectSymbol')}
            </div>
          )}
        </aside>
      </div>

      <TwapFiltersDialog
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        values={minVolumeBySymbol}
        minDurationSec={minDurationSec}
        sizeMinVolumes={sizeMinVolumeBySymbol}
        iceMinVolumes={iceMinVolumeBySymbol}
        onApply={handleApplyFilters}
      />
      <TwapInstrumentFiltersDialog
        open={instrumentFiltersOpen}
        onOpenChange={setInstrumentFiltersOpen}
        symbol={selectedSymbol}
        values={selectedInstrumentFilters}
        showIce={selectedSupportsIce}
        onApply={handleApplyInstrumentFilters}
      />
    </div>
  );
}
