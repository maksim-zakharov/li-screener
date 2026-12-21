import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Settings } from 'lucide-react';
import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import type { ReplayAlgoChartMarker } from '@/ClusterChart/replay-algo-types';
import {
  enrichGroupedAlgoMarksTooltipWithIce,
  formatGroupedAlgoMarksTooltip,
} from '@/ClusterChart/deps/components/chart-bar-marks';
import type { LargestSizeZone } from '@/ClusterChart/deps/components/chart-large-size-zones';
import { ChartPinnedMarkTooltip } from '@/ClusterChart/deps/components/TWChart/ChartPinnedMarkTooltip';
import type { ChartPinnedMarkTooltipState } from '@/ClusterChart/deps/components/TWChart/chart-pinned-mark-tooltip';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { MoexAlgoPattern } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import type { ScalpingOrderbookQtyFormat } from '@/ClusterChart/deps/Scalping/scalping-orderbook-draw';
import type { ScalpingOrderbookTradeCluster } from '@/ClusterChart/deps/Scalping/scalping-orderbook-types';
import type {
  ClusterChartPnlScale,
  ClusterChartPositionRow,
  ClusterChartPositionSegment,
} from './cluster-chart-position';
import { ClusterChartPositionDock } from './ClusterChartPositionDock';
import type { ClusterChartIcebergLevel } from './use-cluster-chart-icebergs';
import type { ClusterChartTrade } from './cluster-chart-types';
import {
  CanvasChartHost,
  nextCanvasChartPanOffset,
  resolveCanvasChartCursor,
  resolveCanvasChartDpr,
  type CanvasChartPriceRange,
} from '@/ClusterChart/deps/canvas-chart';
import { resolveClusterChartAutoFollowView } from './cluster-chart-autoscale';
import {
  CLUSTER_CHART_MIN_COL_WIDTH,
  CLUSTER_CHART_OI_H,
  CLUSTER_CHART_TIME_AXIS_H,
  CLUSTER_CHART_TWAP_LANES_DEFAULT,
  CLUSTER_CHART_TWAP_RESIZE_HIT_PX,
  CLUSTER_CHART_VOLUME_H,
  clampClusterChartOiH,
  clampClusterChartTwapLanes,
  clampClusterChartVolumeH,
  clusterChartSymbolShowsOiPanel,
  normalizeClusterChartBucketMs,
  resolveClusterChartFooterStack,
  resolveClusterChartIndicatorOverlayTops,
  resolveClusterChartLadderHeight,
  resolveClusterChartTwapGanttH,
  resolveClusterChartTwapLanesFromHeight,
  type ClusterChartColumn,
} from './cluster-chart-build';
import { ClusterChartTwapSettingsDialog } from './ClusterChartTwapSettingsDialog';
import {
  buildClusterChartLadder,
  resolveClusterChartRowLayout,
  clampClusterChartTapeW,
  CLUSTER_CHART_PANE_DIVIDER,
  CLUSTER_CHART_PRICE_AXIS_W,
  CLUSTER_CHART_PRICE_ROW_H_VISUAL_MIN as DRAW_PRICE_ROW_H_VISUAL_MIN,
  CLUSTER_CHART_TAPE_DIVIDER,
  CLUSTER_CHART_TAPE_W,
  hitTestClusterChartLiveLabel,
  paintClusterChart,
  resolveClusterChartHoverColumn,
  resolveClusterChartPaneLayout,
  resolveClusterChartPriceZoom,
  resolveClusterChartTheme,
  roundClusterChartPriceToTick,
  sliceClusterChartVisibleColumns,
} from './cluster-chart-draw';
import { resolveClusterChartDayMaxScroll } from './cluster-chart-today';
import { ClusterChartHud } from './ClusterChartHud';
import {
  hitTestClusterChartLargeTrade,
  type ClusterChartLargeTradePaintHit,
} from './cluster-chart-large-trades';
import {
  formatClusterChartIcebergTooltip,
  hitTestClusterChartIceberg,
  type ClusterChartIcebergPaintHit,
} from './cluster-chart-iceberg-hit';
import {
  CLUSTER_CHART_TAPE_RESIZE_HIT_PX,
  createClusterChartTapeAnimState,
} from './cluster-chart-tape';
import {
  computeClusterChartRulerMeasurement,
  drawClusterChartRuler,
  mapClusterChartPointerToRulerAnchor,
  resolveClusterChartRulerVisibleLayout,
  type ClusterChartRulerState,
} from './cluster-chart-ruler';
import { ClusterChartVolumeSettingsDialog } from './ClusterChartVolumeSettingsDialog';
import {
  CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT,
  type ClusterChartVolumeColorMode,
} from './cluster-chart-volume-settings';

/**
 * Мин. «логический» зум по цене, px.
 * Ниже {@link CLUSTER_CHART_PRICE_ROW_H_VISUAL_MIN} — строки не мельче, растёт агрегация тиков.
 */
export const CLUSTER_CHART_PRICE_ROW_H_MIN = 1;
/** Мин. высота строки на экране, px (дальше — агрегация объёмов). */
export const CLUSTER_CHART_PRICE_ROW_H_VISUAL_MIN = DRAW_PRICE_ROW_H_VISUAL_MIN;
/** Макс. высота строки цены при зуме, px. */
export const CLUSTER_CHART_PRICE_ROW_H_MAX = 48;
/** Макс. ширина колонки при зуме, px. */
const CLUSTER_CHART_COL_WIDTH_MAX = 96;

export interface ClusterChartCanvasProps {
  /** Столбики footprint */
  columns: readonly ClusterChartColumn[];
  /** Шаг цены */
  tick: number;
  /** ТФ бакета, мс */
  bucketMs: number;
  /** Центр лестницы */
  centerPrice: number | null;
  /** Сдвиг окна колонок в прошлое */
  scrollFromEnd: number;
  /** Ширина колонки, px (зум по времени) */
  colWidth: number;
  /** Высота строки цены, px (зум по цене) */
  priceRowH: number;
  /** Мин. объём ячейки / шариков ленты */
  minVolumeFilter: number;
  /** Строка фильтра для модалки настроек */
  minVolumeFilterInput?: string;
  /** Смена фильтра из модалки */
  onMinVolumeFilterInputChange?: (value: string) => void;
  /** Кластеры ленты принтов (как в стакане) */
  tapeClusters?: readonly ScalpingOrderbookTradeCluster[];
  /** Ширина ленты принтов, px */
  tapeW?: number;
  /** Цены визуальных уровней (Alt+H) */
  visualLevelPrices?: readonly number[];
  /** Alt+H — поставить/снять уровень на цене под курсором */
  onToggleVisualLevel?: (price: number) => void;
  /** Смена центра (drag) */
  onCenterPriceChange: (price: number) => void;
  /** Смена горизонтального сдвига (drag) */
  onScrollFromEndChange: (scroll: number) => void;
  /** Зум по времени */
  onColWidthChange: (width: number) => void;
  /** Зум по цене */
  onPriceRowHChange: (rowH: number) => void;
  /** Ресайз ширины ленты (drag разделителя) */
  onTapeWChange?: (tapeW: number) => void;
  /** Лента принтов включена (для HUD; ширина через tapeW=0 при выкл.) */
  tapeEnabled?: boolean;
  /** Вкл/выкл ленты принтов */
  onTapeEnabledChange?: (enabled: boolean) => void;
  /** Агрегация тиков ленты, мс */
  tapeAggregateMs?: number;
  /** Смена агрегации ленты */
  onTapeAggregateMsChange?: (ms: number) => void;
  /** Формат объёма ленты */
  tapeQtyFormat?: ScalpingOrderbookQtyFormat;
  /** Смена формата объёма ленты */
  onTapeQtyFormatChange?: (format: ScalpingOrderbookQtyFormat) => void;
  /** Мин. объём шарика ленты */
  tapeMinVolumeFilter?: number;
  /** Строка фильтра ленты для модалки */
  tapeMinVolumeFilterInput?: string;
  /** Смена фильтра ленты */
  onTapeMinVolumeFilterInputChange?: (value: string) => void;
  /** Скрывать тики ниже порога */
  tapeHideFilteredTicks?: boolean;
  /** Смена «скрывать отфильтрованные» */
  onTapeHideFilteredTicksChange?: (hide: boolean) => void;
  /** Док/HUD позиций */
  positionsEnabled?: boolean;
  /** Вкл/выкл позиций */
  onPositionsEnabledChange?: (enabled: boolean) => void;
  /** Таймлайн (тайминг) */
  timingEnabled?: boolean;
  /** Вкл/выкл тайминга */
  onTimingEnabledChange?: (enabled: boolean) => void;
  /** Подсветка айсбергов */
  icesEnabled?: boolean;
  /** Вкл/выкл айсбергов */
  onIcesEnabledChange?: (enabled: boolean) => void;
  /** Строка фильтра мин. объёма айс */
  iceMinVolumeFilterInput?: string;
  /** Смена фильтра айс */
  onIceMinVolumeFilterInputChange?: (value: string) => void;
  /** Айс по рынку */
  marketIcesEnabled?: boolean;
  /** Вкл/выкл айс по рынку */
  onMarketIcesEnabledChange?: (enabled: boolean) => void;
  /** Фильтр мин. объёма «айс по рынку» */
  marketIceMinVolumeFilterInput?: string;
  /** Смена фильтра «айс по рынку» */
  onMarketIceMinVolumeFilterInputChange?: (value: string) => void;
  /** Цены айсбергов для подсветки ячеек */
  icebergPrices?: readonly number[];
  /** Маркеры айсбергов со стороной (голубая заливка + цветной border; удар/Σ) */
  icebergMarks?: readonly {
    price: number;
    side?: 'bid' | 'ask';
    volume?: number;
    sweepVolume?: number;
    fromMs?: number;
    toMs?: number;
    sweepMinPrice?: number;
    sweepMaxPrice?: number;
  }[];
  /** TWAP для Gantt под объёмом */
  twapPatterns?: readonly MoexAlgoPattern[];
  /** Строка фильтра «объём в минуту» для модалки TWAP */
  twapMinVolumePerMinInput?: string;
  /** Смена фильтра TWAP из модалки */
  onTwapMinVolumePerMinInputChange?: (value: string) => void;
  /** Мин. объём TWAP в минуту (число); ниже — серый */
  twapMinVolumePerMin?: number;
  /** Число горизонтальных дорожек TWAP (1–10), по умолчанию 3 */
  twapLanes?: number;
  /** Ресайз высоты панели TWAP (drag верхней границы) */
  onTwapLanesChange?: (lanes: number) => void;
  /** Высота панели Vol, px */
  volumePanelH?: number;
  /** Ресайз высоты панели Vol */
  onVolumePanelHChange?: (heightPx: number) => void;
  /** Цвет бара Vol: свечка или дельта */
  volumeColorMode?: ClusterChartVolumeColorMode;
  /** Смена режима цвета бара Vol */
  onVolumeColorModeChange?: (mode: ClusterChartVolumeColorMode) => void;
  /** Высота панели OI, px */
  oiPanelH?: number;
  /** Ресайз высоты панели OI */
  onOiPanelHChange?: (heightPx: number) => void;
  /** Сегменты позиции (legacy canvas; не рисуются — док ниже) */
  positionSegments?: readonly ClusterChartPositionSegment[];
  /** Компактная строка PnL для HUD */
  positionRow?: ClusterChartPositionRow | null;
  /** Тикер для дока позиции */
  symbol?: string;
  /** Сделки дня (док позиции / таймлайн) */
  trades?: readonly ClusterChartTrade[];
  /** Market-ice уровни для дока позиции */
  marketIceLevels?: readonly ClusterChartIcebergLevel[];
  /** Крупные сделки для дока позиции */
  largeTradeSizes?: readonly AlorServerSizeHit[];
  /** Начало дня таймлайна, ms */
  positionDayFromMs?: number;
  /** Конец дня таймлайна, ms */
  positionDayToMs?: number;
  /** minstep / стоимость шага для PnL в доке */
  pnlScale?: ClusterChartPnlScale | null;
  /**
   * Видимое окно колонок (для подгрузки Alor «сегодня»).
   * fromMs/toMs — границы бакетов; null, если колонок нет.
   */
  onVisibleWindowChange?: (info: {
    /** Сколько колонок влезает на экран */
    visibleColumnCount: number;
    /** Начало первого видимого бакета, ms */
    fromMs: number | null;
    /** Конец последнего видимого бакета, ms */
    toMs: number | null;
  }) => void;
  /** Смена ТФ с HUD на графике */
  onBucketMsChange?: (bucketMs: number) => void;
  /** Маркеры крупных сделок L/S (настройки TV) */
  largeTradeMarkers?: readonly ReplayAlgoChartMarker[];
  /** Зоны крупнейших sizes */
  largeTradeZones?: readonly LargestSizeZone[];
  /** Тикер поддерживает крупные сделки */
  largeTradesAvailable?: boolean;
  /** Крупные включены */
  largeTradesEnabled?: boolean;
  /** Тумблер showLargeTrades */
  onLargeTradesEnabledChange?: (enabled: boolean) => void;
  /**
   * Стартовая загрузка без данных: не рисовать «Нет данных…»
   * (fullscreen-оверлей снаружи).
   */
  loading?: boolean;
  /** Фоновая догрузка — компактная подпись в HUD справа от OHLCV */
  loadingMore?: boolean;
  /** className */
  className?: string;
}

/**
 * Макс. сдвиг в прошлое по уже загруженным колонкам.
 */
export function resolveClusterChartLoadedMaxScroll(
  columnCount: number,
  visibleCount: number,
): number {
  return Math.max(0, columnCount - Math.max(1, visibleCount));
}

/**
 * Макс. scrollFromEnd: max(день по ТФ, загруженные колонки).
 * День — чтобы на «сегодня» можно было панорамировать в ещё не подгруженное прошлое;
 * loaded — чтобы исторический день / полный хвост колонок не резался по «now» другого дня.
 */
export function resolveMaxScroll(
  columnCount: number,
  visibleCount: number,
  bucketMs: number = 60_000,
  nowMs: number = Date.now(),
  dayStartMs?: number,
): number {
  const dayMax = resolveClusterChartDayMaxScroll(
    bucketMs,
    visibleCount,
    nowMs,
    dayStartMs,
  );
  const loadedMax = resolveClusterChartLoadedMaxScroll(columnCount, visibleCount);
  return Math.max(dayMax, loadedMax);
}

/**
 * Мин. scrollFromEnd: отрицательный = пустое место справа (~1 экран).
 */
export function resolveMinScroll(visibleCount: number): number {
  return -Math.max(1, Math.floor(Math.max(1, visibleCount)));
}

/**
 * Сколько колонок влезает в зону кластеров.
 */
function resolveVisibleColumnCount(
  cssWidth: number,
  colWidth: number,
  tapeW: number,
): number {
  const { clusterW } = resolveClusterChartPaneLayout(cssWidth, tapeW);
  return Math.max(1, Math.floor(clusterW / Math.max(1, colWidth)));
}

/**
 * Клампает scrollFromEnd: в прошлое — до начала дня, вправо — ~1 экран пустоты.
 * Дробный offset сохраняем (свободный pan из canvas-chart).
 */
export function clampScrollFromEnd(
  scroll: number,
  columnCount: number,
  visibleCount: number,
  bucketMs: number = 60_000,
  nowMs: number = Date.now(),
  dayStartMs?: number,
): number {
  const minScroll = resolveMinScroll(visibleCount);
  const rightPad = Math.max(0, -Math.floor(scroll));
  const dataCount = Math.max(1, visibleCount - rightPad);
  const maxScroll = resolveMaxScroll(
    columnCount,
    dataCount,
    bucketMs,
    nowMs,
    dayStartMs,
  );
  const value = Number.isFinite(scroll) ? scroll : 0;
  return Math.min(maxScroll, Math.max(minScroll, value));
}

/**
 * Canvas кластерного графика: [кластеры][лента][цена].
 */
export const ClusterChartCanvas: React.FC<ClusterChartCanvasProps> = ({
  columns,
  tick,
  bucketMs,
  centerPrice,
  scrollFromEnd,
  colWidth,
  priceRowH,
  minVolumeFilter,
  minVolumeFilterInput = '',
  onMinVolumeFilterInputChange,
  tapeClusters = [],
  tapeW = CLUSTER_CHART_TAPE_W,
  visualLevelPrices = [],
  onToggleVisualLevel,
  onCenterPriceChange,
  onScrollFromEndChange,
  onColWidthChange,
  onPriceRowHChange,
  onTapeWChange,
  tapeEnabled = true,
  onTapeEnabledChange,
  tapeAggregateMs = 200,
  onTapeAggregateMsChange,
  tapeQtyFormat = 'exact',
  onTapeQtyFormatChange,
  tapeMinVolumeFilter = 0,
  tapeMinVolumeFilterInput = '',
  onTapeMinVolumeFilterInputChange,
  tapeHideFilteredTicks = false,
  onTapeHideFilteredTicksChange,
  positionsEnabled = false,
  onPositionsEnabledChange,
  timingEnabled = false,
  onTimingEnabledChange,
  icesEnabled = false,
  onIcesEnabledChange,
  iceMinVolumeFilterInput = '',
  onIceMinVolumeFilterInputChange,
  marketIcesEnabled = false,
  onMarketIcesEnabledChange,
  marketIceMinVolumeFilterInput = '',
  onMarketIceMinVolumeFilterInputChange,
  icebergPrices = [],
  icebergMarks = [],
  twapPatterns = [],
  twapMinVolumePerMinInput = '',
  onTwapMinVolumePerMinInputChange,
  twapMinVolumePerMin = 0,
  twapLanes = CLUSTER_CHART_TWAP_LANES_DEFAULT,
  onTwapLanesChange,
  volumePanelH = CLUSTER_CHART_VOLUME_H,
  onVolumePanelHChange,
  volumeColorMode = CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT,
  onVolumeColorModeChange,
  oiPanelH = CLUSTER_CHART_OI_H,
  onOiPanelHChange,
  positionSegments = [],
  positionRow = null,
  symbol = '',
  trades = [],
  marketIceLevels = [],
  largeTradeSizes = [],
  positionDayFromMs = 0,
  positionDayToMs = 0,
  pnlScale = null,
  onVisibleWindowChange,
  onBucketMsChange,
  largeTradeMarkers = [],
  largeTradeZones = [],
  largeTradesAvailable = false,
  largeTradesEnabled = false,
  onLargeTradesEnabledChange,
  loading = false,
  loadingMore = false,
  className,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [twapSettingsOpen, setTwapSettingsOpen] = useState(false);
  const [volumeSettingsOpen, setVolumeSettingsOpen] = useState(false);
  /** bucketStartMs колонки под курсором; null = показать последнюю. */
  const [hoverBucketMs, setHoverBucketMs] = useState<number | null>(null);
  const hoverBucketMsRef = useRef<number | null>(null);
  const columnsRef = useRef(columns);
  const tickRef = useRef(tick);
  const bucketMsRef = useRef(bucketMs);
  const centerPriceRef = useRef(centerPrice);
  const scrollRef = useRef(scrollFromEnd);
  const colWidthRef = useRef(colWidth);
  const priceRowHRef = useRef(priceRowH);
  const minVolumeFilterRef = useRef(minVolumeFilter);
  const tapeClustersRef = useRef(tapeClusters);
  const tapeWRef = useRef(tapeW);
  const tapeQtyFormatRef = useRef(tapeQtyFormat);
  const tapeMinVolumeFilterRef = useRef(tapeMinVolumeFilter);
  const tapeHideFilteredTicksRef = useRef(tapeHideFilteredTicks);
  const visualLevelPricesRef = useRef(visualLevelPrices);
  const icebergPricesRef = useRef(icebergPrices);
  const icebergMarksRef = useRef(icebergMarks);
  const twapPatternsRef = useRef(twapPatterns);
  const twapMinVolumePerMinRef = useRef(twapMinVolumePerMin);
  const twapLanesRef = useRef(clampClusterChartTwapLanes(twapLanes));
  const volumePanelHRef = useRef(clampClusterChartVolumeH(volumePanelH));
  const volumeColorModeRef = useRef(volumeColorMode);
  const oiPanelHRef = useRef(clampClusterChartOiH(oiPanelH));
  const showOiPanelRef = useRef(clusterChartSymbolShowsOiPanel(symbol));
  const positionSegmentsRef = useRef(positionSegments);
  const largeTradeMarkersRef = useRef(largeTradeMarkers);
  const largeTradeZonesRef = useRef(largeTradeZones);
  const largeTradeHitsRef = useRef<ClusterChartLargeTradePaintHit[]>([]);
  const icebergHitsRef = useRef<ClusterChartIcebergPaintHit[]>([]);
  const hoveredIcebergEpisodeKeyRef = useRef<string | null>(null);
  const [pinnedMarkTooltip, setPinnedMarkTooltip] = useState<ChartPinnedMarkTooltipState | null>(
    null,
  );
  const pinnedMarkTooltipElRef = useRef<HTMLDivElement | null>(null);
  const [overlaySize, setOverlaySize] = useState({ width: 0, height: 0 });
  const onToggleVisualLevelRef = useRef(onToggleVisualLevel);
  const onCenterRef = useRef(onCenterPriceChange);
  const onScrollRef = useRef(onScrollFromEndChange);
  const onColWidthRef = useRef(onColWidthChange);
  const onPriceRowHRef = useRef(onPriceRowHChange);
  const onTapeWRef = useRef(onTapeWChange);
  const onTwapLanesRef = useRef(onTwapLanesChange);
  const onVolumePanelHRef = useRef(onVolumePanelHChange);
  const onOiPanelHRef = useRef(onOiPanelHChange);
  const onVisibleWindowRef = useRef(onVisibleWindowChange);
  /** Цена под курсором (для Alt+H). */
  const lastCrosshairPriceRef = useRef<number | null>(null);
  const lastVisibleWindowRef = useRef<{
    visibleColumnCount: number;
    fromMs: number | null;
    toMs: number | null;
  } | null>(null);
  const tapeAnimRef = useRef(createClusterChartTapeAnimState());
  const animRafRef = useRef<number | null>(null);
  /** Накопленный dx при drag (px → колонки). */
  /** Накопленный dy при drag (px → тики цены). */
  const priceAccRef = useRef(0);
  /** Перекрестие (css px) или null вне графика. */
  const crosshairRef = useRef<{ x: number; y: number } | null>(null);
  /** Левый Shift зажат — старт линейки. */
  const leftShiftRef = useRef(false);
  /** Активная линейка (Shift+ЛКМ). */
  const rulerStateRef = useRef<ClusterChartRulerState | null>(null);
  /** Ресайз ленты за разделитель кластеры|лента. */
  const tapeResizeDragRef = useRef(false);
  /** Ресайз footer-панели: volume | oi | twap. */
  const footerPanelResizeDragRef = useRef<'volume' | 'oi' | 'twap' | null>(null);
  /** Активен ли pan плота (для курсора L/S). */
  const plotDraggingRef = useRef(false);
  const drawRef = useRef<() => boolean>(() => false);
  const loadingRef = useRef(loading);
  /**
   * Авто-шкала цены: sticky range + fit над Vol/OI/TWAP, last не уходит под индикаторы.
   * Выключается вертикальным pan; double-click — снова вкл.
   */
  const autoPriceFollowRef = useRef(true);
  const stickyPriceRangeRef = useRef<CanvasChartPriceRange | null>(null);
  const stickyPriceRangeKeyRef = useRef('');

  columnsRef.current = columns;
  tickRef.current = tick;
  bucketMsRef.current = bucketMs;
  centerPriceRef.current = centerPrice;
  scrollRef.current = scrollFromEnd;
  colWidthRef.current = colWidth;
  priceRowHRef.current = priceRowH;
  minVolumeFilterRef.current = minVolumeFilter;
  tapeClustersRef.current = tapeClusters;
  tapeWRef.current = tapeW;
  tapeQtyFormatRef.current = tapeQtyFormat;
  tapeMinVolumeFilterRef.current = tapeMinVolumeFilter;
  tapeHideFilteredTicksRef.current = tapeHideFilteredTicks;
  visualLevelPricesRef.current = visualLevelPrices;
  icebergPricesRef.current = icebergPrices;
  icebergMarksRef.current = icebergMarks;
  twapPatternsRef.current = twapPatterns;
  twapMinVolumePerMinRef.current = twapMinVolumePerMin;
  twapLanesRef.current = clampClusterChartTwapLanes(twapLanes);
  volumePanelHRef.current = clampClusterChartVolumeH(volumePanelH);
  volumeColorModeRef.current = volumeColorMode;
  oiPanelHRef.current = clampClusterChartOiH(oiPanelH);
  showOiPanelRef.current = clusterChartSymbolShowsOiPanel(symbol);
  positionSegmentsRef.current = positionSegments;
  largeTradeMarkersRef.current = largeTradeMarkers;
  largeTradeZonesRef.current = largeTradeZones;
  onToggleVisualLevelRef.current = onToggleVisualLevel;
  onCenterRef.current = onCenterPriceChange;
  onScrollRef.current = onScrollFromEndChange;
  onColWidthRef.current = onColWidthChange;
  onPriceRowHRef.current = onPriceRowHChange;
  onTapeWRef.current = onTapeWChange;
  onTwapLanesRef.current = onTwapLanesChange;
  onVolumePanelHRef.current = onVolumePanelHChange;
  onOiPanelHRef.current = onOiPanelHChange;
  onVisibleWindowRef.current = onVisibleWindowChange;
  loadingRef.current = loading;

  const hudColumn = useMemo(() => {
    if (hoverBucketMs != null) {
      const found = columns.find((col) => col.bucketStartMs === hoverBucketMs);
      if (found) return found;
    }
    return columns.length ? columns[columns.length - 1]! : null;
  }, [columns, hoverBucketMs]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const scheduleAnim = (needFrame: boolean) => {
      if (!needFrame) {
        if (animRafRef.current != null) {
          cancelAnimationFrame(animRafRef.current);
          animRafRef.current = null;
        }
        return;
      }
      if (animRafRef.current != null) return;
      animRafRef.current = requestAnimationFrame(() => {
        animRafRef.current = null;
        drawRef.current();
      });
    };

    const tapeResizeHitAt = (clientX: number, clientY: number): boolean => {
      if (!(tapeWRef.current > 0) || !onTapeWRef.current) return false;
      const rect = wrap.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (y < 0 || y >= rect.height) return false;
      const { tapeLeft } = resolveClusterChartPaneLayout(rect.width, tapeWRef.current);
      return Math.abs(x - tapeLeft) <= CLUSTER_CHART_TAPE_RESIZE_HIT_PX;
    };

    const footerOpts = () => ({
      showOi: showOiPanelRef.current,
      volumeH: volumePanelHRef.current,
      oiH: oiPanelHRef.current,
    });

    const resolveFooterStackAt = (cssHeight: number) => {
      const twapH = resolveClusterChartTwapGanttH(twapLanesRef.current);
      const stack = resolveClusterChartFooterStack(twapH, footerOpts());
      const ladderH = resolveClusterChartLadderHeight(cssHeight, stack);
      const tops = resolveClusterChartIndicatorOverlayTops(ladderH, stack);
      return {
        twapH,
        stack,
        volumeTop: tops.volumeTop,
        oiTop: tops.oiTop,
        twapTop: tops.twapTop,
      };
    };

    const footerPanelResizeHitAt = (
      clientX: number,
      clientY: number,
    ): 'volume' | 'oi' | 'twap' | null => {
      const rect = wrap.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (x < 0 || x >= rect.width || y < 0 || y >= rect.height) return null;
      const { stack, volumeTop, oiTop, twapTop } = resolveFooterStackAt(rect.height);
      const hit = CLUSTER_CHART_TWAP_RESIZE_HIT_PX;
      if (onTwapLanesRef.current && Math.abs(y - twapTop) <= hit) return 'twap';
      if (
        showOiPanelRef.current &&
        onOiPanelHRef.current &&
        stack.oiH > 0 &&
        Math.abs(y - oiTop) <= hit
      ) {
        return 'oi';
      }
      if (onVolumePanelHRef.current && Math.abs(y - volumeTop) <= hit) return 'volume';
      return null;
    };

    const applyFooterPanelResizeFromPointer = (
      kind: 'volume' | 'oi' | 'twap',
      clientY: number,
    ) => {
      const rect = wrap.getBoundingClientRect();
      const y = clientY - rect.top;
      const cssH = Math.max(1, Math.floor(rect.height));
      const twapH = resolveClusterChartTwapGanttH(twapLanesRef.current);
      const stack = resolveClusterChartFooterStack(twapH, footerOpts());

      if (kind === 'twap') {
        if (!onTwapLanesRef.current) return;
        const nextH = cssH - CLUSTER_CHART_TIME_AXIS_H - y;
        const nextLanes = resolveClusterChartTwapLanesFromHeight(nextH);
        if (nextLanes === twapLanesRef.current) return;
        twapLanesRef.current = nextLanes;
        onTwapLanesRef.current(nextLanes);
        drawRef.current();
        return;
      }

      if (kind === 'oi') {
        if (!onOiPanelHRef.current || !showOiPanelRef.current) return;
        const nextH = cssH - twapH - CLUSTER_CHART_TIME_AXIS_H - y;
        const clamped = clampClusterChartOiH(nextH);
        if (clamped === oiPanelHRef.current) return;
        oiPanelHRef.current = clamped;
        onOiPanelHRef.current(clamped);
        drawRef.current();
        return;
      }

      if (!onVolumePanelHRef.current) return;
      const nextH = cssH - stack.oiH - twapH - CLUSTER_CHART_TIME_AXIS_H - y;
      const clamped = clampClusterChartVolumeH(nextH);
      if (clamped === volumePanelHRef.current) return;
      volumePanelHRef.current = clamped;
      onVolumePanelHRef.current(clamped);
      drawRef.current();
    };

    const applyTapeWFromPointer = (clientX: number) => {
      if (!onTapeWRef.current) return;
      const rect = wrap.getBoundingClientRect();
      const x = clientX - rect.left;
      // Левый край ленты = x → tapeW = width - axis - dividers - clusterW.
      const pane = resolveClusterChartPaneLayout(rect.width, tapeWRef.current);
      const nextTapeW = clampClusterChartTapeW(
        rect.width - pane.axisW - CLUSTER_CHART_PANE_DIVIDER - x,
        rect.width,
      );
      if (nextTapeW === tapeWRef.current) return;
      tapeWRef.current = nextTapeW;
      onTapeWRef.current(nextTapeW);
    };

    const panByPixels = (dxPx: number) => {
      const colW = Math.max(1, colWidthRef.current);
      if (!(colW > 0) || dxPx === 0) return;
      const cssW = wrap.getBoundingClientRect().width;
      const visible = resolveVisibleColumnCount(
        cssW,
        colWidthRef.current,
        tapeWRef.current,
      );
      const minScroll = resolveMinScroll(visible);
      const maxScroll = resolveMaxScroll(
        columnsRef.current.length,
        visible,
        bucketMsRef.current,
      );
      const next = clampScrollFromEnd(
        nextCanvasChartPanOffset({
          currentOffset: scrollRef.current,
          mouseDxPx: dxPx,
          slotPx: colW,
          minOffset: minScroll,
          maxOffset: maxScroll,
        }),
        columnsRef.current.length,
        visible,
        bucketMsRef.current,
      );
      if (next === scrollRef.current) return;
      scrollRef.current = next;
      onScrollRef.current(next);
      drawRef.current();
    };

    const zoomTimeAt = (anchorX: number, zoomIn: boolean) => {
      const rect = wrap.getBoundingClientRect();
      const cssW = rect.width;
      const { clusterW } = resolveClusterChartPaneLayout(cssW, tapeWRef.current);
      const oldColW = colWidthRef.current;
      const delta = zoomIn ? 4 : -4;
      const nextColW = Math.min(
        CLUSTER_CHART_COL_WIDTH_MAX,
        Math.max(CLUSTER_CHART_MIN_COL_WIDTH, oldColW + delta),
      );
      if (nextColW === oldColW) return;

      const oldVisible = resolveVisibleColumnCount(cssW, oldColW, tapeWRef.current);
      const newVisible = resolveVisibleColumnCount(cssW, nextColW, tapeWRef.current);
      const localX = Math.min(clusterW, Math.max(0, anchorX));
      const frac = clusterW > 0 ? localX / clusterW : 0;
      const cols = columnsRef.current;
      const oldPad = Math.max(0, -Math.floor(scrollRef.current));
      const oldHist = Math.max(0, Math.floor(scrollRef.current));
      const oldData = Math.max(1, oldVisible - oldPad);
      const oldStart = Math.max(0, cols.length - oldHist - oldData);
      const anchorIdx = Math.min(
        cols.length - 1,
        Math.max(0, oldStart + Math.floor(frac * oldData)),
      );
      const newStart = Math.min(
        Math.max(0, cols.length - newVisible),
        Math.max(0, anchorIdx - Math.floor(frac * newVisible)),
      );
      const newScroll = clampScrollFromEnd(
        cols.length - newVisible - newStart,
        cols.length,
        newVisible,
        bucketMsRef.current,
      );

      colWidthRef.current = nextColW;
      scrollRef.current = newScroll;
      onColWidthRef.current(nextColW);
      onScrollRef.current(newScroll);
      drawRef.current();
    };

    const zoomTimeFromDelta = (anchorX: number, deltaY: number) => {
      if (!(deltaY !== 0)) return;
      const steps = Math.max(1, Math.round(Math.abs(deltaY) / 100));
      const zoomIn = deltaY < 0;
      for (let i = 0; i < steps; i += 1) zoomTimeAt(anchorX, zoomIn);
    };

    /** ±100 deltaY ≈ ±2 px на базовый тик (непрерывно, без шагов). */
    const zoomPriceFromDelta = (deltaY: number) => {
      if (!(deltaY !== 0 && Number.isFinite(deltaY))) return;
      const next = Math.min(
        CLUSTER_CHART_PRICE_ROW_H_MAX,
        Math.max(
          CLUSTER_CHART_PRICE_ROW_H_MIN,
          priceRowHRef.current - (deltaY / 100) * 2,
        ),
      );
      if (!(Math.abs(next - priceRowHRef.current) > 1e-6)) return;
      priceRowHRef.current = next;
      onPriceRowHRef.current(next);
      drawRef.current();
    };

    const draw = (): boolean => {
      const rect = wrap.getBoundingClientRect();
      const cssW = Math.max(1, Math.floor(rect.width));
      const cssH = Math.max(1, Math.floor(rect.height));
      const dpr = resolveCanvasChartDpr(cssW, cssH);
      if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(cssH * dpr);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const theme = resolveClusterChartTheme();
      const twapH = resolveClusterChartTwapGanttH(twapLanesRef.current);
      const stack = resolveClusterChartFooterStack(twapH, {
        showOi: showOiPanelRef.current,
        volumeH: volumePanelHRef.current,
        oiH: oiPanelHRef.current,
      });
      const ladderH = resolveClusterChartLadderHeight(cssH, stack);
      const baseTick = tickRef.current > 0 ? tickRef.current : 1;

      const visibleColumnCount = resolveVisibleColumnCount(
        cssW,
        colWidthRef.current,
        tapeWRef.current,
      );
      const visibleCols = sliceClusterChartVisibleColumns(
        columnsRef.current,
        visibleColumnCount,
        scrollRef.current,
      );

      // Авто-follow цены, пока пользователь не сдвинул шкалу по Y.
      if (autoPriceFollowRef.current && visibleCols.length > 0) {
        const view = resolveClusterChartAutoFollowView({
          visibleCols,
          sticky: stickyPriceRangeRef.current,
          stickyKey: stickyPriceRangeKeyRef.current,
          panelHeightPx: ladderH,
          overlayHeightPx: stack.volumeH + stack.oiH + stack.twapH,
          baseTick,
          currentRowH: priceRowHRef.current,
          minRowH: CLUSTER_CHART_PRICE_ROW_H_MIN,
          maxRowH: CLUSTER_CHART_PRICE_ROW_H_MAX,
          scrollFromEnd: scrollRef.current,
          visibleColumnCount,
        });
        stickyPriceRangeRef.current = view.range;
        stickyPriceRangeKeyRef.current = view.key;
        if (Math.abs(view.rowH - priceRowHRef.current) > 1e-6) {
          priceRowHRef.current = view.rowH;
          onPriceRowHRef.current(view.rowH);
        }
        if (
          view.center != null &&
          (centerPriceRef.current == null ||
            Math.abs(view.center - centerPriceRef.current) > baseTick * 0.25)
        ) {
          centerPriceRef.current = view.center;
          onCenterRef.current(view.center);
        }
      }

      const priceZoom = resolveClusterChartPriceZoom({
        ladderHeight: ladderH,
        priceRowH: priceRowHRef.current,
        baseTick,
        visualMinRowH: CLUSTER_CHART_PRICE_ROW_H_VISUAL_MIN,
        logicMinRowH: CLUSTER_CHART_PRICE_ROW_H_MIN,
        logicMaxRowH: CLUSTER_CHART_PRICE_ROW_H_MAX,
      });
      let center = centerPriceRef.current;
      if (!(center != null && center > 0) && columnsRef.current.length) {
        const last = columnsRef.current[columnsRef.current.length - 1];
        center = last?.close ?? last?.open ?? null;
      }
      const ladder =
        center != null && center > 0
          ? buildClusterChartLadder(center, priceZoom.displayTick, priceZoom.rowCount)
          : [];

      // Цена под курсором для Alt+H.
      const cross = crosshairRef.current;
      if (cross && cross.y >= 0 && cross.y < ladderH && ladder.length && center != null) {
        const rowLayout = resolveClusterChartRowLayout(
          ladderH,
          ladder,
          priceZoom.visualRowH,
          center,
          priceZoom.displayTick,
        );
        let bestIdx = 0;
        let bestDist = Number.POSITIVE_INFINITY;
        for (let i = 0; i < rowLayout.length; i++) {
          const row = rowLayout[i];
          if (!row) continue;
          const cy = row.y + row.h / 2;
          const dist = Math.abs(cy - cross.y);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        const price = ladder[bestIdx]?.price;
        lastCrosshairPriceRef.current =
          price != null && price > 0
            ? roundClusterChartPriceToTick(price, priceZoom.displayTick)
            : null;
      }

      setOverlaySize((prev) =>
        prev.width === cssW && prev.height === cssH ? prev : { width: cssW, height: cssH },
      );

      const ruler = rulerStateRef.current;
      const tapeAnimating = paintClusterChart(ctx, {
        width: cssW,
        height: cssH,
        columns: columnsRef.current,
        ladder,
        tick: priceZoom.displayTick,
        baseTick,
        bucketMs: bucketMsRef.current,
        theme,
        colWidth: colWidthRef.current,
        scrollFromEnd: scrollRef.current,
        crosshair: ruler != null ? null : crosshairRef.current,
        minVolumeFilter: minVolumeFilterRef.current,
        tapeClusters: tapeClustersRef.current,
        tapeAnim: tapeAnimRef.current,
        tapeW: tapeWRef.current,
        tapeQtyFormat: tapeQtyFormatRef.current,
        tapeMinVolumeFilter: tapeMinVolumeFilterRef.current,
        tapeHideFilteredTicks: tapeHideFilteredTicksRef.current,
        visualLevelPrices: visualLevelPricesRef.current,
        icebergPrices: icebergPricesRef.current,
        icebergMarks: icebergMarksRef.current,
        twapPatterns: twapPatternsRef.current,
        twapMinVolumePerMin: twapMinVolumePerMinRef.current,
        twapH,
        showOiPanel: showOiPanelRef.current,
        volumePanelH: volumePanelHRef.current,
        volumeColorMode: volumeColorModeRef.current,
        oiPanelH: oiPanelHRef.current,
        positionSegments: positionSegmentsRef.current,
        largeTradeMarkers: largeTradeMarkersRef.current,
        largeTradeZones: largeTradeZonesRef.current,
        largeTradeHitsOut: largeTradeHitsRef.current,
        hoveredIcebergEpisodeKey: hoveredIcebergEpisodeKeyRef.current,
        icebergHitsOut: icebergHitsRef.current,
        rowHeightPx: priceZoom.visualRowH,
        centerPrice: center,
        showEmptyMessage: !loadingRef.current,
      });

      if (ruler != null && ladder.length && center != null) {
        const layout = resolveClusterChartRulerVisibleLayout({
          width: cssW,
          tapeW: tapeWRef.current,
          colWidth: colWidthRef.current,
          scrollFromEnd: scrollRef.current,
          columns: columnsRef.current,
        });
        if (layout.visible.length) {
          const measurement = computeClusterChartRulerMeasurement(
            ruler.start,
            ruler.end,
            columnsRef.current,
            bucketMsRef.current,
          );
          drawClusterChartRuler(ctx, {
            ruler: {
              start: ruler.start,
              cursor: ruler.cursor,
              measurement,
            },
            columns: layout.visible,
            drawLeft: layout.drawLeft,
            colW: layout.drawnColW,
            bucketMs: bucketMsRef.current,
            ladder,
            ladderHeight: ladderH,
            plotRight: layout.clusterW,
            rowHeightPx: priceZoom.visualRowH,
            centerPrice: center,
            tick: priceZoom.displayTick,
            cssWidth: cssW,
            cssHeight: cssH,
            theme,
          });
        }
      }

      const bucket = bucketMsRef.current > 0 ? bucketMsRef.current : 1;
      const fromMs = visibleCols[0]?.bucketStartMs ?? null;
      const lastStart = visibleCols[visibleCols.length - 1]?.bucketStartMs;
      const toMs = lastStart != null ? lastStart + bucket : null;
      const prev = lastVisibleWindowRef.current;
      if (
        !prev ||
        prev.visibleColumnCount !== visibleColumnCount ||
        prev.fromMs !== fromMs ||
        prev.toMs !== toMs
      ) {
        const next = { visibleColumnCount, fromMs, toMs };
        lastVisibleWindowRef.current = next;
        onVisibleWindowRef.current?.(next);
      }

      scheduleAnim(tapeAnimating);
      return tapeAnimating;
    };

    drawRef.current = draw;
    draw();
    const ro = new ResizeObserver(() => draw());
    ro.observe(wrap);

    const syncHoverColumn = (x: number) => {
      const { clusterW } = resolveClusterChartPaneLayout(
        wrap.getBoundingClientRect().width,
        tapeWRef.current,
      );
      const hover = resolveClusterChartHoverColumn({
        x,
        columns: columnsRef.current,
        clusterW,
        colWidth: colWidthRef.current,
        scrollFromEnd: scrollRef.current,
      });
      const nextKey = hover?.bucketStartMs ?? null;
      if (hoverBucketMsRef.current === nextKey) return;
      hoverBucketMsRef.current = nextKey;
      setHoverBucketMs(nextKey);
    };

    const resolveRulerMapContext = () => {
      const rect = wrap.getBoundingClientRect();
      const cssW = Math.max(1, Math.floor(rect.width));
      const cssH = Math.max(1, Math.floor(rect.height));
      const twapH = resolveClusterChartTwapGanttH(twapLanesRef.current);
      const stack = resolveClusterChartFooterStack(twapH, {
        showOi: showOiPanelRef.current,
        volumeH: volumePanelHRef.current,
        oiH: oiPanelHRef.current,
      });
      const ladderH = resolveClusterChartLadderHeight(cssH, stack);
      const baseTick = tickRef.current > 0 ? tickRef.current : 1;
      const priceZoom = resolveClusterChartPriceZoom({
        ladderHeight: ladderH,
        priceRowH: priceRowHRef.current,
        baseTick,
        visualMinRowH: CLUSTER_CHART_PRICE_ROW_H_VISUAL_MIN,
        logicMinRowH: CLUSTER_CHART_PRICE_ROW_H_MIN,
        logicMaxRowH: CLUSTER_CHART_PRICE_ROW_H_MAX,
      });
      let center = centerPriceRef.current;
      if (!(center != null && center > 0) && columnsRef.current.length) {
        const last = columnsRef.current[columnsRef.current.length - 1];
        center = last?.close ?? last?.open ?? null;
      }
      const ladder =
        center != null && center > 0
          ? buildClusterChartLadder(center, priceZoom.displayTick, priceZoom.rowCount)
          : [];
      return {
        width: cssW,
        height: cssH,
        ladder,
        tick: priceZoom.displayTick,
        rowHeightPx: priceZoom.visualRowH,
        centerPrice: center,
        twapH,
      };
    };

    const mapRulerAnchor = (x: number, y: number, clampToPlot: boolean) => {
      const ctx = resolveRulerMapContext();
      return mapClusterChartPointerToRulerAnchor({
        x,
        y,
        width: ctx.width,
        height: ctx.height,
        columns: columnsRef.current,
        ladder: ctx.ladder,
        tick: ctx.tick,
        bucketMs: bucketMsRef.current,
        colWidth: colWidthRef.current,
        scrollFromEnd: scrollRef.current,
        tapeW: tapeWRef.current,
        twapH: ctx.twapH,
        showOiPanel: showOiPanelRef.current,
        volumePanelH: volumePanelHRef.current,
        oiPanelH: oiPanelHRef.current,
        rowHeightPx: ctx.rowHeightPx,
        centerPrice: ctx.centerPrice,
        clampToPlot,
      });
    };

    const updateCrosshair = (clientX: number, clientY: number) => {
      const rect = wrap.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (rulerStateRef.current != null) {
        const end = mapRulerAnchor(x, y, true);
        const current = rulerStateRef.current;
        rulerStateRef.current = {
          start: current.start,
          end: end ?? current.end,
          cursor: { x, y },
        };
        crosshairRef.current = null;
        draw();
        return;
      }
      if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) {
        if (crosshairRef.current != null) {
          crosshairRef.current = null;
          draw();
        }
        if (hoverBucketMsRef.current != null) {
          hoverBucketMsRef.current = null;
          setHoverBucketMs(null);
        }
        return;
      }
      crosshairRef.current = { x, y };
      syncHoverColumn(x);
      draw();
    };

    const isHudTarget = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest('[data-slot="cluster-chart-hud"]') ||
          target.closest('[data-slot="cluster-chart-settings"]') ||
          target.closest('[data-slot="cluster-chart-twap-settings"]') ||
          target.closest('[data-slot="cluster-chart-volume-settings"]') ||
          target.closest('[data-slot="cluster-chart-size-tooltip"]'),
      );
    };

    const interactionHost = new CanvasChartHost({
      host: wrap,
      canvas: null,
      manageResize: false,
      manageCursor: true,
      getLayout: () => {
        const rect = wrap.getBoundingClientRect();
        const h = Math.max(1, rect.height);
        // Лестница до оси времени; индикаторы — оверлей, не ужимают price panel.
        const ladderH = resolveClusterChartLadderHeight(h, {
          timeH: CLUSTER_CHART_TIME_AXIS_H,
        });
        return {
          width: Math.max(1, rect.width),
          height: h,
          priceAxisWidth: CLUSTER_CHART_PRICE_AXIS_W,
          pricePanelBottom: ladderH,
          timeZoneH: CLUSTER_CHART_TIME_AXIS_H,
        };
      },
      resolveCursor: ({ dragMode, zone, x, y }) => {
        if (rulerStateRef.current != null) return 'crosshair';
        if (footerPanelResizeDragRef.current != null) return 'row-resize';
        if (tapeResizeDragRef.current) return 'col-resize';
        if (dragMode == null) {
          const rect = wrap.getBoundingClientRect();
          if (
            hitTestClusterChartLiveLabel({
              x,
              y,
              cssWidth: rect.width,
              cssHeight: rect.height,
              twapH: resolveClusterChartTwapGanttH(twapLanesRef.current),
              showOiPanel: showOiPanelRef.current,
              volumePanelH: volumePanelHRef.current,
              oiPanelH: oiPanelHRef.current,
            })
          ) {
            return 'pointer';
          }
          if (footerPanelResizeHitAt(rect.left + x, rect.top + y) != null) {
            return 'row-resize';
          }
          if (onTapeWRef.current && tapeResizeHitAt(rect.left + x, rect.top + y)) {
            return 'col-resize';
          }
        }
        if (dragMode == null && zone === 'plot') {
          if (hitTestClusterChartLargeTrade(largeTradeHitsRef.current, x, y)) {
            return 'pointer';
          }
          if (hitTestClusterChartIceberg(icebergHitsRef.current, x, y)) {
            return 'pointer';
          }
        }
        return resolveCanvasChartCursor({
          dragMode,
          onPriceScale: zone === 'price',
          onTimeScale: zone === 'time',
          rulerActive: false,
        });
      },
      onDragModeChange: (mode) => {
        plotDraggingRef.current = mode === 'pan';
        if (mode === 'pan') {
          priceAccRef.current = 0;
          if (hoveredIcebergEpisodeKeyRef.current != null) {
            hoveredIcebergEpisodeKeyRef.current = null;
            drawRef.current();
          }
        }
      },
      handlers: {
        shouldIgnoreTarget: isHudTarget,
        onTimeZoom: (deltaY, anchorX) => {
          setPinnedMarkTooltip(null);
          zoomTimeFromDelta(anchorX, deltaY);
        },
        onPriceZoom: (deltaY) => {
          setPinnedMarkTooltip(null);
          zoomPriceFromDelta(deltaY);
        },
        onPan: (dx, dy) => {
          if (dx !== 0) panByPixels(dx);
          if (dy !== 0) {
            // Ручной сдвиг по цене — выключаем авто-follow (как fixed scale после drag).
            autoPriceFollowRef.current = false;
            const baseTick = tickRef.current > 0 ? tickRef.current : 1;
            const center = centerPriceRef.current;
            if (center != null && center > 0) {
              const rect = wrap.getBoundingClientRect();
              const ladderH = resolveClusterChartLadderHeight(Math.floor(rect.height), {
                timeH: CLUSTER_CHART_TIME_AXIS_H,
              });
              const priceZoom = resolveClusterChartPriceZoom({
                ladderHeight: ladderH,
                priceRowH: priceRowHRef.current,
                baseTick,
                visualMinRowH: CLUSTER_CHART_PRICE_ROW_H_VISUAL_MIN,
                logicMinRowH: CLUSTER_CHART_PRICE_ROW_H_MIN,
                logicMaxRowH: CLUSTER_CHART_PRICE_ROW_H_MAX,
              });
              priceAccRef.current += dy;
              const steps = Math.trunc(priceAccRef.current / priceZoom.visualRowH);
              if (steps !== 0) {
                priceAccRef.current -= steps * priceZoom.visualRowH;
                const next = roundClusterChartPriceToTick(
                  center + steps * priceZoom.displayTick,
                  priceZoom.displayTick,
                );
                centerPriceRef.current = next;
                onCenterRef.current(next);
                drawRef.current();
              }
            }
          }
        },
        onDoubleClick: () => {
          autoPriceFollowRef.current = true;
          stickyPriceRangeRef.current = null;
          stickyPriceRangeKeyRef.current = '';
          rulerStateRef.current = null;
          drawRef.current();
        },
        onPointerDownExtra: (x, y, event) => {
          const rect = wrap.getBoundingClientRect();
          if (
            hitTestClusterChartLiveLabel({
              x,
              y,
              cssWidth: rect.width,
              cssHeight: rect.height,
              twapH: resolveClusterChartTwapGanttH(twapLanesRef.current),
              showOiPanel: showOiPanelRef.current,
              volumePanelH: volumePanelHRef.current,
              oiPanelH: oiPanelHRef.current,
            })
          ) {
            event.preventDefault();
            event.stopPropagation();
            setPinnedMarkTooltip(null);
            const visible = resolveVisibleColumnCount(
              rect.width,
              colWidthRef.current,
              tapeWRef.current,
            );
            const nextScroll = clampScrollFromEnd(
              0,
              columnsRef.current.length,
              visible,
              bucketMsRef.current,
            );
            scrollRef.current = nextScroll;
            onScrollRef.current(nextScroll);
            autoPriceFollowRef.current = true;
            stickyPriceRangeRef.current = null;
            stickyPriceRangeKeyRef.current = '';
            drawRef.current();
            return true;
          }
          const footerResizeKind = footerPanelResizeHitAt(rect.left + x, rect.top + y);
          if (footerResizeKind != null) {
            event.preventDefault();
            footerPanelResizeDragRef.current = footerResizeKind;
            setPinnedMarkTooltip(null);
            try {
              wrap.setPointerCapture(event.pointerId);
            } catch {
              // ignore
            }
            applyFooterPanelResizeFromPointer(footerResizeKind, rect.top + y);
            wrap.style.cursor = 'row-resize';
            return true;
          }
          if (onTapeWRef.current && tapeResizeHitAt(rect.left + x, rect.top + y)) {
            event.preventDefault();
            tapeResizeDragRef.current = true;
            setPinnedMarkTooltip(null);
            try {
              wrap.setPointerCapture(event.pointerId);
            } catch {
              // ignore
            }
            applyTapeWFromPointer(rect.left + x);
            wrap.style.cursor = 'col-resize';
            return true;
          }

          if (rulerStateRef.current != null) {
            event.preventDefault();
            event.stopPropagation();
            rulerStateRef.current = null;
            crosshairRef.current = { x, y };
            syncHoverColumn(x);
            draw();
            return true;
          }

          const onPriceAxis =
            x >= rect.width - CLUSTER_CHART_PRICE_AXIS_W &&
            y < rect.height - CLUSTER_CHART_TIME_AXIS_H;
          const onTimeAxis = y >= rect.height - CLUSTER_CHART_TIME_AXIS_H;
          if (leftShiftRef.current && !onPriceAxis && !onTimeAxis) {
            const anchor = mapRulerAnchor(x, y, false);
            if (anchor) {
              event.preventDefault();
              event.stopPropagation();
              setPinnedMarkTooltip(null);
              rulerStateRef.current = {
                start: anchor,
                end: anchor,
                cursor: { x, y },
              };
              crosshairRef.current = null;
              draw();
              return true;
            }
          }

          const sizeHit = hitTestClusterChartLargeTrade(largeTradeHitsRef.current, x, y);
          if (sizeHit) {
            event.preventDefault();
            event.stopPropagation();
            const priceEps =
              tickRef.current > 0 ? tickRef.current / 2 : 1e-9;
            const text = enrichGroupedAlgoMarksTooltipWithIce(
              formatGroupedAlgoMarksTooltip([sizeHit.marker]),
              icebergMarksRef.current,
              priceEps,
            );
            setPinnedMarkTooltip({
              id: `size:${sizeHit.marker.time}:${sizeHit.marker.letter}:${sizeHit.x}`,
              text,
              x: sizeHit.x,
              y: sizeHit.y,
            });
            return true;
          }

          const iceHit = hitTestClusterChartIceberg(icebergHitsRef.current, x, y);
          if (iceHit) {
            event.preventDefault();
            event.stopPropagation();
            const text = formatClusterChartIcebergTooltip(iceHit.mark);
            if (text) {
              setPinnedMarkTooltip({
                id: `ice:${iceHit.episodeKey}`,
                text,
                x: iceHit.left + iceHit.width / 2,
                y: iceHit.top + iceHit.height / 2,
              });
            }
            return true;
          }

          setPinnedMarkTooltip(null);

          const { clusterW, axisLeft } = resolveClusterChartPaneLayout(
            rect.width,
            tapeWRef.current,
          );
          // Лента — не pan; ось цены/времени отдаём host.
          if (x >= clusterW && x < axisLeft) return true;
          return false;
        },
        onPointerMove: (x, y) => {
          const rect = wrap.getBoundingClientRect();
          if (footerPanelResizeDragRef.current != null) {
            applyFooterPanelResizeFromPointer(
              footerPanelResizeDragRef.current,
              rect.top + y,
            );
            wrap.style.cursor = 'row-resize';
            return;
          }
          if (tapeResizeDragRef.current) {
            applyTapeWFromPointer(rect.left + x);
            wrap.style.cursor = 'col-resize';
            return;
          }
          const iceHit =
            plotDraggingRef.current || rulerStateRef.current != null
              ? null
              : hitTestClusterChartIceberg(icebergHitsRef.current, x, y);
          const nextHoverKey = iceHit?.episodeKey ?? null;
          if (nextHoverKey !== hoveredIcebergEpisodeKeyRef.current) {
            hoveredIcebergEpisodeKeyRef.current = nextHoverKey;
            drawRef.current();
          }
          updateCrosshair(rect.left + x, rect.top + y);
        },
        onPointerUp: (event) => {
          if (footerPanelResizeDragRef.current != null || tapeResizeDragRef.current) {
            footerPanelResizeDragRef.current = null;
            tapeResizeDragRef.current = false;
            if (event) {
              try {
                wrap.releasePointerCapture(event.pointerId);
              } catch {
                // ignore
              }
            }
          }
          plotDraggingRef.current = false;
          priceAccRef.current = 0;
        },
        onPointerLeave: () => {
          if (
            plotDraggingRef.current ||
            tapeResizeDragRef.current ||
            footerPanelResizeDragRef.current != null ||
            rulerStateRef.current != null
          ) {
            return;
          }
          const hadHover = hoveredIcebergEpisodeKeyRef.current != null;
          if (hadHover) hoveredIcebergEpisodeKeyRef.current = null;
          if (
            crosshairRef.current == null &&
            hoverBucketMsRef.current == null &&
            !hadHover
          ) {
            return;
          }
          crosshairRef.current = null;
          if (hoverBucketMsRef.current != null) {
            hoverBucketMsRef.current = null;
            setHoverBucketMs(null);
          }
          draw();
        },
      },
    });
    interactionHost.attach();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'ShiftLeft') leftShiftRef.current = true;

      const keyTarget = event.target as HTMLElement | null;
      const typingInField =
        keyTarget &&
        (keyTarget.tagName === 'INPUT' ||
          keyTarget.tagName === 'TEXTAREA' ||
          keyTarget.isContentEditable);
      if (typingInField) return;

      if (event.key === 'Escape') {
        setPinnedMarkTooltip(null);
        if (rulerStateRef.current != null) {
          rulerStateRef.current = null;
          drawRef.current();
        }
      }

      if (
        event.altKey &&
        (event.key === 'h' || event.key === 'H' || event.code === 'KeyH')
      ) {
        const price = lastCrosshairPriceRef.current;
        if (price != null && price > 0 && onToggleVisualLevelRef.current) {
          event.preventDefault();
          onToggleVisualLevelRef.current(price);
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'ShiftLeft') leftShiftRef.current = false;
    };

    const onWindowBlur = () => {
      leftShiftRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      ro.disconnect();
      if (animRafRef.current != null) {
        cancelAnimationFrame(animRafRef.current);
        animRafRef.current = null;
      }
      interactionHost.detach();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      drawRef.current = () => false;
    };
    // Host/listeners только на mount — иначе каждый scrollFromEnd рвёт pointer capture.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs держат актуальные props
  }, []);

  // Перерисовка при смене данных (без пересоздания interaction host).
  useEffect(() => {
    drawRef.current();
  }, [
    columns,
    tick,
    bucketMs,
    centerPrice,
    scrollFromEnd,
    colWidth,
    priceRowH,
    minVolumeFilter,
    tapeClusters,
    tapeW,
    tapeQtyFormat,
    tapeMinVolumeFilter,
    tapeHideFilteredTicks,
    visualLevelPrices,
    icebergPrices,
    icebergMarks,
    twapPatterns,
    twapMinVolumePerMin,
    twapLanes,
    volumePanelH,
    volumeColorMode,
    oiPanelH,
    positionSegments,
    largeTradeMarkers,
    largeTradeZones,
    loading,
  ]);

  const showPositionDock =
    (positionsEnabled || timingEnabled) &&
    Boolean(symbol.trim()) &&
    positionDayFromMs > 0 &&
    positionDayToMs > positionDayFromMs;

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div
        ref={wrapRef}
        className="relative min-h-0 flex-1"
        title="Shift+ЛКМ — линейка; повторный клик или Esc — снять; Alt+H — уровень"
      >
        <canvas ref={canvasRef} className="block h-full w-full touch-none" />
        <ClusterChartHud
          bucketMs={bucketMs}
          onBucketMsChange={(next) => {
            onBucketMsChange?.(normalizeClusterChartBucketMs(next));
          }}
          column={hudColumn}
          tick={tick}
          disabled={!onBucketMsChange}
          minVolumeFilterInput={minVolumeFilterInput}
          onMinVolumeFilterInputChange={onMinVolumeFilterInputChange}
          tapeEnabled={tapeEnabled}
          tapeW={tapeW}
          onTapeEnabledChange={onTapeEnabledChange}
          tapeAggregateMs={tapeAggregateMs}
          onTapeAggregateMsChange={onTapeAggregateMsChange}
          tapeQtyFormat={tapeQtyFormat}
          onTapeQtyFormatChange={onTapeQtyFormatChange}
          tapeMinVolumeFilterInput={tapeMinVolumeFilterInput}
          onTapeMinVolumeFilterInputChange={onTapeMinVolumeFilterInputChange}
          tapeHideFilteredTicks={tapeHideFilteredTicks}
          onTapeHideFilteredTicksChange={onTapeHideFilteredTicksChange}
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
          largeTradesAvailable={largeTradesAvailable}
          largeTradesEnabled={largeTradesEnabled}
          onLargeTradesEnabledChange={onLargeTradesEnabledChange}
          positionRow={positionRow}
          loadingMore={loadingMore}
        />
        {onTwapMinVolumePerMinInputChange ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-slot="cluster-chart-twap-settings"
            className="pointer-events-auto absolute z-20 size-6 rounded bg-transparent text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground"
            style={{
              // Правый край панели TWAP (= зона кластеров), не лента/ось.
              right:
                CLUSTER_CHART_PRICE_AXIS_W +
                CLUSTER_CHART_PANE_DIVIDER +
                (tapeW > 0 ? tapeW + CLUSTER_CHART_TAPE_DIVIDER : 0) +
                4,
              bottom:
                CLUSTER_CHART_TIME_AXIS_H +
                resolveClusterChartTwapGanttH(twapLanes) -
                24 -
                4,
            }}
            title="Настройки TWAP"
            aria-label="Настройки TWAP"
            onClick={(e) => {
              e.stopPropagation();
              setTwapSettingsOpen(true);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
            }}
          >
            <Settings className="size-3.5" />
          </Button>
        ) : null}
        <ClusterChartTwapSettingsDialog
          open={twapSettingsOpen}
          onOpenChange={setTwapSettingsOpen}
          values={{ minVolumePerMinInput: twapMinVolumePerMinInput }}
          onSave={(next) => {
            onTwapMinVolumePerMinInputChange?.(next.minVolumePerMinInput);
          }}
        />
        {onVolumeColorModeChange ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-slot="cluster-chart-volume-settings"
            className="pointer-events-auto absolute z-20 size-6 rounded bg-transparent text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground"
            style={{
              right:
                CLUSTER_CHART_PRICE_AXIS_W +
                CLUSTER_CHART_PANE_DIVIDER +
                (tapeW > 0 ? tapeW + CLUSTER_CHART_TAPE_DIVIDER : 0) +
                4,
              bottom:
                CLUSTER_CHART_TIME_AXIS_H +
                resolveClusterChartTwapGanttH(twapLanes) +
                (clusterChartSymbolShowsOiPanel(symbol) ? oiPanelH : 0) +
                volumePanelH -
                24 -
                4,
            }}
            title="Настройки объёма"
            aria-label="Настройки объёма"
            onClick={(e) => {
              e.stopPropagation();
              setVolumeSettingsOpen(true);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
            }}
          >
            <Settings className="size-3.5" />
          </Button>
        ) : null}
        <ClusterChartVolumeSettingsDialog
          open={volumeSettingsOpen}
          onOpenChange={setVolumeSettingsOpen}
          values={{ colorMode: volumeColorMode }}
          onSave={(next) => {
            onVolumeColorModeChange?.(next.colorMode);
          }}
        />
        {pinnedMarkTooltip && overlaySize.width > 0 && overlaySize.height > 0 ? (
          <div data-slot="cluster-chart-size-tooltip" className="pointer-events-none absolute inset-0 z-20">
            <ChartPinnedMarkTooltip
              state={pinnedMarkTooltip}
              rootWidth={overlaySize.width}
              rootHeight={overlaySize.height}
              elRef={pinnedMarkTooltipElRef}
            />
          </div>
        ) : null}
      </div>
      {showPositionDock ? (
        <ClusterChartPositionDock
          symbol={symbol}
          marketIceLevels={marketIcesEnabled ? marketIceLevels : []}
          largeTradeSizes={largeTradesEnabled ? largeTradeSizes : []}
          trades={trades}
          dayFromMs={positionDayFromMs}
          dayToMs={positionDayToMs}
          pnlScale={pnlScale}
          showTiming={timingEnabled}
          showPositions={positionsEnabled}
          className="border-t border-border/60 px-1"
        />
      ) : null}
    </div>
  );
};
