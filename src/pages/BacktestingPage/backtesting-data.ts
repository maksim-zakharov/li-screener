// @ts-nocheck
import type { HistoryObject } from 'alor-api';
import { lastValueFrom } from 'rxjs';

import type { ResolutionString } from '@/assets/charting_library';
import type { DataService } from '@/api/common/data.service';
import { okxFuturesService } from '@/api/common/cex/okx/okx-futures.service';
import i18n from '../../i18n/i18n';
import {
  buildChartTickerHistory,
  chartTickerHistoryParts,
  normalizeChartHistoryPayload,
} from '@/api/common/chart-history-merge';
import {
  aggregateSpreadHistoryToResolution,
  resolveSpreadLegsSourceResolution,
} from '@/api/common/spread-m1-aggregate';
import { fetchMoexRubfFundingHistory, MOEX_ISS_INTERVAL_DAY } from '@/api/common/moex/moex-rubf-funding.service';
import { useChartDisplaySettingsStore } from '@/components/TWChart/modules/chart-display-settings/chart-display-settings';

import {
  getBacktestingSpreadParity,
  isBacktestingAlfaForexLeg,
  isBacktestingBcsForexLeg,
  isBacktestingCifraLeg,
  isBacktestingFxproEnergySpotLeg,
  isBacktestingFxproMetalSpotLeg,
  isBacktestingTwelveDataLeg,
  isBacktestingVantageLeg,
  type BacktestingPairConfig,
  type BacktestingTimeframe,
} from './backtesting-config';
import {
  getBacktestingCexFundingRef,
  isBacktestingCexFundingLeg,
} from './backtesting-cex-funding';
import {
  getBacktestingMoexRubfFundingSymbol,
  isBacktestingMoexRubfLeg,
} from './backtesting-moex-funding';
import { isBacktestingForexLeg } from './backtesting-leg-buying-power';
import type { BacktestAlignedBar, BacktestLoadProgress, BacktestLoadTask, BacktestLoadedData } from './backtesting-types';
import type { FundingHistoryItem } from '@/api/pump-api';

/** Биржа/источник для очереди загрузки свечей бэктеста */
export type BacktestingLegLoadVenue =
  | 'MOEX'
  | 'HYPERLIQUID'
  | 'BINANCE'
  | 'BYBIT'
  | 'ASTER'
  | 'HOTCOIN'
  | 'GATE'
  | 'OKX'
  | 'BLOFIN'
  | 'XT'
  | 'FXPRO'
  | 'ALFAFX'
  | 'BCSFX'
  | 'VANTAGE'
  | 'TWELVEDATA'
  | 'CIFRA';

/** Группа ног одной биржи (внутри — параллельная загрузка) */
export interface BacktestingLegLoadVenueGroup {
  /** Биржа/источник */
  venue: BacktestingLegLoadVenue;
  /** Символы ног этой биржи (порядок как в паре) */
  symbols: string[];
}

/**
 * Биржа загрузки ноги: одна очередь на источник (MOEX / HL / FXPRO / …).
 * FXPRO включает bare XAUUSD, `*_xp`, `#Cocoa_*` — тот же cTrader/FXPRO backend.
 */
export function getBacktestingLegLoadVenue(symbol: string): BacktestingLegLoadVenue {
  const trimmed = symbol.trim();
  const upper = trimmed.toUpperCase();
  if (upper.startsWith('HYPERLIQUID:')) {
    return 'HYPERLIQUID';
  }
  if (upper.startsWith('BINANCE:')) {
    return 'BINANCE';
  }
  if (upper.startsWith('BYBIT:')) {
    return 'BYBIT';
  }
  if (upper.startsWith('ASTER:')) {
    return 'ASTER';
  }
  if (upper.startsWith('HOTCOIN:')) {
    return 'HOTCOIN';
  }
  if (upper.startsWith('GATEIO:') || upper.startsWith('GATE:')) {
    return 'GATE';
  }
  if (upper.startsWith('OKX:')) {
    return 'OKX';
  }
  if (upper.startsWith('BLOFIN:')) {
    return 'BLOFIN';
  }
  if (upper.startsWith('XT:')) {
    return 'XT';
  }
  if (isBacktestingTwelveDataLeg(trimmed)) {
    return 'TWELVEDATA';
  }
  if (isBacktestingCifraLeg(trimmed)) {
    return 'CIFRA';
  }
  if (isBacktestingAlfaForexLeg(trimmed)) {
    return 'ALFAFX';
  }
  if (isBacktestingBcsForexLeg(trimmed)) {
    return 'BCSFX';
  }
  if (isBacktestingVantageLeg(trimmed)) {
    return 'VANTAGE';
  }
  if (
    upper.startsWith('FXPRO:') ||
    upper.startsWith('FOREX:') ||
    trimmed.endsWith('_xp') ||
    trimmed.startsWith('#') ||
    isBacktestingFxproMetalSpotLeg(trimmed) ||
    isBacktestingFxproEnergySpotLeg(trimmed) ||
    upper === 'USDRUB' ||
    upper === 'EURRUB' ||
    upper === 'USDCNH' ||
    upper === 'EURCNH'
  ) {
    return 'FXPRO';
  }
  return 'MOEX';
}

/**
 * Группирует ноги по бирже: порядок групп = первое появление биржи в `legs`.
 */
export function groupBacktestingLegsByLoadVenue(legs: readonly string[]): BacktestingLegLoadVenueGroup[] {
  const groups: BacktestingLegLoadVenueGroup[] = [];
  const indexByVenue = new Map<BacktestingLegLoadVenue, number>();
  for (const symbol of legs) {
    const venue = getBacktestingLegLoadVenue(symbol);
    const existingIdx = indexByVenue.get(venue);
    if (existingIdx == null) {
      indexByVenue.set(venue, groups.length);
      groups.push({ venue, symbols: [symbol] });
      continue;
    }
    groups[existingIdx]!.symbols.push(symbol);
  }
  return groups;
}

/**
 * Загрузка ног: биржи параллельно, тикеры внутри биржи — строго по очереди.
 */
export async function mapBacktestingLegsByVenueConcurrency<T>(
  groups: readonly BacktestingLegLoadVenueGroup[],
  mapLeg: (symbol: string, venue: BacktestingLegLoadVenue) => Promise<T>,
): Promise<Record<string, T>> {
  const out: Record<string, T> = {};
  await Promise.all(
    groups.map(async (group) => {
      for (const symbol of group.symbols) {
        out[symbol] = await mapLeg(symbol, group.venue);
      }
    }),
  );
  return out;
}

const TIMEFRAME_RESOLUTION: Record<BacktestingTimeframe, ResolutionString> = {
  '5m': '5',
  '15m': '15',
  '1h': '60',
};

/** Секунд в баре для пагинации назад */
function resolutionTfSec(resolution: ResolutionString): number {
  switch (resolution) {
    case '1':
      return 60;
    case '5':
      return 300;
    case '15':
      return 900;
    case '60':
      return 3600;
    default:
      return 900;
  }
}

/**
 * Alor getHistory отдаёт не больше ~5000 свечей за запрос (15м ≈ 52 дня).
 * Для длинных периодов бэктеста листаем назад по `prev` / oldest.
 */
const BACKTESTING_HISTORY_PAGE_COUNT_BACK = 5_000;
/** Защита от бесконечного листания (5м ≈ год → ~70 страниц) */
const BACKTESTING_HISTORY_MAX_PAGES = 80;
/**
 * Жёсткий потолок выровненных баров (~1.7 года 15м круглосуточно).
 * Больше — риск OOM в Chrome (сырые ноги + спред + aligned + UI).
 */
export const BACKTESTING_MAX_ALIGNED_BARS = 60_000;

/**
 * Обрезает `toSec` до «сейчас»: иначе при dateTo в будущем (экспирация / ручной период)
 * запрос и FF могут дать бары с временем впереди реальных свечей.
 */
export function clampBacktestingPeriodToNow(
  fromSec: number,
  toSec: number,
  nowSec: number = Math.floor(Date.now() / 1000),
): { fromSec: number; toSec: number } {
  const safeNow = Number.isFinite(nowSec) ? nowSec : Math.floor(Date.now() / 1000);
  const clampedTo = Math.min(toSec, safeNow);
  return {
    fromSec,
    toSec: clampedTo >= fromSec ? clampedTo : fromSec,
  };
}

function sortHistory(history: HistoryObject[]): HistoryObject[] {
  return [...history].sort((a, b) => a.time - b.time);
}

/** Ответ getChartData: история + курсоры пагинации TradingView */
interface BacktestingChartDataPage {
  /** Свечи страницы */
  history?: HistoryObject[];
  /** Курсор вперёд */
  next?: number;
  /** Курсор назад (unix sec) */
  prev?: number;
}

/**
 * TV resolution (`15` / `60` / `1D`) → секунды бара для OKX `okxBarFromTf` / parseTimeframe.
 */
function backtestingResolutionToOkxTf(resolution: ResolutionString): string {
  const code = resolution.slice(-1);
  if (['D', 'W', 'M', 'Y'].includes(code)) {
    return resolution;
  }
  if (code === 'S') {
    return String(Number(resolution.slice(0, -1)) || 0);
  }
  if (code === 'H') {
    return String((Number(resolution.slice(0, -1)) || 0) * 3600);
  }
  return String(Number(resolution) * 60);
}

/**
 * OKX: мимо getChartData/Observable — тот же transport, что funding (`fetchCexPublicGetJson`).
 * Пагинация history-candles внутри {@link okxFuturesService.fetchHistory}.
 */
async function fetchOkxBacktestingLegCandles(
  symbol: string,
  resolution: ResolutionString,
  fromSec: number,
  toSec: number,
): Promise<HistoryObject[]> {
  const colon = symbol.indexOf(':');
  const apiSymbol = colon >= 0 ? symbol.slice(colon + 1) : symbol;
  const history = await okxFuturesService.fetchHistory({
    tf: backtestingResolutionToOkxTf(resolution),
    fromSec,
    toSec,
    symbol: apiSymbol,
  });
  return sortHistory(history.filter((c) => c.time >= fromSec && c.time <= toSec));
}

/**
 * Загружает свечи ноги за период с пагинацией назад (Alor ~5000 свечей/запрос).
 * Без фильтра сессии — как DataFeed: сессию режет склейка {@link buildChartTickerHistory}.
 */
export async function fetchBacktestingLegCandles(
  dataService: DataService,
  symbol: string,
  timeframe: BacktestingTimeframe,
  fromSec: number,
  toSec: number,
  _pairLegs?: readonly string[],
  legsResolution?: ResolutionString,
): Promise<HistoryObject[]> {
  const resolution = legsResolution ?? TIMEFRAME_RESOLUTION[timeframe];
  if (symbol.trim().toUpperCase().startsWith('OKX:')) {
    return fetchOkxBacktestingLegCandles(symbol, resolution, fromSec, toSec);
  }
  const tfSec = resolutionTfSec(resolution);
  const byTime = new Map<number, HistoryObject>();
  let pageTo = toSec;
  let firstDataRequest = true;

  for (let page = 0; page < BACKTESTING_HISTORY_MAX_PAGES; page += 1) {
    if (pageTo < fromSec) {
      break;
    }

    const spanSec = Math.max(pageTo - fromSec, tfSec);
    const countBack = Math.min(Math.ceil(spanSec / tfSec) + 48, BACKTESTING_HISTORY_PAGE_COUNT_BACK);
    const result = (await lastValueFrom(
      dataService.getChartData(symbol, resolution, {
        from: fromSec,
        to: pageTo,
        firstDataRequest,
        countBack,
      }),
    )) as BacktestingChartDataPage;
    firstDataRequest = false;

    const history = normalizeChartHistoryPayload(result);
    if (history.length === 0) {
      break;
    }

    let oldestInPage = Number.POSITIVE_INFINITY;
    for (const candle of history) {
      if (candle.time < oldestInPage) {
        oldestInPage = candle.time;
      }
      if (candle.time >= fromSec && candle.time <= toSec) {
        byTime.set(candle.time, candle);
      }
    }

    if (!(oldestInPage < Number.POSITIVE_INFINITY) || oldestInPage <= fromSec) {
      break;
    }

    const prevCursor =
      result != null && typeof result.prev === 'number' && Number.isFinite(result.prev)
        ? result.prev
        : oldestInPage - tfSec;
    if (!(prevCursor < pageTo)) {
      break;
    }
    pageTo = prevCursor;
  }

  return sortHistory([...byTime.values()]);
}

/**
 * Склейка как у TWChart/DataFeed: {@link buildChartTickerHistory}
 * (multiples, forward-fill, сессия MOEX, выходные).
 */
function buildSpreadHistory(
  pair: BacktestingPairConfig,
  partsMap: Map<string, HistoryObject[]>,
): HistoryObject[] {
  const parts = chartTickerHistoryParts(pair.label);
  if (parts.length === 0) {
    return [];
  }
  if (parts.length === 1) {
    return partsMap.get(parts[0]!) ?? [];
  }

  return buildChartTickerHistory(pair.label, partsMap);
}

interface AlignedLegCloseIndex {
  /** time → close */
  byTime: Map<number, number>;
  /** Отсортированные timestamps для forward-fill */
  sortedTimes: number[];
  /** Разрешён last close ≤ time (forex / Hyperliquid) */
  allowForwardFill: boolean;
}

/**
 * Close ноги на timestamp: точное совпадение, для forex/HL — last close ≤ time (как forward-fill склейки).
 */
function lookupAlignedLegClose(index: AlignedLegCloseIndex, time: number): number | null {
  const exact = index.byTime.get(time);
  if (exact != null) {
    return exact;
  }
  if (!index.allowForwardFill || index.sortedTimes.length === 0) {
    return null;
  }

  let lo = 0;
  let hi = index.sortedTimes.length - 1;
  let bestIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const midTime = index.sortedTimes[mid]!;
    if (midTime <= time) {
      bestIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (bestIdx < 0) {
    return null;
  }
  return index.byTime.get(index.sortedTimes[bestIdx]!) ?? null;
}

function buildAlignedBars(
  legs: string[],
  legHistories: Record<string, HistoryObject[]>,
  spreadHistory: HistoryObject[],
  spreadParity: number,
): BacktestAlignedBar[] {
  const fairClose = spreadParity > 0 ? spreadParity : 1;
  const legIndexes = new Map<string, AlignedLegCloseIndex>();
  for (const leg of legs) {
    const byTime = new Map<number, number>();
    for (const candle of legHistories[leg] ?? []) {
      byTime.set(candle.time, candle.close);
    }
    legIndexes.set(leg, {
      byTime,
      sortedTimes: [...byTime.keys()].sort((a, b) => a - b),
      allowForwardFill: isBacktestingForexLeg(leg),
    });
  }

  const bars: BacktestAlignedBar[] = [];
  for (const candle of spreadHistory) {
    const legCloses: Record<string, number> = {};
    let hasAllLegs = true;
    for (const leg of legs) {
      const index = legIndexes.get(leg);
      const close = index != null ? lookupAlignedLegClose(index, candle.time) : null;
      if (close == null) {
        hasAllLegs = false;
        break;
      }
      legCloses[leg] = close;
    }
    if (!hasAllLegs) {
      continue;
    }
    const openRatio = candle.open / fairClose;
    const closeRatio = candle.close / fairClose;
    const highRatio = candle.high / fairClose;
    const lowRatio = candle.low / fairClose;
    bars.push({
      time: candle.time,
      ratio: closeRatio,
      openRatio,
      highRatio: Math.max(openRatio, closeRatio, highRatio),
      lowRatio: Math.min(openRatio, closeRatio, lowRatio),
      legCloses,
    });
  }

  return bars;
}

/** Макс. записей кэша загрузок (пара × ТФ × период). */
const BACKTESTING_DATA_CACHE_MAX = 24;

/** Кэш alignedBars / funding: повторный старт без смены тикеров и диапазона. */
const backtestingDataCache = new Map<string, BacktestLoadedData>();

/**
 * Ключ кэша загрузки бэктеста (тикеры + ТФ + запрошенный период + aggregateFromM1).
 * Важно: период — до clampToNow (endOf day «сегодня» иначе каждую секунду новый ключ).
 */
export function buildBacktestingDataCacheKey(
  pair: BacktestingPairConfig,
  timeframe: BacktestingTimeframe,
  requestedFromSec: number,
  requestedToSec: number,
  aggregateFromM1: boolean,
): string {
  const legs = pair.legs.map((leg) => leg.symbol).join('/');
  /** cf2 — кэш с подгрузкой CEX-фандинга Binance/Bybit */
  return `${pair.id}\0${legs}\0${timeframe}\0${requestedFromSec}\0${requestedToSec}\0${aggregateFromM1 ? '1' : '0'}\0cf2`;
}

/** Сброс кэша загрузок (тесты / смена окружения). */
export function clearBacktestingDataCache(): void {
  backtestingDataCache.clear();
}

function rememberBacktestingDataCache(key: string, data: BacktestLoadedData): void {
  if (backtestingDataCache.has(key)) {
    backtestingDataCache.delete(key);
  }
  backtestingDataCache.set(key, data);
  while (backtestingDataCache.size > BACKTESTING_DATA_CACHE_MAX) {
    const oldest = backtestingDataCache.keys().next().value;
    if (oldest == null) {
      break;
    }
    backtestingDataCache.delete(oldest);
  }
}

/**
 * Загружает свечи по ногам и строит историю спреда за период.
 * Пайплайн как DataFeed: ноги (опц. младший ТФ) → buildChartTickerHistory → aggregate → aligned.
 * Повтор с теми же тикерами/ТФ/периодом отдаёт кэш без сетевых запросов.
 */
export async function fetchBacktestingData(
  dataService: DataService,
  pair: BacktestingPairConfig,
  timeframe: BacktestingTimeframe,
  fromSec: number,
  toSec: number,
  onProgress?: (progress: BacktestLoadProgress) => void,
): Promise<BacktestLoadedData> {
  const requestedFromSec = fromSec;
  const requestedToSec = toSec;
  const legs = pair.legs.map((leg) => leg.symbol);
  const rubfLegs = legs.filter((symbol) => isBacktestingMoexRubfLeg(symbol));
  const cexFundingLegs = legs.filter((symbol) => isBacktestingCexFundingLeg(symbol));
  const fundingLegs = [...rubfLegs, ...cexFundingLegs];
  const spreadParity = getBacktestingSpreadParity(pair);
  const chartResolution = TIMEFRAME_RESOLUTION[timeframe];
  const aggregateFromM1 = useChartDisplaySettingsStore.getState().aggregateSpreadFromM1 === true;
  const legsResolution = resolveSpreadLegsSourceResolution(chartResolution, aggregateFromM1);
  const totalSteps = legs.length + fundingLegs.length + 1;
  /** Ключ по выбранному периоду UI, не по clamp(now) — иначе miss каждую секунду. */
  const cacheKey = buildBacktestingDataCacheKey(
    pair,
    timeframe,
    requestedFromSec,
    requestedToSec,
    aggregateFromM1,
  );
  const legHistories: Record<string, HistoryObject[]> = {};
  const legFundingHistories: Record<string, FundingHistoryItem[]> = {};

  const loadTasks: BacktestLoadTask[] = [
    ...legs.map((symbol) => ({
      id: `leg-${symbol}`,
      label: i18n.t('backtesting.loadTasks.loadingSymbol', { symbol }),
      status: 'pending' as const,
    })),
    ...fundingLegs.map((symbol) => {
      const fundingSymbol =
        getBacktestingMoexRubfFundingSymbol(symbol) ?? getBacktestingCexFundingRef(symbol)?.apiSymbol;
      return {
        id: `fund-${symbol}`,
        label: fundingSymbol != null
          ? i18n.t('backtesting.loadTasks.fundingSymbol', { symbol: fundingSymbol })
          : i18n.t('backtesting.loadTasks.fundingSymbol', { symbol }),
        status: 'pending' as const,
      };
    }),
    {
      id: 'build-spread',
      label: i18n.t('backtesting.loadTasks.buildingSpread'),
      status: 'pending' as const,
    },
  ];

  const reportProgress = (label: string): void => {
    const completed = loadTasks.filter((task) => task.status === 'done').length;
    onProgress?.({
      current: completed,
      total: totalSteps,
      label,
      tasks: loadTasks.map((task) => ({ ...task })),
    });
  };

  const setTaskStatus = (id: string, status: BacktestLoadTask['status']): void => {
    const task = loadTasks.find((item) => item.id === id);
    if (task != null) {
      task.status = status;
    }
  };

  const cached = backtestingDataCache.get(cacheKey);
  if (cached != null) {
    for (const task of loadTasks) {
      task.status = 'done';
    }
    reportProgress(i18n.t('backtesting.loadTasks.fromCache'));
    return cached;
  }

  const clamped = clampBacktestingPeriodToNow(requestedFromSec, requestedToSec);
  fromSec = clamped.fromSec;
  toSec = clamped.toSec;

  reportProgress(i18n.t('backtesting.loadTasks.loadingData'));

  /**
   * Свечи ног и фандинг — параллельно друг с другом.
   * Биржи ног — параллельно, тикеры внутри биржи — последовательно.
   * Фандинги разных *RUBF-ног — строго по очереди (один ISS/API).
   */
  const venueGroups = groupBacktestingLegsByLoadVenue(legs);
  const loadLegsPromise = mapBacktestingLegsByVenueConcurrency(venueGroups, async (symbol, venue) => {
    setTaskStatus(`leg-${symbol}`, 'loading');
    reportProgress(
      i18n.t('backtesting.loadTasks.loadingVenue', {
        venue,
        symbols: symbol,
      }),
    );
    const history = await fetchBacktestingLegCandles(
      dataService,
      symbol,
      timeframe,
      fromSec,
      toSec,
      legs,
      legsResolution,
    );
    setTaskStatus(`leg-${symbol}`, 'done');
    reportProgress(
      i18n.t('backtesting.loadTasks.loadingVenue', {
        venue,
        symbols: symbol,
      }),
    );
    return history;
  });

  const loadFundingPromise = (async (): Promise<void> => {
    for (const symbol of fundingLegs) {
      setTaskStatus(`fund-${symbol}`, 'loading');
      const moexFundingSymbol = getBacktestingMoexRubfFundingSymbol(symbol);
      const cexFunding = getBacktestingCexFundingRef(symbol);
      const fundingLabel = moexFundingSymbol ?? cexFunding?.apiSymbol ?? symbol;
      reportProgress(i18n.t('backtesting.loadTasks.fundingSymbol', { symbol: fundingLabel }));
      if (moexFundingSymbol != null) {
        legFundingHistories[symbol] = await fetchMoexRubfFundingHistory({
          symbol: moexFundingSymbol,
          startTimeMs: fromSec * 1000,
          endTimeMs: toSec * 1000,
          issInterval: MOEX_ISS_INTERVAL_DAY,
        });
      } else if (cexFunding != null) {
        try {
          legFundingHistories[symbol] = await dataService.getFundingHistory(
            cexFunding.exchange,
            cexFunding.apiSymbol,
            {
              start_time: fromSec * 1000,
              end_time: toSec * 1000,
            },
          );
        } catch {
          legFundingHistories[symbol] = [];
        }
      }
      setTaskStatus(`fund-${symbol}`, 'done');
      reportProgress(i18n.t('backtesting.loadTasks.fundingSymbol', { symbol: fundingLabel }));
    }
  })();

  const [loadedHistories] = await Promise.all([loadLegsPromise, loadFundingPromise]);
  Object.assign(legHistories, loadedHistories);

  setTaskStatus('build-spread', 'loading');
  reportProgress(i18n.t('backtesting.loadTasks.buildingSpread'));

  const partsMap = new Map<string, HistoryObject[]>();
  for (const leg of legs) {
    partsMap.set(leg, legHistories[leg] ?? []);
  }

  // Сессия MOEX / выходные / multiples — внутри buildChartTickerHistory (как DataFeed)
  let spreadHistory = sortHistory(buildSpreadHistory(pair, partsMap));
  if (legsResolution !== chartResolution) {
    spreadHistory = aggregateSpreadHistoryToResolution(spreadHistory, chartResolution);
  }

  const alignedBars = buildAlignedBars(legs, legHistories, spreadHistory, spreadParity).filter(
    (bar) => bar.time <= toSec,
  );

  // Сырые свечи ног/спреда больше не нужны движку — отпускаем под GC
  for (const leg of legs) {
    delete legHistories[leg];
  }
  partsMap.clear();

  if (alignedBars.length > BACKTESTING_MAX_ALIGNED_BARS) {
    throw new Error(
      i18n.t('backtesting.errors.tooManyBars', {
        count: alignedBars.length,
        max: BACKTESTING_MAX_ALIGNED_BARS,
      }),
    );
  }

  setTaskStatus('build-spread', 'done');
  reportProgress(i18n.t('backtesting.loadTasks.done'));

  const loaded: BacktestLoadedData = {
    legHistories: {},
    spreadHistory: [],
    alignedBars,
    legFundingHistories,
  };
  rememberBacktestingDataCache(cacheKey, loaded);
  return loaded;
}

/** Части chart-тикера (реэкспорт для тестов) */
export { chartTickerHistoryParts };
