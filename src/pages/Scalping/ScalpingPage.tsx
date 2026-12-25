// @ts-nocheck
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import type { DateRange } from 'react-day-picker/dist/cjs/types/shared';
import {
  useGetMexcFuturesTickersQuery,
  useGetBybitFuturesTickersQuery,
  useGetBinanceFuturesTickersQuery,
  useGetGateFuturesTickersQuery,
  useGetOKXMarketTickersQuery,
  useGetBitgetFuturesTickersQuery,
  useGetKuCoinFuturesTickersQuery,
  useGetBingXFuturesTickersQuery,
  useGetOurbitFuturesTickersQuery,
  useGetBlofinFuturesTickersQuery,
  useGetBitMartFuturesTickersQuery,
  useGetHTXFuturesTickersQuery,
  useGetBitmexFuturesTickersQuery,
  useGetPhemexFuturesTickersQuery,
  useGetXTFuturesTickersQuery,
  useGetHyperliquidScalpingFuturesTickersQuery,
  useGetAsterFuturesTickersQuery,
  useGetHotcoinFuturesTickersQuery,
  useGetCoinwFuturesTickersQuery,
  useGetBackpackFuturesTickersQuery,
  useGetOrangexFuturesTickersQuery,
  useGetPionexFuturesTickersQuery,
  useGetLbankFuturesTickersQuery,
  useGetParadexFuturesTickersQuery,
  useGetApexOmniFuturesTickersQuery,
  useGetLighterFuturesTickersQuery,
  useGetMexcSpotTickersQuery,
  useGetOurbitSpotTickersQuery,
  useGetBybitSpotTickersQuery,
  useGetGateSpotTickersQuery,
  useGetBitmartSpotTickersQuery,
  useGetBingxSpotTickersQuery,
  useGetHtxSpotTickersQuery,
  useGetBinanceSpotTickersQuery,
  useGetBitgetSpotTickersQuery,
  useGetKuCoinSpotTickersQuery,
  useGetMexcContractDetailV2ListQuery,
  useGetMexcSpotExchangeInfoQuery,
  tickerFetchers,
} from '../../api/tickers.api';
import {
  fetchCoinwSpotTickers,
  fetchKrakenFuturesTickers,
  fetchOrangexSpotTickers,
  fetchVariationalFuturesTickers,
} from '../../api/exchange-futures-tickers.fetchers';
import { queryKeys } from '../../query/query-keys';
import type { MEXCContractDetailV2 } from '../../api/mexc.models';
import { useGetBybitBalanceQuery, useGetBybitClosedPnlQuery } from '../../api/trading.api';
import { useAppSelector } from '../../store';
import type { DataService } from '../../api/common/data.service';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@max89701/react-bybit-uikit/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@max89701/react-bybit-uikit/table';
import { TWChart } from '../../components/TWChart';
import { GridSizeSelectorButton } from '../../components/GridSizeSelectorButton';
import { exchangeImgMap } from '../../utils';
import { BookOpen, CalendarIcon, ChevronDownIcon, Filter, LineChart, List, Search, ShieldAlert, Star, X, Zap } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Calendar } from '@max89701/react-bybit-uikit/calendar';
import { useDateRangeDraft } from '@max89701/react-bybit-uikit/use-date-range-draft';
import { Popover, PopoverContent, PopoverTrigger } from '@max89701/react-bybit-uikit/popover';
import { Panel, PanelGroup, type ImperativePanelHandle } from 'react-resizable-panels';
import { CryptoArbsResizeHandleHorizontalBar, CryptoArbsResizeHandleVerticalBar } from '../../CryptoArbs/CryptoArbsDesktopResizableLayout';
import { CryptoArbsPortfolioTabsPanel, type CryptoArbsPortfolioTabSelection } from '../../CryptoArbs/components/CryptoArbsPortfolioTabsPanel';
import { useCollapsiblePortfolioBottomPanel } from '../../CryptoArbs/hooks/useCollapsiblePortfolioBottomPanel';
import type { ExchangeBalance } from '../../CryptoArbs/widgets/BalanceWidget';
import type { Position } from '../../CryptoArbs/widgets/PositionsWidget';
import { metaScalpService } from '../../api/metascalp.service';
import { toast } from 'sonner';
import { ScalpingFiltersDialog, type ScalpingFiltersDialogValues } from './ScalpingFiltersDialog';
import {
  isScalpingNatrTimeframe,
  rowMatchesMinMaxFilter,
  rowMatchesNatrFilter,
  rowMatchesTradeCountFilter,
  type ScalpingNatrTimeframe,
} from './scalping-natr';
import { useScalpingNatrMap, type ScalpingNatrTargetRow } from './use-scalping-natr';
import {
  EXCHANGES,
  SPOT_EXCHANGE_IDS,
  VALID_EXCHANGE_IDS,
  SCALPING_TICKERS_POLL_MS,
  SCALPING_TICKERS_POLL_OPTS,
  enrichScalpingListingDates,
  filterRowsByListingDaysMax,
  getChartTicker,
  hyperliquidScalpingSymbolsEqual,
  normalizeRows,
  parseChangePercentFilterInput,
  parseNatrPercentFilterInput,
  parseSpreadPercentFilterInput,
  parseVolumeFilterInput,
  supportsScalpingListingDate,
  type ExchangeId,
  type MarketType,
  type ScalpingRow,
} from './scalping-ticker-rows';
import { isScalpingSortKey, sortScalpingRows, type ScalpingSortDir, type ScalpingSortKey } from './scalping-sort';
import { ScalpingTickersTable, ScalpingVenueOptionLabel } from './ScalpingTickersTable';
import { CryptoArbsScalpingOrderbookWidget } from '../../CryptoArbs/components/CryptoArbsScalpingOrderbookWidget';
import { getTickerWithSuffix, quoteSymbolForArbLegMarket } from '../../api/utils/tickers';

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@max89701/react-bybit-uikit/chart';
import { CartesianGrid, Line, LineChart as RechartsLineChart, ReferenceLine, XAxis, YAxis } from 'recharts';
import { useDataService } from '../../api/market-clients';

const DESKTOP_MIN_WIDTH = 768;

const SCALPING_STORAGE_KEY = 'scalping-settings';
const SCALPING_FAVORITES_KEY = 'scalping-favorite-tickers';
const SCALPING_METASCALP_LINKS_KEY = 'scalping-metascalp-links';
/** Сохранённые номера окон MetaScalp (линковки) для пакетной отправки из избранного. */
const SCALPING_METASCALP_BINDING_PRESET_KEY = 'scalping-metascalp-binding-preset-tags';
const SCALPING_METASCALP_PRESET_TAGS_MAX = 32;
const SCALPING_METASCALP_BATCH_DELAY_MS = 80;

/** Кэш дат листинга main perp HL (первая свеча): долгий, т.к. много candleSnapshot. */

type GridSize = { rows: number; cols: number };

type ListMode = 'all' | 'favorites' | 'risk';
type ListRowsMode = 'all' | 'favorites';

type SortKey = ScalpingSortKey;
type SortDir = ScalpingSortDir;

const SCALPING_FILTER_INPUT_MAX_LEN = 64;

interface FavoriteEntry {
  exchange: ExchangeId;
  market: MarketType;
  symbol: string;
}

type RiskManagerExchangeId = 'bybit';
type RiskDatePreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

interface RiskManagerDealRow {
  id: string;
  exchange: RiskManagerExchangeId;
  symbol: string;
  side: string;
  size: number;
  volumeUsdt: number;
  percent: number;
  pnl: number;
  entryPrice: number;
  exitPrice: number;
  closedAtMs: number;
}

interface RiskManagerEquityPoint {
  label: string;
  equity: number;
  equityPositive: number | null;
  equityNegative: number | null;
}

/** Агрегированная статистика по закрытым сделкам за выбранный период (риск-менеджер). */
interface RiskManagerClosedDealStats {
  /** Винрейт: доля прибыльных сделок от общего числа, % */
  winRatePercent: number;
  /** Количество прибыльных сделок (PnL > 0) */
  profitableTrades: number;
  /** Количество убыточных сделок (PnL < 0) */
  losingTrades: number;
  /** Сумма прибыли по прибыльным сделкам, USDT */
  totalProfitUsdt: number;
  /** Сумма убытков по убыточным сделкам (отрицательное число), USDT */
  totalLossUsdt: number;
  /** Средняя прибыль на одну прибыльную сделку, USDT */
  avgProfitUsdt: number;
  /** Средний убыток на одну убыточную сделку (отрицательное число), USDT */
  avgLossUsdt: number;
}

const RISK_MANAGER_EXCHANGES: { id: RiskManagerExchangeId; label: string }[] = [{ id: 'bybit', label: 'Bybit' }];

function getRiskManagerExchangeImgKey(exchangeId: RiskManagerExchangeId): string {
  return EXCHANGES.find((item) => item.id === exchangeId)?.imgKey ?? 'BYBIT';
}

function favoriteStorageKey(f: FavoriteEntry): string {
  return `${f.exchange}|${f.market}|${f.symbol}`;
}

function rowStorageKey(r: ScalpingRow): string {
  return favoriteStorageKey({ exchange: r.exchange, market: r.market, symbol: r.symbol });
}

function loadFavorites(): FavoriteEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SCALPING_FAVORITES_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    return arr
      .map((x) => x as FavoriteEntry)
      .filter((f) => VALID_EXCHANGE_IDS.has(f.exchange) && (f.market === 'futures' || f.market === 'spot') && typeof f.symbol === 'string');
  } catch {
    return [];
  }
}

function saveFavorites(list: FavoriteEntry[]) {
  try {
    localStorage.setItem(SCALPING_FAVORITES_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function loadMetaScalpBindings(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SCALPING_METASCALP_LINKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') {
        result[key] = value.slice(0, SCALPING_FILTER_INPUT_MAX_LEN);
      }
    }
    return result;
  } catch {
    return {};
  }
}

/** Нормализация номера линковки MetaScalp: только цифры, 1–8 знаков. */
function normalizeMetaScalpBindingTag(raw: string): string | null {
  const t = raw.trim();
  if (!/^\d{1,8}$/.test(t)) return null;
  return t;
}

function loadMetaScalpBindingPresetTags(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SCALPING_METASCALP_BINDING_PRESET_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const n = normalizeMetaScalpBindingTag(item);
      if (n && !out.includes(n)) out.push(n);
      if (out.length >= SCALPING_METASCALP_PRESET_TAGS_MAX) break;
    }
    return out;
  } catch {
    return [];
  }
}

function buildVenueOptions(): { value: string; exchangeId: ExchangeId; market: MarketType; imgKey: string; name: string }[] {
  const out: { value: string; exchangeId: ExchangeId; market: MarketType; imgKey: string; name: string }[] = [];
  for (const ex of EXCHANGES) {
    if (SPOT_EXCHANGE_IDS.includes(ex.id)) {
      out.push({
        value: `${ex.id}|spot`,
        exchangeId: ex.id,
        market: 'spot',
        imgKey: ex.imgKey,
        name: ex.label,
      });
    }
    out.push({
      value: `${ex.id}|futures`,
      exchangeId: ex.id,
      market: 'futures',
      imgKey: ex.imgKey,
      name: ex.label,
    });
  }
  return out;
}

const VENUE_OPTIONS = buildVenueOptions();

function parseVenueValue(v: string): { exchange: ExchangeId; market: MarketType } {
  const [ex, m] = v.split('|');
  const exchange = VALID_EXCHANGE_IDS.has(ex as ExchangeId) ? (ex as ExchangeId) : 'mexc';
  const market = m === 'spot' ? 'spot' : 'futures';
  return { exchange, market };
}

function formatVenueValue(exchange: ExchangeId, market: MarketType): string {
  return `${exchange}|${market}`;
}

function loadScalpingSettings(): {
  venueValue: string;
  gridSize: GridSize;
  listMode: ListMode;
  /** Лёгкий график (TWChart `small`): меньше панелей и тулбаров. */
  chartSmall: boolean;
  /** Показать canvas-стакан справа от графика (по умолчанию выкл.). */
  showOrderbook: boolean;
  sortKey: SortKey;
  sortDir: SortDir;
  volumeMinInput: string;
  volumeMaxInput: string;
  changePercentMinInput: string;
  changePercentMaxInput: string;
  spreadMinInput: string;
  spreadMaxInput: string;
  tickerSearchInput: string;
  natrTf: ScalpingNatrTimeframe;
  natrMinInput: string;
  natrMaxInput: string;
  windowTurnoverMinInput: string;
  windowTurnoverMaxInput: string;
  windowTradeCountMinInput: string;
  windowTradeCountMaxInput: string;
  listingDaysMaxInput: string;
} {
  const defaults = {
    venueValue: formatVenueValue('mexc', 'futures'),
    gridSize: { rows: 1, cols: 1 } as GridSize,
    listMode: 'all' as ListMode,
    chartSmall: true,
    showOrderbook: true,
    sortKey: 'volume24hUsdt' as SortKey,
    sortDir: 'desc' as SortDir,
    volumeMinInput: '',
    volumeMaxInput: '',
    changePercentMinInput: '',
    changePercentMaxInput: '',
    spreadMinInput: '',
    spreadMaxInput: '',
    tickerSearchInput: '',
    natrTf: '1m' as ScalpingNatrTimeframe,
    natrMinInput: '',
    natrMaxInput: '',
    windowTurnoverMinInput: '',
    windowTurnoverMaxInput: '',
    windowTradeCountMinInput: '',
    windowTradeCountMaxInput: '',
    listingDaysMaxInput: '',
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(SCALPING_STORAGE_KEY);
    if (!raw) return defaults;
    const data = JSON.parse(raw) as Record<string, unknown>;
    const venueValue = typeof data.venueValue === 'string' ? data.venueValue : defaults.venueValue;
    const g = data.gridSize as { rows?: number; cols?: number } | undefined;
    const rows = typeof g?.rows === 'number' && g.rows >= 1 && g.rows <= 10 ? g.rows : defaults.gridSize.rows;
    const cols = typeof g?.cols === 'number' && g.cols >= 1 && g.cols <= 10 ? g.cols : defaults.gridSize.cols;
    const listMode: ListMode = data.listMode === 'favorites' ? 'favorites' : data.listMode === 'risk' ? 'risk' : 'all';
    const chartSmall = typeof data.chartSmall === 'boolean' ? data.chartSmall : defaults.chartSmall;
    const showOrderbook = typeof data.showOrderbook === 'boolean' ? data.showOrderbook : defaults.showOrderbook;
    const sortKeyRaw = data.sortKey;
    const sortKey = isScalpingSortKey(sortKeyRaw) ? sortKeyRaw : defaults.sortKey;
    const sortDir: SortDir = data.sortDir === 'asc' || data.sortDir === 'desc' ? data.sortDir : defaults.sortDir;
    const clip = (v: unknown): string => (typeof v === 'string' ? v.slice(0, SCALPING_FILTER_INPUT_MAX_LEN) : '');
    return {
      venueValue,
      gridSize: { rows, cols },
      listMode,
      chartSmall,
      showOrderbook,
      sortKey,
      sortDir,
      volumeMinInput: clip(data.volumeMinInput),
      volumeMaxInput: clip(data.volumeMaxInput),
      changePercentMinInput: clip(data.changePercentMinInput),
      changePercentMaxInput: clip(data.changePercentMaxInput),
      spreadMinInput: clip(data.spreadMinInput),
      spreadMaxInput: clip(data.spreadMaxInput),
      tickerSearchInput: clip(data.tickerSearchInput),
      natrTf: isScalpingNatrTimeframe(data.natrTf) ? data.natrTf : defaults.natrTf,
      natrMinInput: clip(data.natrMinInput),
      natrMaxInput: clip(data.natrMaxInput),
      windowTurnoverMinInput: clip(data.windowTurnoverMinInput),
      windowTurnoverMaxInput: clip(data.windowTurnoverMaxInput),
      windowTradeCountMinInput: clip(data.windowTradeCountMinInput),
      windowTradeCountMaxInput: clip(data.windowTradeCountMaxInput),
      listingDaysMaxInput: clip(data.listingDaysMaxInput),
    };
  } catch {
    return defaults;
  }
}

function symbolToBaseTicker(rawSymbol: string): string {
  return (
    rawSymbol
      .replace(/_USDT$/i, '')
      .replace(/-USDT-SWAP$/i, '')
      .replace(/-USDT$/i, '')
      .replace(/USDT$/i, '')
      .trim() || rawSymbol
  );
}

function exchangeIdToTradingLabel(id: ExchangeId): string {
  return EXCHANGES.find((e) => e.id === id)?.tvExchange ?? id.toUpperCase();
}

function parseRiskManagerNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const n = Number.parseFloat(raw);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function formatRiskManagerCompactAmount(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  if (abs >= 100) return value.toFixed(0);
  if (abs >= 1) return value.toFixed(1);
  return value.toFixed(3);
}

function parseRiskManagerTimestampMs(raw: unknown): number {
  const normalizeUnixMs = (n: number): number => {
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (n > 1e16) return Math.floor(n / 1e6);
    if (n < 1e11) return Math.round(n * 1000);
    return Math.round(n);
  };
  if (typeof raw === 'number' && Number.isFinite(raw)) return normalizeUnixMs(raw);
  if (typeof raw === 'string') {
    const t = raw.trim();
    if (!t) return 0;
    const n = Number.parseFloat(t);
    return Number.isFinite(n) ? normalizeUnixMs(n) : 0;
  }
  return 0;
}

/**
 * Скальпинг: таблица тикеров, сетка графиков TradingView, панель позиций как на /arbs.
 */
const CHART_SYMBOL_QUERY_KEY = 'symbol';

export const ScalpingPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : DESKTOP_MIN_WIDTH + 1);
  const loaded = loadScalpingSettings();
  const [venueValue, setVenueValue] = useState(loaded.venueValue);
  const [gridSize, setGridSize] = useState<GridSize>(loaded.gridSize);
  const [listMode, setListMode] = useState<ListMode>(loaded.listMode);
  /** Панель таблицы тикеров развёрнута (повторный клик по активному пункту меню сворачивает). */
  const [listPanelVisible, setListPanelVisible] = useState(true);
  const listColumnPanelRef = useRef<ImperativePanelHandle>(null);
  const [chartSmall, setChartSmall] = useState(loaded.chartSmall);
  const [showOrderbook, setShowOrderbook] = useState(loaded.showOrderbook);
  const [sortKey, setSortKey] = useState<SortKey>(loaded.sortKey);
  const [sortDir, setSortDir] = useState<SortDir>(loaded.sortDir);
  const [favorites, setFavorites] = useState<FavoriteEntry[]>(() => loadFavorites());
  const [riskManagerExchange, setRiskManagerExchange] = useState<RiskManagerExchangeId>('bybit');
  const [riskPreset, setRiskPreset] = useState<RiskDatePreset>('today');
  const [riskDatePopoverOpen, setRiskDatePopoverOpen] = useState(false);
  const [riskDateRange, setRiskDateRange] = useState<DateRange>({
    from: dayjs().startOf('day').toDate(),
    to: dayjs().endOf('day').toDate(),
  });
  const commitRiskDateRange = useCallback(
    (range: DateRange) => {
      setRiskDateRange(range);
      setRiskPreset('custom');
      setRiskDatePopoverOpen(false);
    },
    [],
  );
  const { selected: riskCalendarDateRange, onSelect: handleRiskCalendarSelect } = useDateRangeDraft(
    riskDateRange,
    riskDatePopoverOpen,
    commitRiskDateRange,
  );
  const [positionsTab, setPositionsTab] = useState<CryptoArbsPortfolioTabSelection>('positions');
  const onPortfolioCollapseToDeselect = useCallback(() => {
    setPositionsTab(null);
  }, []);
  const onPortfolioExpandWhileDeselected = useCallback(() => {
    setPositionsTab((t) => t ?? 'positions');
  }, []);
  const { portfolioPanelCollapsibleProps } = useCollapsiblePortfolioBottomPanel({
    minimized: positionsTab === null,
    collapsedSize: 3,
    onExpandWhileDeselected: onPortfolioExpandWhileDeselected,
    onCollapseToDeselect: onPortfolioCollapseToDeselect,
  });
  const [exchangeBalances, setExchangeBalances] = useState<ExchangeBalance[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  /** Режим «все тикеры»: фильтр по объёму в USDT (пустые поля — без ограничения с этой стороны). */
  const [volumeMinInput, setVolumeMinInput] = useState(loaded.volumeMinInput);
  const [volumeMaxInput, setVolumeMaxInput] = useState(loaded.volumeMaxInput);
  /** Режим «все тикеры»: фильтр по изменению за 24ч в п.п. (как колонка «% 24ч»). */
  const [changePercentMinInput, setChangePercentMinInput] = useState(loaded.changePercentMinInput);
  const [changePercentMaxInput, setChangePercentMaxInput] = useState(loaded.changePercentMaxInput);
  /** Режим «все тикеры»: фильтр по спреду в % от mid (как колонка «Спред»). */
  const [spreadMinInput, setSpreadMinInput] = useState(loaded.spreadMinInput);
  const [spreadMaxInput, setSpreadMaxInput] = useState(loaded.spreadMaxInput);
  const [tickerSearchInput, setTickerSearchInput] = useState(loaded.tickerSearchInput);
  const [natrTf, setNatrTf] = useState<ScalpingNatrTimeframe>(loaded.natrTf);
  const [natrMinInput, setNatrMinInput] = useState(loaded.natrMinInput);
  const [natrMaxInput, setNatrMaxInput] = useState(loaded.natrMaxInput);
  const [windowTurnoverMinInput, setWindowTurnoverMinInput] = useState(loaded.windowTurnoverMinInput);
  const [windowTurnoverMaxInput, setWindowTurnoverMaxInput] = useState(loaded.windowTurnoverMaxInput);
  const [windowTradeCountMinInput, setWindowTradeCountMinInput] = useState(loaded.windowTradeCountMinInput);
  const [windowTradeCountMaxInput, setWindowTradeCountMaxInput] = useState(loaded.windowTradeCountMaxInput);
  const [filtersDialogOpen, setFiltersDialogOpen] = useState(false);
  /** KuCoin / MEXC / Hyperliquid: макс. дней от листинга (пусто — без фильтра). */
  const [listingDaysMaxInput, setListingDaysMaxInput] = useState(loaded.listingDaysMaxInput);
  const [metaScalpBindings, setMetaScalpBindings] = useState<Record<string, string>>(loadMetaScalpBindings);
  const [metaScalpBindingPresetTags, setMetaScalpBindingPresetTags] = useState<string[]>(() => loadMetaScalpBindingPresetTags());
  const [metaScalpPresetTagInput, setMetaScalpPresetTagInput] = useState('');

  const { exchange, market } = parseVenueValue(venueValue);
  const useFutures = market === 'futures';
  const listRowsMode: ListRowsMode = listMode === 'favorites' ? 'favorites' : 'all';
  const urlChartSymbol = (searchParams.get(CHART_SYMBOL_QUERY_KEY) ?? '').trim();
  const urlChartSymbolUpper = urlChartSymbol.toUpperCase();
  /** Компактный символ из URL (напр. CUSD) — может быть KuCoin spot `C-USDT`. */
  const mayResolveKucoinSpotFromUrl =
    urlChartSymbolUpper.length > 0 && !urlChartSymbolUpper.endsWith('USDTM') && !/_USDT$/i.test(urlChartSymbolUpper);
  /** Автоподбор KuCoin spot по URL — один раз за сессию страницы, иначе смена биржи откатывается. */
  const [kucoinSpotUrlAutoPickPending, setKucoinSpotUrlAutoPickPending] = useState(true);

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        SCALPING_STORAGE_KEY,
        JSON.stringify({
          venueValue,
          gridSize,
          listMode,
          chartSmall,
          showOrderbook,
          sortKey,
          sortDir,
          volumeMinInput,
          volumeMaxInput,
          changePercentMinInput,
          changePercentMaxInput,
          spreadMinInput,
          spreadMaxInput,
          tickerSearchInput,
          natrTf,
          natrMinInput,
          natrMaxInput,
          windowTurnoverMinInput,
          windowTurnoverMaxInput,
          windowTradeCountMinInput,
          windowTradeCountMaxInput,
          listingDaysMaxInput,
        }),
      );
    } catch {
      // ignore
    }
  }, [
    venueValue,
    gridSize,
    listMode,
    chartSmall,
    showOrderbook,
    sortKey,
    sortDir,
    volumeMinInput,
    volumeMaxInput,
    changePercentMinInput,
    changePercentMaxInput,
    spreadMinInput,
    spreadMaxInput,
    tickerSearchInput,
    natrTf,
    natrMinInput,
    natrMaxInput,
    windowTurnoverMinInput,
    windowTurnoverMaxInput,
    windowTradeCountMinInput,
    windowTradeCountMaxInput,
    listingDaysMaxInput,
  ]);

  useEffect(() => {
    saveFavorites(favorites);
  }, [favorites]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(SCALPING_METASCALP_LINKS_KEY, JSON.stringify(metaScalpBindings));
    } catch {
      // ignore
    }
  }, [metaScalpBindings]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(SCALPING_METASCALP_BINDING_PRESET_KEY, JSON.stringify(metaScalpBindingPresetTags));
    } catch {
      // ignore
    }
  }, [metaScalpBindingPresetTags]);

  useEffect(() => {
    if (!useFutures && !SPOT_EXCHANGE_IDS.includes(exchange)) {
      setVenueValue(formatVenueValue(SPOT_EXCHANGE_IDS[0], 'spot'));
    }
  }, [useFutures, exchange]);

  useEffect(() => {
    const panel = listColumnPanelRef.current;
    if (!panel) return;
    if (listPanelVisible) {
      panel.expand();
    } else {
      panel.collapse();
    }
  }, [listPanelVisible]);

  const onListModeMenuClick = useCallback(
    (mode: ListMode) => {
      if (listMode === mode && listPanelVisible) {
        setListPanelVisible(false);
        return;
      }
      setListMode(mode);
      setListPanelVisible(true);
    },
    [listMode, listPanelVisible],
  );

  /**
   * Опрос тикеров: в режиме «все» — только выбранная площадка; в «избранном» — все биржи/рынки,
   * для которых есть избранные тикеры (иначе строки пропадают при смене биржи в селекте).
   */
  const tickerPoll = useMemo(() => {
    const needFutures = (ex: ExchangeId): boolean =>
      (listRowsMode === 'all' && exchange === ex && useFutures) ||
      (listRowsMode === 'favorites' && favorites.some((f) => f.exchange === ex && f.market === 'futures'));
    const needSpot = (ex: ExchangeId): boolean =>
      (listRowsMode === 'all' && exchange === ex && !useFutures) ||
      (listRowsMode === 'favorites' && favorites.some((f) => f.exchange === ex && f.market === 'spot'));
    const needMexcFuturesListingMeta =
      (listRowsMode === 'all' && exchange === 'mexc' && market === 'futures') ||
      (listRowsMode === 'favorites' && favorites.some((f) => f.exchange === 'mexc' && f.market === 'futures'));
    const needMexcSpotListingMeta =
      (listRowsMode === 'all' && exchange === 'mexc' && market === 'spot') ||
      (listRowsMode === 'favorites' && favorites.some((f) => f.exchange === 'mexc' && f.market === 'spot'));
    return {
      mexcFutures: needFutures('mexc'),
      mexcSpot: needSpot('mexc'),
      mexcContractDetail: needMexcFuturesListingMeta,
      mexcSpotExchangeInfo: needMexcSpotListingMeta,
      bybitFutures: needFutures('bybit'),
      bybitSpot: needSpot('bybit'),
      binanceFutures: needFutures('binance'),
      binanceSpot: needSpot('binance'),
      gateFutures: needFutures('gate'),
      gateSpot: needSpot('gate'),
      okxFutures: needFutures('okx'),
      bitgetFutures: needFutures('bitget'),
      bitgetSpot: needSpot('bitget'),
      kucoinFutures: needFutures('kucoin'),
      kucoinSpot:
        needSpot('kucoin') ||
        (listRowsMode === 'all' && mayResolveKucoinSpotFromUrl && exchange !== 'kucoin' && kucoinSpotUrlAutoPickPending),
      bingxFutures: needFutures('bingx'),
      bingxSpot: needSpot('bingx'),
      ourbitFutures: needFutures('ourbit'),
      ourbitSpot: needSpot('ourbit'),
      bitmartFutures: needFutures('bitmart'),
      bitmartSpot: needSpot('bitmart'),
      htxFutures: needFutures('htx'),
      htxSpot: needSpot('htx'),
      bitmexFutures: needFutures('bitmex'),
      phemexFutures: needFutures('phemex'),
      xtFutures: needFutures('xt'),
      hyperliquidFutures: needFutures('hyperliquid'),
      variationalFutures: needFutures('variational'),
      asterFutures: needFutures('aster'),
      paradexFutures: needFutures('paradex'),
      apexFutures: needFutures('apex'),
      hotcoinFutures: needFutures('hotcoin'),
      backpackFutures: needFutures('backpack'),
      orangexFutures: needFutures('orangex'),
      orangexSpot: needSpot('orangex'),
      pionexFutures: needFutures('pionex'),
      lbankFutures: needFutures('lbank'),
      lighterFutures: needFutures('lighter'),
      krakenFutures: needFutures('kraken'),
      krakenSpot: needSpot('kraken'),
      coinwFutures: needFutures('coinw'),
      coinwSpot: needSpot('coinw'),
      blofinFutures: needFutures('blofin'),
    };
  }, [listRowsMode, exchange, market, useFutures, favorites, mayResolveKucoinSpotFromUrl, kucoinSpotUrlAutoPickPending]);

  const { data: mexcTickers = [], isLoading: mexcLoading } = useGetMexcFuturesTickersQuery(undefined, {
    skip: !tickerPoll.mexcFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: mexcSpotTickers = [], isLoading: mexcSpotLoading } = useGetMexcSpotTickersQuery(undefined, {
    skip: !tickerPoll.mexcSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: mexcContractDetailV2 = [] } = useGetMexcContractDetailV2ListQuery(undefined, {
    skip: !tickerPoll.mexcContractDetail,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: mexcSpotExchangeInfo = [] } = useGetMexcSpotExchangeInfoQuery(undefined, {
    skip: !tickerPoll.mexcSpotExchangeInfo,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const mexcFuturesListingBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of mexcContractDetailV2 as MEXCContractDetailV2[]) {
      if (typeof item.symbol !== 'string') continue;
      const ms = parseListingTimestampMs(item.ct);
      if (ms == null) continue;
      map.set(normalizeMexcFuturesSymbolKey(item.symbol), ms);
    }
    return map;
  }, [mexcContractDetailV2]);
  const mexcSpotListingBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of mexcSpotExchangeInfo) {
      if (typeof item.symbol !== 'string') continue;
      const ms = parseListingTimestampMs(item.firstOpenTime);
      if (ms == null) continue;
      map.set(normalizeMexcSpotSymbolKey(item.symbol), ms);
    }
    return map;
  }, [mexcSpotExchangeInfo]);
  const { data: bybitTickers = [], isLoading: bybitLoading } = useGetBybitFuturesTickersQuery(undefined, {
    skip: !tickerPoll.bybitFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: bybitSpotTickers = [], isLoading: bybitSpotLoading } = useGetBybitSpotTickersQuery(undefined, {
    skip: !tickerPoll.bybitSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: binanceTickers = [], isLoading: binanceLoading } = useGetBinanceFuturesTickersQuery(undefined, {
    skip: !tickerPoll.binanceFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: binanceSpotTickers = [], isLoading: binanceSpotLoading } = useGetBinanceSpotTickersQuery(undefined, {
    skip: !tickerPoll.binanceSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: gateTickers = [], isLoading: gateLoading } = useGetGateFuturesTickersQuery(undefined, {
    skip: !tickerPoll.gateFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: gateSpotTickers = [], isLoading: gateSpotLoading } = useGetGateSpotTickersQuery(undefined, {
    skip: !tickerPoll.gateSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: okxTickers = [], isLoading: okxLoading } = useGetOKXMarketTickersQuery(undefined, {
    skip: !tickerPoll.okxFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: bitgetTickers = [], isLoading: bitgetLoading } = useGetBitgetFuturesTickersQuery(undefined, {
    skip: !tickerPoll.bitgetFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: bitgetSpotTickers = [], isLoading: bitgetSpotLoading } = useGetBitgetSpotTickersQuery(undefined, {
    skip: !tickerPoll.bitgetSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: kucoinTickers = [], isLoading: kucoinLoading } = useGetKuCoinFuturesTickersQuery(undefined, {
    skip: !tickerPoll.kucoinFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: kucoinSpotTickers = [], isLoading: kucoinSpotLoading } = useGetKuCoinSpotTickersQuery(undefined, {
    skip: !tickerPoll.kucoinSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });

  /** Только при первом заходе с `?symbol=` (ещё не KuCoin): подобрать спот, если тикер есть. Не трогаем `kucoin|futures`. */
  useEffect(() => {
    if (!kucoinSpotUrlAutoPickPending) return;
    if (!mayResolveKucoinSpotFromUrl || !urlChartSymbolUpper) {
      setKucoinSpotUrlAutoPickPending(false);
      return;
    }
    if (exchange === 'kucoin') {
      setKucoinSpotUrlAutoPickPending(false);
      return;
    }
    if (kucoinSpotLoading) return;
    const rows = normalizeRows(kucoinSpotTickers, 'kucoin', 'spot');
    if (rows.some((r) => r.symbol.toUpperCase() === urlChartSymbolUpper)) {
      setVenueValue(formatVenueValue('kucoin', 'spot'));
    }
    setKucoinSpotUrlAutoPickPending(false);
  }, [kucoinSpotUrlAutoPickPending, mayResolveKucoinSpotFromUrl, urlChartSymbolUpper, exchange, kucoinSpotLoading, kucoinSpotTickers]);

  const { data: bingxTickers = [], isLoading: bingxLoading } = useGetBingXFuturesTickersQuery(undefined, {
    skip: !tickerPoll.bingxFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: bingxSpotTickers = [], isLoading: bingxSpotLoading } = useGetBingxSpotTickersQuery(undefined, {
    skip: !tickerPoll.bingxSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: ourbitTickers = [], isLoading: ourbitLoading } = useGetOurbitFuturesTickersQuery(undefined, {
    skip: !tickerPoll.ourbitFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: ourbitSpotTickers = [], isLoading: ourbitSpotLoading } = useGetOurbitSpotTickersQuery(undefined, {
    skip: !tickerPoll.ourbitSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: blofinTickers = [], isLoading: blofinLoading } = useGetBlofinFuturesTickersQuery(undefined, {
    skip: !tickerPoll.blofinFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: bitmartTickers = [], isLoading: bitmartLoading } = useGetBitMartFuturesTickersQuery(undefined, {
    skip: !tickerPoll.bitmartFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: bitmartSpotTickers = [], isLoading: bitmartSpotLoading } = useGetBitmartSpotTickersQuery(undefined, {
    skip: !tickerPoll.bitmartSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: htxTickers = [], isLoading: htxLoading } = useGetHTXFuturesTickersQuery(undefined, {
    skip: !tickerPoll.htxFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: htxSpotTickers = [], isLoading: htxSpotLoading } = useGetHtxSpotTickersQuery(undefined, {
    skip: !tickerPoll.htxSpot,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: bitmexTickers = [], isLoading: bitmexLoading } = useGetBitmexFuturesTickersQuery(undefined, {
    skip: !tickerPoll.bitmexFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: phemexTickers = [], isLoading: phemexLoading } = useGetPhemexFuturesTickersQuery(undefined, {
    skip: !tickerPoll.phemexFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: xtTickers = [], isLoading: xtLoading } = useGetXTFuturesTickersQuery(undefined, {
    skip: !tickerPoll.xtFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: hyperliquidTickers = [], isLoading: hyperliquidLoading } = useGetHyperliquidScalpingFuturesTickersQuery(undefined, {
    skip: !tickerPoll.hyperliquidFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });

  const hyperliquidListingBySymbol = useMemo(() => new Map<string, number>(), []);
  const { data: asterTickers = [], isLoading: asterLoading } = useGetAsterFuturesTickersQuery(undefined, {
    skip: !tickerPoll.asterFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: hotcoinTickers = [], isLoading: hotcoinLoading } = useGetHotcoinFuturesTickersQuery(undefined, {
    skip: !tickerPoll.hotcoinFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: coinwTickers = [], isLoading: coinwLoading } = useGetCoinwFuturesTickersQuery(undefined, {
    skip: !tickerPoll.coinwFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: backpackTickers = [], isLoading: backpackLoading } = useGetBackpackFuturesTickersQuery(undefined, {
    skip: !tickerPoll.backpackFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: orangexTickers = [], isLoading: orangexLoading } = useGetOrangexFuturesTickersQuery(undefined, {
    skip: !tickerPoll.orangexFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: pionexTickers = [], isLoading: pionexLoading } = useGetPionexFuturesTickersQuery(undefined, {
    skip: !tickerPoll.pionexFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: lbankTickers = [], isLoading: lbankLoading } = useGetLbankFuturesTickersQuery(undefined, {
    skip: !tickerPoll.lbankFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: paradexTickers = [], isLoading: paradexLoading } = useGetParadexFuturesTickersQuery(undefined, {
    skip: !tickerPoll.paradexFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: apexTickers = [], isLoading: apexLoading } = useGetApexOmniFuturesTickersQuery(undefined, {
    skip: !tickerPoll.apexFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });
  const { data: lighterTickers = [], isLoading: lighterLoading } = useGetLighterFuturesTickersQuery(undefined, {
    skip: !tickerPoll.lighterFutures,
    ...SCALPING_TICKERS_POLL_OPTS,
  });

  const { data: variationalTickers = [], isLoading: variationalLoading } = useQuery({
    queryKey: queryKeys.tickers.exchange('VARIATIONAL'),
    queryFn: fetchVariationalFuturesTickers,
    enabled: tickerPoll.variationalFutures,
    refetchInterval: SCALPING_TICKERS_POLL_MS,
    staleTime: SCALPING_TICKERS_POLL_MS,
  });
  const { data: krakenTickers = [], isLoading: krakenLoading } = useQuery({
    queryKey: queryKeys.tickers.exchange('KRAKEN'),
    queryFn: fetchKrakenFuturesTickers,
    enabled: tickerPoll.krakenFutures,
    refetchInterval: SCALPING_TICKERS_POLL_MS,
    staleTime: SCALPING_TICKERS_POLL_MS,
  });
  const { data: krakenSpotTickers = [], isLoading: krakenSpotLoading } = useQuery({
    queryKey: queryKeys.tickers.exchange('KRAKEN_SPOT'),
    queryFn: () => tickerFetchers.KRAKEN_SPOT(),
    enabled: tickerPoll.krakenSpot,
    refetchInterval: SCALPING_TICKERS_POLL_MS,
    staleTime: SCALPING_TICKERS_POLL_MS,
  });
  const { data: coinwSpotTickers = [], isLoading: coinwSpotLoading } = useQuery({
    queryKey: queryKeys.tickers.exchange('COINW_SPOT'),
    queryFn: fetchCoinwSpotTickers,
    enabled: tickerPoll.coinwSpot,
    refetchInterval: SCALPING_TICKERS_POLL_MS,
    staleTime: SCALPING_TICKERS_POLL_MS,
  });
  const { data: orangexSpotTickers = [], isLoading: orangexSpotLoading } = useQuery({
    queryKey: queryKeys.tickers.exchange('ORANGEX_SPOT'),
    queryFn: fetchOrangexSpotTickers,
    enabled: tickerPoll.orangexSpot,
    refetchInterval: SCALPING_TICKERS_POLL_MS,
    staleTime: SCALPING_TICKERS_POLL_MS,
  });

  const tickersByExchange: Record<ExchangeId, unknown[]> = useMemo(
    () =>
      useFutures
        ? {
            mexc: mexcTickers,
            bybit: bybitTickers,
            binance: binanceTickers,
            gate: gateTickers,
            okx: okxTickers,
            bitget: bitgetTickers,
            kucoin: kucoinTickers,
            bingx: bingxTickers,
            ourbit: ourbitTickers,
            blofin: blofinTickers,
            bitmart: bitmartTickers,
            htx: htxTickers,
            bitmex: bitmexTickers,
            phemex: phemexTickers,
            xt: xtTickers,
            hyperliquid: hyperliquidTickers,
            variational: variationalTickers,
            aster: asterTickers,
            paradex: paradexTickers,
            apex: apexTickers,
            hotcoin: hotcoinTickers,
            backpack: backpackTickers,
            orangex: orangexTickers,
            pionex: pionexTickers,
            lbank: lbankTickers,
            lighter: lighterTickers,
            kraken: krakenTickers,
            coinw: coinwTickers,
          }
        : {
            mexc: mexcSpotTickers,
            bybit: bybitSpotTickers,
            gate: gateSpotTickers,
            bitmart: bitmartSpotTickers,
            bingx: bingxSpotTickers,
            htx: htxSpotTickers,
            binance: binanceSpotTickers,
            okx: [],
            bitget: bitgetSpotTickers,
            kucoin: kucoinSpotTickers,
            ourbit: ourbitSpotTickers,
            blofin: [],
            bitmex: [],
            phemex: [],
            xt: [],
            hyperliquid: [],
            variational: [],
            aster: [],
            paradex: [],
            apex: [],
            hotcoin: [],
            backpack: [],
            orangex: orangexSpotTickers,
            pionex: [],
            lbank: [],
            lighter: [],
            kraken: krakenSpotTickers,
            coinw: coinwSpotTickers,
          },
    [
      useFutures,
      mexcTickers,
      mexcSpotTickers,
      bybitTickers,
      bybitSpotTickers,
      binanceTickers,
      binanceSpotTickers,
      gateTickers,
      gateSpotTickers,
      okxTickers,
      bitgetTickers,
      bitgetSpotTickers,
      kucoinTickers,
      kucoinSpotTickers,
      bingxTickers,
      bingxSpotTickers,
      ourbitTickers,
      ourbitSpotTickers,
      blofinTickers,
      bitmartTickers,
      bitmartSpotTickers,
      htxTickers,
      htxSpotTickers,
      bitmexTickers,
      phemexTickers,
      xtTickers,
      hyperliquidTickers,
      variationalTickers,
      asterTickers,
      paradexTickers,
      apexTickers,
      hotcoinTickers,
      backpackTickers,
      orangexTickers,
      orangexSpotTickers,
      pionexTickers,
      lbankTickers,
      lighterTickers,
      krakenTickers,
      krakenSpotTickers,
      coinwTickers,
      coinwSpotTickers,
    ],
  );

  const allRowsRaw = useMemo(() => {
    const raw = tickersByExchange[exchange] ?? [];
    return normalizeRows(raw, exchange, market);
  }, [exchange, market, tickersByExchange]);

  const allRows = useMemo(() => {
    let r = allRowsRaw;
    if (exchange === 'mexc') {
      r = r.filter((t) => !t.symbol.toUpperCase().endsWith('USDC'));
    }
    if (exchange === 'kucoin' && market === 'futures') {
      r = r.filter((t) => t.symbol.toUpperCase().endsWith('USDTM'));
    }
    if (exchange === 'hyperliquid') {
      r = r.filter((t) => !t.symbol.startsWith('@'));
    }
    return enrichScalpingListingDates(r, mexcFuturesListingBySymbol, mexcSpotListingBySymbol, hyperliquidListingBySymbol);
  }, [allRowsRaw, exchange, market, mexcFuturesListingBySymbol, mexcSpotListingBySymbol, hyperliquidListingBySymbol]);

  const allRowsFilteredCheap = useMemo(() => {
    const vmin = parseVolumeFilterInput(volumeMinInput);
    const vmax = parseVolumeFilterInput(volumeMaxInput);
    const pmin = parseChangePercentFilterInput(changePercentMinInput);
    const pmax = parseChangePercentFilterInput(changePercentMaxInput);
    const smin = parseSpreadPercentFilterInput(spreadMinInput);
    const smax = parseSpreadPercentFilterInput(spreadMaxInput);
    const tickerQuery = tickerSearchInput.trim().toUpperCase();
    let r = allRows;
    if (vmin != null) r = r.filter((row) => row.volume24hUsdt >= vmin);
    if (vmax != null) r = r.filter((row) => row.volume24hUsdt <= vmax);
    if (pmin != null) r = r.filter((row) => row.changePercent >= pmin);
    if (pmax != null) r = r.filter((row) => row.changePercent <= pmax);
    if (smin != null) r = r.filter((row) => row.spreadBps >= 0 && row.spreadBps / 100 >= smin);
    if (smax != null) r = r.filter((row) => row.spreadBps >= 0 && row.spreadBps / 100 <= smax);
    if (tickerQuery) r = r.filter((row) => row.symbol.toUpperCase().includes(tickerQuery));
    return filterRowsByListingDaysMax(r, listingDaysMaxInput);
  }, [
    allRows,
    volumeMinInput,
    volumeMaxInput,
    changePercentMinInput,
    changePercentMaxInput,
    spreadMinInput,
    spreadMaxInput,
    tickerSearchInput,
    listingDaysMaxInput,
  ]);

  const favoriteSet = useMemo(() => new Set(favorites.map(favoriteStorageKey)), [favorites]);

  const favoriteRows = useMemo(() => {
    const rows: ScalpingRow[] = [];
    for (const f of favorites) {
      const raw = tickersByExchange[f.exchange];
      if (!raw) continue;
      const one = normalizeRows(raw, f.exchange, f.market).find((r) => r.symbol === f.symbol);
      if (one) rows.push(one);
    }
    return enrichScalpingListingDates(rows, mexcFuturesListingBySymbol, mexcSpotListingBySymbol, hyperliquidListingBySymbol);
  }, [favorites, tickersByExchange, mexcFuturesListingBySymbol, mexcSpotListingBySymbol, hyperliquidListingBySymbol]);

  const favoriteRowsFiltered = useMemo(
    () => filterRowsByListingDaysMax(favoriteRows, listingDaysMaxInput),
    [favoriteRows, listingDaysMaxInput],
  );

  const natrFilterMin = parseNatrPercentFilterInput(natrMinInput);
  const natrFilterMax = parseNatrPercentFilterInput(natrMaxInput);
  const windowTurnoverMin = parseVolumeFilterInput(windowTurnoverMinInput);
  const windowTurnoverMax = parseVolumeFilterInput(windowTurnoverMaxInput);
  const windowTradeCountMin = parseVolumeFilterInput(windowTradeCountMinInput);
  const windowTradeCountMax = parseVolumeFilterInput(windowTradeCountMaxInput);
  const candleWindowFilterActive =
    natrFilterMin != null ||
    natrFilterMax != null ||
    windowTurnoverMin != null ||
    windowTurnoverMax != null ||
    windowTradeCountMin != null ||
    windowTradeCountMax != null;
  const dataService = useDataService();
  const getNatrChartTicker = useCallback((row: ScalpingNatrTargetRow) => {
    return getChartTicker(row.exchange as ExchangeId, row.symbol, row.market === 'futures');
  }, []);
  const getNatrRowKey = useCallback((row: ScalpingNatrTargetRow) => {
    return favoriteStorageKey({
      exchange: row.exchange as ExchangeId,
      market: row.market as MarketType,
      symbol: row.symbol,
    });
  }, []);
  const { metricsByRowKey, natrLoading } = useScalpingNatrMap({
    dataService,
    rows: listRowsMode === 'all' ? allRowsFilteredCheap : favoriteRowsFiltered,
    tf: natrTf,
    enabled: listMode !== 'risk',
    filterActive: candleWindowFilterActive,
    getChartTicker: getNatrChartTicker,
    rowKey: getNatrRowKey,
  });

  const allRowsFiltered = useMemo(() => {
    const withMetrics = allRowsFilteredCheap.map((row) => {
      const metrics = metricsByRowKey[rowStorageKey(row)];
      if (!metrics) return row;
      return {
        ...row,
        ...(metrics.natrPercent != null && { natrPercent: metrics.natrPercent }),
        ...(metrics.turnoverUsdt != null && { windowTurnoverUsdt: metrics.turnoverUsdt }),
        ...(metrics.tradeCount != null && { windowTradeCount: metrics.tradeCount }),
        ...(metrics.tradeCountCapped ? { windowTradeCountCapped: true } : {}),
      };
    });
    return withMetrics.filter(
      (row) =>
        rowMatchesNatrFilter(row.natrPercent, natrFilterMin, natrFilterMax) &&
        rowMatchesMinMaxFilter(row.windowTurnoverUsdt, windowTurnoverMin, windowTurnoverMax) &&
        rowMatchesTradeCountFilter(row.windowTradeCount, row.windowTradeCountCapped, windowTradeCountMin, windowTradeCountMax),
    );
  }, [
    allRowsFilteredCheap,
    metricsByRowKey,
    natrFilterMin,
    natrFilterMax,
    windowTurnoverMin,
    windowTurnoverMax,
    windowTradeCountMin,
    windowTradeCountMax,
  ]);

  const favoriteRowsDisplayed = useMemo(() => {
    return favoriteRowsFiltered.map((row) => {
      const metrics = metricsByRowKey[rowStorageKey(row)];
      if (!metrics) return row;
      return {
        ...row,
        ...(metrics.natrPercent != null && { natrPercent: metrics.natrPercent }),
        ...(metrics.turnoverUsdt != null && { windowTurnoverUsdt: metrics.turnoverUsdt }),
        ...(metrics.tradeCount != null && { windowTradeCount: metrics.tradeCount }),
        ...(metrics.tradeCountCapped ? { windowTradeCountCapped: true } : {}),
      };
    });
  }, [favoriteRowsFiltered, metricsByRowKey]);

  const baseRows = listRowsMode === 'all' ? allRowsFiltered : favoriteRowsDisplayed;

  const sortedRows = useMemo(() => sortScalpingRows(baseRows, sortKey, sortDir), [baseRows, sortKey, sortDir]);

  const showListingDateColumn = useMemo(() => {
    if (listRowsMode === 'all') {
      return supportsScalpingListingDate(exchange, market);
    }
    return baseRows.some((r) => supportsScalpingListingDate(r.exchange, r.market));
  }, [listRowsMode, exchange, market, baseRows]);

  const showListingDaysFilter = listRowsMode === 'all' && supportsScalpingListingDate(exchange, market);

  const activeFiltersCount = [
    volumeMinInput,
    volumeMaxInput,
    changePercentMinInput,
    changePercentMaxInput,
    spreadMinInput,
    spreadMaxInput,
    natrMinInput,
    natrMaxInput,
    windowTurnoverMinInput,
    windowTurnoverMaxInput,
    windowTradeCountMinInput,
    windowTradeCountMaxInput,
    showListingDaysFilter ? listingDaysMaxInput : '',
  ].filter((value) => value.trim() !== '').length;

  const scalpingFiltersValues: ScalpingFiltersDialogValues = {
    volumeMinInput,
    volumeMaxInput,
    changePercentMinInput,
    changePercentMaxInput,
    spreadMinInput,
    spreadMaxInput,
    natrTf,
    natrMinInput,
    natrMaxInput,
    windowTurnoverMinInput,
    windowTurnoverMaxInput,
    windowTradeCountMinInput,
    windowTradeCountMaxInput,
    listingDaysMaxInput,
  };

  const onScalpingFiltersChange = (patch: Partial<ScalpingFiltersDialogValues>) => {
    const clip = (value: string) => value.slice(0, SCALPING_FILTER_INPUT_MAX_LEN);
    if (patch.volumeMinInput != null) setVolumeMinInput(clip(patch.volumeMinInput));
    if (patch.volumeMaxInput != null) setVolumeMaxInput(clip(patch.volumeMaxInput));
    if (patch.changePercentMinInput != null) setChangePercentMinInput(clip(patch.changePercentMinInput));
    if (patch.changePercentMaxInput != null) setChangePercentMaxInput(clip(patch.changePercentMaxInput));
    if (patch.spreadMinInput != null) setSpreadMinInput(clip(patch.spreadMinInput));
    if (patch.spreadMaxInput != null) setSpreadMaxInput(clip(patch.spreadMaxInput));
    if (patch.natrTf != null) setNatrTf(patch.natrTf);
    if (patch.natrMinInput != null) setNatrMinInput(clip(patch.natrMinInput));
    if (patch.natrMaxInput != null) setNatrMaxInput(clip(patch.natrMaxInput));
    if (patch.windowTurnoverMinInput != null) setWindowTurnoverMinInput(clip(patch.windowTurnoverMinInput));
    if (patch.windowTurnoverMaxInput != null) setWindowTurnoverMaxInput(clip(patch.windowTurnoverMaxInput));
    if (patch.windowTradeCountMinInput != null) setWindowTradeCountMinInput(clip(patch.windowTradeCountMinInput));
    if (patch.windowTradeCountMaxInput != null) setWindowTradeCountMaxInput(clip(patch.windowTradeCountMaxInput));
    if (patch.listingDaysMaxInput != null) setListingDaysMaxInput(clip(patch.listingDaysMaxInput));
  };

  const resetScalpingFilters = () => {
    setVolumeMinInput('');
    setVolumeMaxInput('');
    setChangePercentMinInput('');
    setChangePercentMaxInput('');
    setSpreadMinInput('');
    setSpreadMaxInput('');
    setNatrTf('1m');
    setNatrMinInput('');
    setNatrMaxInput('');
    setWindowTurnoverMinInput('');
    setWindowTurnoverMaxInput('');
    setWindowTradeCountMinInput('');
    setWindowTradeCountMaxInput('');
    setListingDaysMaxInput('');
  };

  const bybitApiKeys = useMemo(
    () => ({
      apiKey: typeof window !== 'undefined' ? (localStorage.getItem('bybitApiKey')?.trim() ?? '') : '',
      secretKey: typeof window !== 'undefined' ? (localStorage.getItem('bybitSecretKey')?.trim() ?? '') : '',
    }),
    [],
  );
  const { data: bybitBalanceApiData } = useGetBybitBalanceQuery(
    { apiKey: bybitApiKeys.apiKey, secretKey: bybitApiKeys.secretKey },
    {
      skip: listMode !== 'risk' || riskManagerExchange !== 'bybit' || !bybitApiKeys.apiKey || !bybitApiKeys.secretKey,
      pollingInterval: 30_000,
    },
  );
  const { data: bybitClosedPnlApiData, isLoading: bybitClosedPnlApiLoading } = useGetBybitClosedPnlQuery(
    { apiKey: bybitApiKeys.apiKey, secretKey: bybitApiKeys.secretKey, limit: 200 },
    {
      skip: listMode !== 'risk' || riskManagerExchange !== 'bybit' || !bybitApiKeys.apiKey || !bybitApiKeys.secretKey,
      pollingInterval: 30_000,
    },
  );
  useEffect(() => {
    if (riskPreset === 'custom') return;
    if (riskPreset === 'today') {
      setRiskDateRange({ from: dayjs().startOf('day').toDate(), to: dayjs().endOf('day').toDate() });
      return;
    }
    if (riskPreset === 'yesterday') {
      setRiskDateRange({
        from: dayjs().add(-1, 'day').startOf('day').toDate(),
        to: dayjs().add(-1, 'day').endOf('day').toDate(),
      });
      return;
    }
    if (riskPreset === 'week') {
      setRiskDateRange({ from: dayjs().startOf('week').toDate(), to: dayjs().endOf('week').toDate() });
      return;
    }
    if (riskPreset === 'month') {
      setRiskDateRange({ from: dayjs().startOf('month').toDate(), to: dayjs().endOf('month').toDate() });
    }
  }, [riskPreset]);
  const riskDateRangeMs = useMemo(() => {
    const start = riskDateRange.from ? dayjs(riskDateRange.from).startOf('day').valueOf() : Number.NEGATIVE_INFINITY;
    const endExclusive = riskDateRange.to ? dayjs(riskDateRange.to).endOf('day').valueOf() + 1 : Number.POSITIVE_INFINITY;
    return {
      start: Math.min(start, endExclusive),
      endExclusive: Math.max(start, endExclusive),
    };
  }, [riskDateRange.from, riskDateRange.to]);
  const riskManagerDeals = useMemo((): RiskManagerDealRow[] => {
    if (riskManagerExchange !== 'bybit') return [];
    const pickRows = (
      payload: { result?: { list?: unknown[]; rows?: unknown[] }; data?: { list?: unknown[]; rows?: unknown[] } } | undefined,
    ): unknown[] => {
      if (Array.isArray(payload?.result?.list)) return payload.result.list;
      if (Array.isArray(payload?.result?.rows)) return payload.result.rows;
      if (Array.isArray(payload?.data?.list)) return payload.data.list;
      if (Array.isArray(payload?.data?.rows)) return payload.data.rows;
      return [];
    };
    const apiPayload = bybitClosedPnlApiData as
      | { result?: { list?: unknown[]; rows?: unknown[] }; data?: { list?: unknown[]; rows?: unknown[] } }
      | undefined;
    const rows = pickRows(apiPayload);
    return rows
      .map((row, index) => {
        const rec = row as Record<string, unknown>;
        const symbol = typeof rec.symbol === 'string' ? rec.symbol : '';
        const side = typeof rec.side === 'string' ? rec.side : '';
        const size = parseRiskManagerNumber(rec.closedSize);
        const pnl = parseRiskManagerNumber(rec.closedPnl);
        const entryPrice = parseRiskManagerNumber(rec.avgEntryPrice);
        const exitPrice = parseRiskManagerNumber(rec.avgExitPrice);
        const volumeUsdtRaw = parseRiskManagerNumber(
          rec.closedValue ?? rec.execValue ?? rec.cumEntryValue ?? rec.cumExitValue ?? rec.turnover ?? rec.orderValue,
        );
        const volumeUsdt = volumeUsdtRaw > 0 ? volumeUsdtRaw : size > 0 && entryPrice > 0 ? size * entryPrice : 0;
        const percent = volumeUsdt > 0 ? (pnl / volumeUsdt) * 100 : 0;
        const closedAtMs = parseRiskManagerTimestampMs(
          rec.updatedTime ?? rec.createdTime ?? rec.execTime ?? rec.closedTime ?? rec.fillTime,
        );
        return {
          id: `${symbol}-${closedAtMs}-${index}`,
          exchange: 'bybit' as const,
          symbol,
          side: side === 'Buy' ? 'Long' : side === 'Sell' ? 'Short' : side || '—',
          size,
          volumeUsdt,
          percent,
          pnl,
          entryPrice,
          exitPrice,
          closedAtMs,
        };
      })
      .filter((row) => row.symbol && row.closedAtMs >= riskDateRangeMs.start && row.closedAtMs < riskDateRangeMs.endExclusive)
      .sort((a, b) => b.closedAtMs - a.closedAtMs);
  }, [bybitClosedPnlApiData, riskDateRangeMs.endExclusive, riskDateRangeMs.start, riskManagerExchange]);
  const riskManagerPnlToday = useMemo(() => riskManagerDeals.reduce((sum, row) => sum + row.pnl, 0), [riskManagerDeals]);
  const riskManagerBalanceUsdt = useMemo((): number | null => {
    if (riskManagerExchange !== 'bybit') return null;
    if (bybitBalanceApiData?.retCode === 0 && Array.isArray(bybitBalanceApiData?.result?.list?.[0]?.coin)) {
      const account = bybitBalanceApiData.result.list[0];
      const usdtCoin = account.coin.find((c: { coin?: string }) => String(c.coin ?? '').toUpperCase() === 'USDT');
      const accountTotalEquity = Number.parseFloat(String((account as { totalEquity?: string }).totalEquity ?? '0'));
      const accountTotalWalletBalance = Number.parseFloat(String((account as { totalWalletBalance?: string }).totalWalletBalance ?? '0'));
      const usdtCoinEquity = Number.parseFloat(String(usdtCoin?.equity ?? '0'));
      const usdtCoinWalletBalance = Number.parseFloat(String(usdtCoin?.walletBalance ?? '0'));
      const apiBalance = [accountTotalEquity, accountTotalWalletBalance, usdtCoinEquity, usdtCoinWalletBalance]
        .filter((v) => Number.isFinite(v) && v > 0)
        .sort((a, b) => b - a)[0];
      if (Number.isFinite(apiBalance) && apiBalance > 0) return apiBalance;
    }
    return null;
  }, [bybitBalanceApiData, riskManagerExchange]);
  const riskManagerPnlPercentOfAccount = useMemo((): number | null => {
    if (riskManagerBalanceUsdt == null) return null;
    const denominator = riskManagerBalanceUsdt - riskManagerPnlToday;
    if (!Number.isFinite(denominator) || denominator <= 0) return null;
    return (riskManagerPnlToday / denominator) * 100;
  }, [riskManagerBalanceUsdt, riskManagerPnlToday]);
  const riskManagerEquityChartConfig = useMemo(
    (): ChartConfig => ({
      equityPositive: { label: 'Эквити выше 0', color: 'var(--tmp-22c55e)' },
      equityNegative: { label: 'Эквити ниже 0', color: 'var(--tmp-ef4444)' },
    }),
    [],
  );
  const riskManagerEquitySeries = useMemo((): RiskManagerEquityPoint[] => {
    const chronologicalDeals = [...riskManagerDeals].sort((a, b) => a.closedAtMs - b.closedAtMs);
    let currentEquity = 0;
    const points: RiskManagerEquityPoint[] = [
      {
        label: '',
        equity: 0,
        equityPositive: 0,
        equityNegative: null,
      },
    ];
    for (const deal of chronologicalDeals) {
      currentEquity += deal.pnl;
      const pointLabel = deal.closedAtMs
        ? `${new Date(deal.closedAtMs).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })} ${new Date(deal.closedAtMs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
        : 'Сделка';
      points.push({
        label: pointLabel,
        equity: currentEquity,
        equityPositive: currentEquity >= 0 ? currentEquity : null,
        equityNegative: currentEquity < 0 ? currentEquity : null,
      });
    }
    return points;
  }, [riskManagerDeals]);
  const riskManagerClosedDealStats = useMemo((): RiskManagerClosedDealStats => {
    let profitableTrades = 0;
    let losingTrades = 0;
    let totalProfitUsdt = 0;
    let totalLossUsdt = 0;
    for (const deal of riskManagerDeals) {
      if (deal.pnl > 0) {
        profitableTrades += 1;
        totalProfitUsdt += deal.pnl;
      } else if (deal.pnl < 0) {
        losingTrades += 1;
        totalLossUsdt += deal.pnl;
      }
    }
    const total = riskManagerDeals.length;
    return {
      winRatePercent: total > 0 ? (profitableTrades / total) * 100 : 0,
      profitableTrades,
      losingTrades,
      totalProfitUsdt,
      totalLossUsdt,
      avgProfitUsdt: profitableTrades > 0 ? totalProfitUsdt / profitableTrades : 0,
      avgLossUsdt: losingTrades > 0 ? totalLossUsdt / losingTrades : 0,
    };
  }, [riskManagerDeals]);
  const riskManagerDealsLoading = riskManagerDeals.length === 0 && bybitClosedPnlApiLoading;

  const symbolFromUrl = (searchParams.get(CHART_SYMBOL_QUERY_KEY) ?? '').trim();
  const displaySymbol = symbolFromUrl || sortedRows[0]?.symbol || '';

  /** Нога скальперского стакана справа от графика (все биржи через CryptoArbs-виджет). */
  const orderbookLeg = useMemo(() => {
    const symbol = displaySymbol.trim();
    if (!symbol) return null;
    const bookExchange =
      EXCHANGES.find((item) => item.id === exchange)?.tvExchange ?? exchange.toUpperCase();
    const ticker =
      symbol
        .replace(/_USDT$/i, '')
        .replace(/-USDT-SWAP$/i, '')
        .replace(/-USDT$/i, '')
        .replace(/USDT$/i, '')
        .trim() || symbol;
    const quoteSymbol =
      market === 'spot'
        ? quoteSymbolForArbLegMarket(bookExchange, ticker, 'spot')
        : getTickerWithSuffix(bookExchange, ticker);
    if (!quoteSymbol) return null;
    return { exchange: bookExchange, ticker, quoteSymbol };
  }, [displaySymbol, exchange, market]);

  useEffect(() => {
    setPositionsTab('positions');
  }, [venueValue, displaySymbol]);

  const highlightedRowKey = useMemo(() => {
    if (symbolFromUrl) {
      const r = sortedRows.find((x) =>
        exchange === 'hyperliquid' && market === 'futures'
          ? hyperliquidScalpingSymbolsEqual(x.symbol, symbolFromUrl)
          : x.symbol === symbolFromUrl,
      );
      return r ? rowStorageKey(r) : null;
    }
    return sortedRows[0] ? rowStorageKey(sortedRows[0]) : null;
  }, [symbolFromUrl, sortedRows, exchange, market]);

  const portfolioRow = useMemo((): ScalpingRow | null => {
    const sym = displaySymbol;
    if (!sym) return null;
    const symbolMatches = (rowSymbol: string): boolean =>
      exchange === 'hyperliquid' && market === 'futures' ? hyperliquidScalpingSymbolsEqual(rowSymbol, sym) : rowSymbol === sym;
    const found =
      sortedRows.find((r) => symbolMatches(r.symbol) && r.exchange === exchange && r.market === market) ??
      sortedRows.find((r) => symbolMatches(r.symbol));
    if (found) return found;
    return {
      exchange,
      market,
      symbol: sym,
      lastPrice: 0,
      bid: 0,
      ask: 0,
      lastPriceDisplay: '—',
      bidDisplay: '—',
      askDisplay: '—',
      spreadBps: -1,
      changePercent: 0,
      volume24hUsdt: 0,
    };
  }, [displaySymbol, sortedRows, exchange, market]);

  const cellCount = gridSize.rows * gridSize.cols;
  const isSingleChartGrid = gridSize.rows === 1 && gridSize.cols === 1;

  const multiChartCells = useMemo((): (ScalpingRow | null)[] => {
    if (isSingleChartGrid) return [];
    if (!listPanelVisible || listMode === 'risk') {
      const cells: (ScalpingRow | null)[] = [];
      for (let i = 0; i < cellCount; i++) {
        cells.push(favoriteRows[i] ?? null);
      }
      return cells;
    }
    const selectedRow = displaySymbol
      ? (sortedRows.find((row) =>
          exchange === 'hyperliquid' && market === 'futures'
            ? hyperliquidScalpingSymbolsEqual(row.symbol, displaySymbol)
            : row.symbol === displaySymbol,
        ) ?? null)
      : null;
    if (!selectedRow) {
      const cells: (ScalpingRow | null)[] = [];
      for (let i = 0; i < cellCount; i++) {
        cells.push(favoriteRows[i] ?? null);
      }
      return cells;
    }
    const cells: (ScalpingRow | null)[] = [];
    cells.push(selectedRow);
    for (let i = 1; i < cellCount; i++) {
      cells.push(favoriteRows[i] ?? null);
    }
    return cells;
  }, [isSingleChartGrid, listPanelVisible, listMode, cellCount, favoriteRows, displaySymbol, sortedRows, exchange, market]);

  const setChartSymbolInUrl = useCallback(
    (symbol: string) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (symbol) {
            next.set(CHART_SYMBOL_QUERY_KEY, symbol);
          } else {
            next.delete(CHART_SYMBOL_QUERY_KEY);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const isLoading = useMemo(() => {
    if (listRowsMode === 'favorites') {
      if (favorites.length === 0) return false;
      let v = false;
      if (tickerPoll.mexcFutures) v ||= mexcLoading;
      if (tickerPoll.mexcSpot) v ||= mexcSpotLoading;
      if (tickerPoll.bybitFutures) v ||= bybitLoading;
      if (tickerPoll.bybitSpot) v ||= bybitSpotLoading;
      if (tickerPoll.binanceFutures) v ||= binanceLoading;
      if (tickerPoll.binanceSpot) v ||= binanceSpotLoading;
      if (tickerPoll.gateFutures) v ||= gateLoading;
      if (tickerPoll.gateSpot) v ||= gateSpotLoading;
      if (tickerPoll.okxFutures) v ||= okxLoading;
      if (tickerPoll.bitgetFutures) v ||= bitgetLoading;
      if (tickerPoll.bitgetSpot) v ||= bitgetSpotLoading;
      if (tickerPoll.kucoinFutures) v ||= kucoinLoading;
      if (tickerPoll.kucoinSpot) v ||= kucoinSpotLoading;
      if (tickerPoll.bingxFutures) v ||= bingxLoading;
      if (tickerPoll.bingxSpot) v ||= bingxSpotLoading;
      if (tickerPoll.ourbitFutures) v ||= ourbitLoading;
      if (tickerPoll.ourbitSpot) v ||= ourbitSpotLoading;
      if (tickerPoll.blofinFutures) v ||= blofinLoading;
      if (tickerPoll.bitmartFutures) v ||= bitmartLoading;
      if (tickerPoll.bitmartSpot) v ||= bitmartSpotLoading;
      if (tickerPoll.htxFutures) v ||= htxLoading;
      if (tickerPoll.htxSpot) v ||= htxSpotLoading;
      if (tickerPoll.bitmexFutures) v ||= bitmexLoading;
      if (tickerPoll.phemexFutures) v ||= phemexLoading;
      if (tickerPoll.xtFutures) v ||= xtLoading;
      if (tickerPoll.hyperliquidFutures) v ||= hyperliquidLoading;
      if (tickerPoll.variationalFutures) v ||= variationalLoading;
      if (tickerPoll.asterFutures) v ||= asterLoading;
      if (tickerPoll.paradexFutures) v ||= paradexLoading;
      if (tickerPoll.apexFutures) v ||= apexLoading;
      if (tickerPoll.hotcoinFutures) v ||= hotcoinLoading;
      if (tickerPoll.backpackFutures) v ||= backpackLoading;
      if (tickerPoll.orangexFutures) v ||= orangexLoading;
      if (tickerPoll.orangexSpot) v ||= orangexSpotLoading;
      if (tickerPoll.pionexFutures) v ||= pionexLoading;
      if (tickerPoll.lbankFutures) v ||= lbankLoading;
      if (tickerPoll.lighterFutures) v ||= lighterLoading;
      if (tickerPoll.krakenFutures) v ||= krakenLoading;
      if (tickerPoll.krakenSpot) v ||= krakenSpotLoading;
      if (tickerPoll.coinwFutures) v ||= coinwLoading;
      if (tickerPoll.coinwSpot) v ||= coinwSpotLoading;
      return v;
    }
    return useFutures
      ? mexcLoading ||
          bybitLoading ||
          binanceLoading ||
          gateLoading ||
          okxLoading ||
          bitgetLoading ||
          kucoinLoading ||
          bingxLoading ||
          ourbitLoading ||
          blofinLoading ||
          bitmartLoading ||
          htxLoading ||
          bitmexLoading ||
          phemexLoading ||
          xtLoading ||
          hyperliquidLoading ||
          variationalLoading ||
          asterLoading ||
          paradexLoading ||
          apexLoading ||
          hotcoinLoading ||
          backpackLoading ||
          orangexLoading ||
          pionexLoading ||
          lbankLoading ||
          lighterLoading ||
          krakenLoading ||
          coinwLoading
      : mexcSpotLoading ||
          bybitSpotLoading ||
          gateSpotLoading ||
          bitmartSpotLoading ||
          bingxSpotLoading ||
          htxSpotLoading ||
          binanceSpotLoading ||
          ourbitSpotLoading ||
          bitgetSpotLoading ||
          kucoinSpotLoading ||
          orangexSpotLoading ||
          krakenSpotLoading ||
          coinwSpotLoading;
  }, [
    listRowsMode,
    favorites.length,
    tickerPoll,
    useFutures,
    mexcLoading,
    mexcSpotLoading,
    bybitLoading,
    bybitSpotLoading,
    binanceLoading,
    binanceSpotLoading,
    gateLoading,
    gateSpotLoading,
    okxLoading,
    bitgetLoading,
    bitgetSpotLoading,
    kucoinLoading,
    kucoinSpotLoading,
    bingxLoading,
    bingxSpotLoading,
    ourbitLoading,
    ourbitSpotLoading,
    blofinLoading,
    bitmartLoading,
    bitmartSpotLoading,
    htxLoading,
    htxSpotLoading,
    bitmexLoading,
    phemexLoading,
    xtLoading,
    hyperliquidLoading,
    variationalLoading,
    asterLoading,
    paradexLoading,
    apexLoading,
    hotcoinLoading,
    backpackLoading,
    orangexLoading,
    orangexSpotLoading,
    pionexLoading,
    lbankLoading,
    lighterLoading,
    krakenLoading,
    krakenSpotLoading,
    coinwLoading,
    coinwSpotLoading,
  ]);

  const toggleFavorite = useCallback((row: ScalpingRow) => {
    const k = favoriteStorageKey({ exchange: row.exchange, market: row.market, symbol: row.symbol });
    setFavorites((prev) => {
      const set = new Set(prev.map(favoriteStorageKey));
      if (set.has(k)) {
        return prev.filter((f) => favoriteStorageKey(f) !== k);
      }
      return [...prev, { exchange: row.exchange, market: row.market, symbol: row.symbol }];
    });
  }, []);

  const submitMetaScalpBinding = useCallback(
    async (row: ScalpingRow, rowKey: string) => {
      if (row.market !== 'futures') {
        toast.error('Линковка MetaScalp доступна только для фьючерсов');
        return;
      }
      const bindingRaw = (metaScalpBindings[rowKey] ?? '').trim();
      try {
        const baseTicker = symbolToBaseTicker(row.symbol);
        const tickerPattern = metaScalpService.buildFuturesTickerPattern(exchangeIdToTradingLabel(row.exchange), baseTicker);
        await metaScalpService.changeTicker({
          tickerPattern,
          ...(bindingRaw.length > 0 ? { binding: bindingRaw } : {}),
        });
        toast.success(bindingRaw.length > 0 ? `MetaScalp: ${tickerPattern} -> binding ${bindingRaw}` : `MetaScalp: ${tickerPattern}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Не удалось отправить тикер в MetaScalp';
        toast.error(message);
      }
    },
    [metaScalpBindings],
  );

  const commitMetaScalpPresetTagInput = useCallback(() => {
    const normalized = normalizeMetaScalpBindingTag(metaScalpPresetTagInput);
    if (!normalized) {
      toast.error('Введите номер линковки (только цифры, до 8 знаков)');
      return;
    }
    let shouldClear = false;
    setMetaScalpBindingPresetTags((prev) => {
      if (prev.includes(normalized)) {
        toast.info('Такая линковка уже в списке');
        return prev;
      }
      if (prev.length >= SCALPING_METASCALP_PRESET_TAGS_MAX) {
        toast.error(`Не больше ${SCALPING_METASCALP_PRESET_TAGS_MAX} линковок`);
        return prev;
      }
      shouldClear = true;
      return [...prev, normalized];
    });
    if (shouldClear) setMetaScalpPresetTagInput('');
  }, [metaScalpPresetTagInput]);

  const removeMetaScalpPresetTag = useCallback((tag: string) => {
    setMetaScalpBindingPresetTags((prev) => prev.filter((t) => t !== tag));
  }, []);

  const openFavoritesBatchInMetaScalp = useCallback(async () => {
    if (metaScalpBindingPresetTags.length === 0) {
      toast.error('Добавьте номера окон (линковки) и нажмите Enter');
      return;
    }
    const futuresRows = sortedRows.filter((r) => r.market === 'futures');
    if (futuresRows.length === 0) {
      toast.error('В избранном нет фьючерсных тикеров');
      return;
    }
    const n = Math.min(futuresRows.length, metaScalpBindingPresetTags.length);
    try {
      for (let i = 0; i < n; i += 1) {
        const row = futuresRows[i];
        const binding = metaScalpBindingPresetTags[i];
        const baseTicker = symbolToBaseTicker(row.symbol);
        const tickerPattern = metaScalpService.buildFuturesTickerPattern(exchangeIdToTradingLabel(row.exchange), baseTicker);
        await metaScalpService.changeTicker({ tickerPattern, binding });
        if (i + 1 < n) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, SCALPING_METASCALP_BATCH_DELAY_MS);
          });
        }
      }
      toast.success(`MetaScalp: отправлено ${n} тикеров`);
      if (futuresRows.length > metaScalpBindingPresetTags.length) {
        toast.info(`Фьючерсов в таблице больше, чем линковок — не отправлено ${futuresRows.length - metaScalpBindingPresetTags.length}`);
      } else if (metaScalpBindingPresetTags.length > futuresRows.length) {
        toast.info(`Линковок больше, чем фьючерсов — не использовано ${metaScalpBindingPresetTags.length - futuresRows.length}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось отправить пакет в MetaScalp';
      toast.error(message);
    }
  }, [metaScalpBindingPresetTags, sortedRows]);

  const selectedVenueMeta = useMemo(() => VENUE_OPTIONS.find((o) => o.value === venueValue) ?? VENUE_OPTIONS[0], [venueValue]);

  const portfolioTicker = portfolioRow ? symbolToBaseTicker(portfolioRow.symbol) : '';
  const portfolioEx = portfolioRow ? exchangeIdToTradingLabel(portfolioRow.exchange) : '';

  const isDesktop = windowWidth > DESKTOP_MIN_WIDTH;

  if (!isDesktop) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] p-4 text-center text-foreground">
        <p className="text-lg">Страница «Скальпинг» доступна только на десктопе (ширина экрана больше 768px).</p>
      </div>
    );
  }

  const scalpingChartArea = (
    isLoading ? (
      isSingleChartGrid ? (
        <div className="h-full min-h-0 animate-pulse rounded-md bg-foreground/10" />
      ) : (
        <div
          className="grid h-full gap-1 p-0"
          style={{
            gridTemplateColumns: `repeat(${gridSize.cols}, 1fr)`,
            gridTemplateRows: `repeat(${gridSize.rows}, 1fr)`,
          }}
        >
          {Array.from({ length: cellCount }).map((_, i) => (
            <div key={i} className="min-h-0 animate-pulse rounded-md bg-foreground/10" />
          ))}
        </div>
      )
    ) : isSingleChartGrid ? (
      <div className="flex h-full min-h-0 flex-col">
        {displaySymbol ? (
          <div className="min-h-0 flex-1 overflow-hidden bg-background">
            <TWChart
              ticker={getChartTicker(exchange, displaySymbol, useFutures)}
              height="100%"
              multiple={100}
              small={chartSmall}
            />
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center p-4 text-center text-sm text-foreground">
            Нет тикеров в списке — выберите биржу или добавьте избранное.
          </div>
        )}
      </div>
    ) : (
      <div
        className="grid h-full min-h-0 gap-1 p-0"
        style={{
          gridTemplateColumns: `repeat(${gridSize.cols}, 1fr)`,
          gridTemplateRows: `repeat(${gridSize.rows}, 1fr)`,
        }}
      >
        {multiChartCells.map((row, index) => {
          if (!row) {
            return <div key={`empty-${index}`} className="min-h-0 bg-background/80" />;
          }
          return (
            <div key={`${rowStorageKey(row)}-${index}`} className="min-h-0 overflow-hidden bg-background">
              <TWChart
                ticker={getChartTicker(row.exchange, row.symbol, row.market === 'futures')}
                height="100%"
                multiple={100}
                small={chartSmall}
              />
            </div>
          );
        })}
      </div>
    )
  );

  const scalpingChartAndPortfolio = (
    <PanelGroup id="scalping-vertical" autoSaveId="scalping-vertical" direction="vertical" className="min-h-0 flex-1">
      <Panel defaultSize={72} minSize={35} className="min-h-0 overflow-hidden rounded-md bg-background">
        {scalpingChartArea}
      </Panel>
      <CryptoArbsResizeHandleHorizontalBar />
      <Panel
        {...portfolioPanelCollapsibleProps}
        id="scalping-portfolio-panel"
        defaultSize={28}
        minSize={positionsTab === null ? 4 : 18}
        maxSize={50}
        className="min-h-0 flex flex-col overflow-hidden rounded-md bg-card text-foreground"
      >
        <CryptoArbsPortfolioTabsPanel
          className="text-foreground"
          activeTab={positionsTab}
          onActiveTabChange={setPositionsTab}
          exchangeBalances={exchangeBalances}
          positions={positions}
          onPositionsChange={setPositions}
          onBalancesChange={setExchangeBalances}
          ticker={portfolioTicker}
          leftExchange={portfolioEx}
          rightExchange={portfolioEx}
          tabsListClassName={cn('shrink-0 bg-card text-foreground', positionsTab === 'balance' && 'pr-40')}
        />
      </Panel>
    </PanelGroup>
  );

  return (
    <div className="flex h-[calc(100vh-52px)] min-h-[420px] min-w-0 gap-1">
      <aside className="flex w-11 shrink-0 flex-col gap-1 border-r border-border/50 bg-card p-1">
        <GridSizeSelectorButton
          value={gridSize}
          onSelect={(size) => {
            setGridSize(size);
          }}
          maxRows={10}
          maxCols={10}
          compact
          triggerVariant="ghost"
          triggerClassName="size-9 shrink-0 border-0 shadow-none"
        />
        <button
          type="button"
          className={cn(
            'flex min-h-10 w-full flex-col items-center justify-center gap-0.5 rounded-md px-0 py-1 text-[10px] leading-tight text-foreground transition-colors hover:bg-accent/50 hover:text-foreground',
            chartSmall ? 'font-bold text-foreground' : 'font-normal',
          )}
          onClick={() => setChartSmall((prev) => !prev)}
          title={chartSmall ? 'Лёгкий график (вкл.) — нажмите для полного' : 'Полный график — нажмите для лёгкого'}
        >
          {chartSmall ? <Zap className="h-4 w-4 shrink-0" /> : <LineChart className="h-4 w-4 shrink-0" />}
          <span>{chartSmall ? 'Лёгкий' : 'Полный'}</span>
        </button>
        <button
          type="button"
          className={cn(
            'flex min-h-10 w-full flex-col items-center justify-center gap-0.5 rounded-md px-0 py-1 text-[10px] leading-tight text-foreground transition-colors hover:bg-accent/50 hover:text-foreground',
            showOrderbook ? 'font-bold text-foreground' : 'font-normal',
          )}
          onClick={() => setShowOrderbook((prev) => !prev)}
          title={showOrderbook ? 'Стакан (вкл.) — нажмите, чтобы скрыть' : 'Стакан (выкл.) — нажмите, чтобы показать'}
        >
          <BookOpen className="h-4 w-4 shrink-0" />
          <span>Стакан</span>
        </button>

        <Button
          type="button"
          variant={listMode === 'all' ? 'default' : 'ghost'}
          size="icon"
          className="size-9 shrink-0 border-0 shadow-none"
          title={listMode === 'all' && listPanelVisible ? 'Все тикеры — нажмите ещё раз, чтобы скрыть список' : 'Все тикеры'}
          onClick={() => onListModeMenuClick('all')}
        >
          <List className="size-4" />
        </Button>
        <Button
          type="button"
          variant={listMode === 'favorites' ? 'default' : 'ghost'}
          size="icon"
          className="size-9 shrink-0 border-0 shadow-none"
          title={listMode === 'favorites' && listPanelVisible ? 'Избранное — нажмите ещё раз, чтобы скрыть список' : 'Избранные'}
          onClick={() => onListModeMenuClick('favorites')}
        >
          <Star className="size-4" />
        </Button>
        <Button
          type="button"
          variant={listMode === 'risk' ? 'default' : 'ghost'}
          size="icon"
          className="size-9 shrink-0 border-0 shadow-none"
          title={listMode === 'risk' && listPanelVisible ? 'Риск менеджер — нажмите ещё раз, чтобы скрыть панель' : 'Риск менеджер'}
          onClick={() => onListModeMenuClick('risk')}
        >
          <ShieldAlert className="size-4" />
        </Button>
      </aside>

      <PanelGroup
        id="scalping-list-main"
        autoSaveId="scalping-list-main-horizontal-v3"
        direction="horizontal"
        className="min-h-0 min-w-0 flex-1"
      >
        <Panel
          ref={listColumnPanelRef}
          id="scalping-tickers-list-panel"
          defaultSize={24}
          minSize={8}
          maxSize={44}
          collapsible
          collapsedSize={0}
          className="min-h-0 min-w-0 overflow-hidden"
          onCollapse={() => setListPanelVisible(false)}
          onExpand={() => setListPanelVisible(true)}
        >
          <div className="bg-card pt-1 rounded-t overflow-hidden flex h-full min-h-0 min-w-0 flex-col gap-2">
            {listMode === 'risk' ? (
              <>
                <div className="flex w-full min-w-0 shrink-0 items-end gap-2 p-2">
                  <div className="min-w-0">
                    <Select value={riskManagerExchange} onValueChange={(value) => setRiskManagerExchange(value as RiskManagerExchangeId)}>
                      <SelectTrigger className="h-9 w-[180px] min-w-0 max-w-full px-2" size="sm">
                        <span className="flex items-center gap-1.5 text-xs text-foreground">
                          {(() => {
                            const src = (exchangeImgMap as Record<string, string>)[getRiskManagerExchangeImgKey(riskManagerExchange)];
                            return src ? <img src={src} alt="" className="h-3.5 w-3.5 shrink-0 rounded-full" /> : null;
                          })()}
                          <span>{RISK_MANAGER_EXCHANGES.find((item) => item.id === riskManagerExchange)?.label ?? 'Bybit'}</span>
                        </span>
                      </SelectTrigger>
                      <SelectContent>
                        {RISK_MANAGER_EXCHANGES.map((item) => (
                          <SelectItem key={item.id} value={item.id} className="text-xs text-foreground">
                            <span className="flex items-center gap-1.5">
                              {(() => {
                                const src = (exchangeImgMap as Record<string, string>)[getRiskManagerExchangeImgKey(item.id)];
                                return src ? <img src={src} alt="" className="h-3.5 w-3.5 shrink-0 rounded-full" /> : null;
                              })()}
                              <span>{item.label}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0">
                    <Select value={riskPreset} onValueChange={(value) => setRiskPreset(value as RiskDatePreset)}>
                      <SelectTrigger className="w-[200px]">
                        <SelectValue placeholder="Период" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="today">Сегодня</SelectItem>
                        <SelectItem value="yesterday">Вчера</SelectItem>
                        <SelectItem value="week">Текущая неделя</SelectItem>
                        <SelectItem value="month">Текущий месяц</SelectItem>
                        <SelectItem value="custom">Произвольный период</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Popover open={riskDatePopoverOpen} onOpenChange={setRiskDatePopoverOpen} modal={false}>
                    <PopoverTrigger>
                      <Button variant="outline" className="min-w-[240px] justify-between font-normal gap-2">
                        <CalendarIcon className="h-4 w-4 shrink-0" />
                        {riskDateRange?.from && riskDateRange?.to
                          ? `${riskDateRange.from.toLocaleDateString('ru-RU')} — ${riskDateRange.to.toLocaleDateString('ru-RU')}`
                          : 'Открыть календарь'}
                        <ChevronDownIcon className="h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto overflow-hidden p-0" align="start">
                      <Calendar
                        mode="range"
                        resetOnSelect
                        numberOfMonths={2}
                        defaultMonth={riskCalendarDateRange?.from ?? riskDateRange?.from ?? new Date()}
                        selected={riskCalendarDateRange}
                        captionLayout="dropdown"
                        onSelect={handleRiskCalendarSelect}
                        className="rounded-lg border shadow-sm"
                      />
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="px-2">
                  <div
                    className={cn(
                      'px-1 py-1 text-4xl font-semibold tabular-nums',
                      riskManagerPnlToday > 0 ? 'text-success' : riskManagerPnlToday < 0 ? 'text-destructive' : 'text-foreground',
                    )}
                  >
                    <span>{`${riskManagerPnlToday >= 0 ? '+' : ''}${riskManagerPnlToday.toFixed(2)} USDT`}</span>
                    {riskManagerPnlPercentOfAccount != null ? (
                      <span className="ml-2 text-xl align-middle">{`(${riskManagerPnlPercentOfAccount.toFixed(2)}%)`}</span>
                    ) : null}
                  </div>
                </div>
                <div className="px-2">
                  <ChartContainer
                    config={riskManagerEquityChartConfig}
                    className="h-[170px] w-full [&_.recharts-cartesian-axis-tick_text]:fill-foreground"
                  >
                    <RechartsLineChart data={riskManagerEquitySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <ReferenceLine y={0} stroke="hsl(var(--border))" strokeDasharray="4 4" />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'currentColor' }} minTickGap={28} />
                      <YAxis
                        tick={{ fontSize: 10, fill: 'currentColor' }}
                        width={36}
                        tickFormatter={(value) =>
                          `${new Intl.NumberFormat('en-US', {
                            notation: 'compact',
                            maximumFractionDigits: 1,
                          }).format(value as number)}$`
                        }
                      />
                      <ChartTooltip
                        content={<ChartTooltipContent formatter={(value) => [`${Number(value).toFixed(2)} USDT`, 'Эквити']} />}
                      />
                      <Line
                        type="monotone"
                        dataKey="equityPositive"
                        stroke="var(--color-equityPositive)"
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="equityNegative"
                        stroke="var(--color-equityNegative)"
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    </RechartsLineChart>
                  </ChartContainer>
                </div>
                <div className="px-2 pb-1">
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border/40 pt-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7">
                    {(
                      [
                        {
                          label: 'Винрейт',
                          value: riskManagerDealsLoading ? '—' : `${riskManagerClosedDealStats.winRatePercent.toFixed(1)}%`,
                          valueClass: 'text-foreground',
                        },
                        {
                          label: 'Прибыльных',
                          value: riskManagerDealsLoading ? '—' : String(riskManagerClosedDealStats.profitableTrades),
                          valueClass: 'text-foreground',
                        },
                        {
                          label: 'Убыточных',
                          value: riskManagerDealsLoading ? '—' : String(riskManagerClosedDealStats.losingTrades),
                          valueClass: 'text-foreground',
                        },
                        {
                          label: 'Всего прибыли',
                          value: riskManagerDealsLoading
                            ? '—'
                            : `${riskManagerClosedDealStats.totalProfitUsdt >= 0 ? '+' : ''}${riskManagerClosedDealStats.totalProfitUsdt.toFixed(2)} $`,
                          valueClass:
                            riskManagerClosedDealStats.totalProfitUsdt > 0
                              ? 'text-success'
                              : riskManagerClosedDealStats.totalProfitUsdt < 0
                                ? 'text-destructive'
                                : 'text-foreground',
                        },
                        {
                          label: 'Всего убытка',
                          value: riskManagerDealsLoading
                            ? '—'
                            : riskManagerClosedDealStats.totalLossUsdt === 0
                              ? '0.00 $'
                              : `${riskManagerClosedDealStats.totalLossUsdt.toFixed(2)} $`,
                          valueClass: riskManagerClosedDealStats.totalLossUsdt < 0 ? 'text-destructive' : 'text-foreground',
                        },
                        {
                          label: 'Средняя прибыль',
                          value:
                            riskManagerDealsLoading || riskManagerClosedDealStats.profitableTrades === 0
                              ? '—'
                              : `+${riskManagerClosedDealStats.avgProfitUsdt.toFixed(2)} $`,
                          valueClass: 'text-success',
                        },
                        {
                          label: 'Средний убыток',
                          value:
                            riskManagerDealsLoading || riskManagerClosedDealStats.losingTrades === 0
                              ? '—'
                              : `${riskManagerClosedDealStats.avgLossUsdt.toFixed(2)} $`,
                          valueClass: 'text-destructive',
                        },
                      ] as const
                    ).map((item) => (
                      <div key={item.label} className="min-w-0">
                        <div className="truncate text-[10px] text-foreground/70">{item.label}</div>
                        <div className={cn('text-xs font-medium tabular-nums', item.valueClass)}>{item.value}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="min-h-0 min-w-0 flex-1 overflow-auto pr-2">
                  <Table className="border-0 w-full min-w-0 text-[11px] [&_tr]:border-0 [&_th]:px-1 [&_td]:px-1" wrapperClassName="min-w-0">
                    <TableHeader className="[&_tr]:border-0">
                      <TableRow className="border-0">
                        <TableHead className="min-w-0">Тикер</TableHead>
                        <TableHead className="text-left min-w-0">Направление</TableHead>
                        <TableHead className="text-left min-w-0">Оборот</TableHead>
                        <TableHead className="text-left min-w-0">Размер</TableHead>
                        <TableHead className="text-right min-w-0">Процент</TableHead>
                        <TableHead className="text-right min-w-0">Чистая прибыль</TableHead>
                        <TableHead className="text-right min-w-0">Время закрытия</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {riskManagerDealsLoading ? (
                        <TableRow>
                          <TableCell colSpan={7} className="text-center text-foreground text-sm py-8">
                            Загрузка…
                          </TableCell>
                        </TableRow>
                      ) : riskManagerDeals.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={7} className="text-center text-foreground text-sm py-8">
                            За сегодня закрытых позиций нет.
                          </TableCell>
                        </TableRow>
                      ) : (
                        riskManagerDeals.map((deal) => (
                          <TableRow
                            key={deal.id}
                            className="cursor-pointer"
                            onClick={() => {
                              setVenueValue(formatVenueValue('bybit', 'futures'));
                              setChartSymbolInUrl(deal.symbol);
                            }}
                          >
                            <TableCell className="min-w-0 max-w-[7.5rem] font-mono truncate" title={deal.symbol}>
                              {deal.symbol}
                            </TableCell>
                            <TableCell className="min-w-0 text-left">{deal.side || '—'}</TableCell>
                            <TableCell className="min-w-0 text-left tabular-nums">{formatRiskManagerCompactAmount(deal.size)}</TableCell>
                            <TableCell className="min-w-0 text-left tabular-nums">
                              {deal.volumeUsdt > 0 ? deal.volumeUsdt.toFixed(1) : '—'}
                            </TableCell>
                            <TableCell
                              className={cn(
                                'min-w-0 text-right tabular-nums font-medium',
                                deal.percent > 0 ? 'text-success' : deal.percent < 0 ? 'text-destructive' : 'text-foreground',
                              )}
                            >
                              {deal.percent ? `${deal.percent.toFixed(2)}%` : '—'}
                            </TableCell>
                            <TableCell
                              className={cn(
                                'min-w-0 text-right tabular-nums font-medium',
                                deal.pnl > 0 ? 'text-success' : deal.pnl < 0 ? 'text-destructive' : 'text-foreground',
                              )}
                            >
                              {`${deal.pnl.toFixed(2)}$`}
                            </TableCell>
                            <TableCell className="min-w-0 text-right tabular-nums">
                              {deal.closedAtMs
                                ? `${new Date(deal.closedAtMs).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })} ${new Date(deal.closedAtMs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
                                : '—'}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </>
            ) : (
              <>
                {listMode === 'favorites' && (
                  <div className="flex w-full min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-border/50 bg-card/60 px-2 py-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                      {metaScalpBindingPresetTags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-0.5 rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-foreground"
                        >
                          {tag}
                          <button
                            type="button"
                            className="inline-flex rounded p-0.5 text-foreground/70 hover:bg-accent hover:text-foreground"
                            title="Убрать"
                            onClick={() => removeMetaScalpPresetTag(tag)}
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                      <Input
                        value={metaScalpPresetTagInput}
                        onChange={(e) => setMetaScalpPresetTagInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitMetaScalpPresetTagInput();
                          }
                        }}
                        placeholder="001"
                        inputMode="numeric"
                        autoComplete="off"
                        className="h-7 w-[4.5rem] shrink-0 px-1.5 text-[11px] font-mono"
                        title="Номер линковки; Enter — добавить тег"
                      />
                    </div>
                    <Button type="button" size="sm" className="h-7 shrink-0 text-xs" onClick={() => void openFavoritesBatchInMetaScalp()}>
                      Открыть в MetaScalp
                    </Button>
                  </div>
                )}
                {listMode === 'all' && (
                  <div className="flex w-full min-w-0 shrink-0 flex-nowrap items-center gap-1.5 p-2">
                    <div className="w-[11.5rem] shrink-0">
                      <Select
                        value={venueValue}
                        onValueChange={(v) => {
                          setKucoinSpotUrlAutoPickPending(false);
                          setVenueValue(v);
                        }}
                      >
                        <SelectTrigger className="h-9 w-full min-w-0 max-w-full px-2" size="sm">
                          <ScalpingVenueOptionLabel
                            imgKey={selectedVenueMeta.imgKey}
                            name={selectedVenueMeta.name}
                            market={selectedVenueMeta.market}
                          />
                        </SelectTrigger>
                        <SelectContent className="max-h-[min(70vh,480px)]">
                          {VENUE_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs text-foreground">
                              <ScalpingVenueOptionLabel imgKey={opt.imgKey} name={opt.name} market={opt.market} />
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-foreground/70" />
                      <Input
                        type="text"
                        autoComplete="off"
                        placeholder="Тикер"
                        value={tickerSearchInput}
                        onChange={(e) => setTickerSearchInput(e.target.value.slice(0, SCALPING_FILTER_INPUT_MAX_LEN))}
                        className="h-9 pl-7 text-xs"
                      />
                    </div>
                    <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={() => setFiltersDialogOpen(true)}>
                      <Filter className="size-4" />
                      {activeFiltersCount > 0 ? `Фильтры (${activeFiltersCount})` : 'Фильтры'}
                    </Button>
                    <ScalpingFiltersDialog
                      open={filtersDialogOpen}
                      onOpenChange={setFiltersDialogOpen}
                      values={scalpingFiltersValues}
                      onChange={onScalpingFiltersChange}
                      showListingDaysFilter={showListingDaysFilter}
                      onReset={resetScalpingFilters}
                    />
                  </div>
                )}
                <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                  <ScalpingTickersTable
                    rows={sortedRows}
                    isLoading={isLoading}
                    natrLoading={natrLoading}
                    natrTf={natrTf}
                    emptyMessage={
                      listMode === 'favorites'
                        ? 'Нет избранных тикеров.'
                        : natrLoading && candleWindowFilterActive
                          ? 'Считаем NATR, оборот и сделки…'
                          : 'Нет данных по выбранной площадке.'
                    }
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onSortChange={(key, dir) => {
                      setSortKey(key);
                      setSortDir(dir);
                    }}
                    selectedRowKey={highlightedRowKey}
                    onRowClick={(row) => {
                      setChartSymbolInUrl(row.symbol);
                    }}
                    rowKey={rowStorageKey}
                    showFavoriteColumn
                    favoriteSet={favoriteSet}
                    onToggleFavorite={toggleFavorite}
                    showVenueColumn={listMode === 'favorites'}
                    showListingDateColumn={showListingDateColumn}
                    showMetaScalpColumn={listMode === 'favorites'}
                    metaScalpBindings={metaScalpBindings}
                    onMetaScalpBindingChange={(key, value) => {
                      setMetaScalpBindings((prev) => ({ ...prev, [key]: value }));
                    }}
                    onMetaScalpSubmit={(row, key) => {
                      void submitMetaScalpBinding(row, key);
                    }}
                    metaScalpInputMaxLen={SCALPING_FILTER_INPUT_MAX_LEN}
                  />
                </div>
              </>
            )}
          </div>
        </Panel>

        {listPanelVisible && <CryptoArbsResizeHandleVerticalBar />}

        <Panel defaultSize={76} minSize={55} className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          {showOrderbook ? (
            <PanelGroup
              id="scalping-main-orderbook"
              autoSaveId="scalping-main-orderbook-h-v1"
              direction="horizontal"
              className="min-h-0 min-w-0 flex-1"
            >
              <Panel defaultSize={76} minSize={55} className="flex min-h-0 min-w-0 flex-col overflow-hidden">
                {scalpingChartAndPortfolio}
              </Panel>
              <CryptoArbsResizeHandleVerticalBar />
              <Panel defaultSize={24} minSize={18} maxSize={36} className="min-h-0 min-w-0 overflow-hidden rounded-md">
                {orderbookLeg ? (
                  <CryptoArbsScalpingOrderbookWidget
                    exchange={orderbookLeg.exchange}
                    ticker={orderbookLeg.ticker}
                    quoteSymbol={orderbookLeg.quoteSymbol}
                    showHeader={false}
                  />
                ) : null}
              </Panel>
            </PanelGroup>
          ) : (
            scalpingChartAndPortfolio
          )}
        </Panel>
      </PanelGroup>
    </div>
  );
};
