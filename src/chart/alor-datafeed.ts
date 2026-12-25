import { Exchange, Format, type Symbol as AlorSymbol } from 'alor-api'
import type {
  Bar,
  DatafeedConfiguration,
  DatafeedErrorCallback,
  GetMarksCallback,
  HistoryCallback,
  IBasicDataFeed,
  IDatafeedQuotesApi,
  LibrarySymbolInfo,
  Mark,
  OnReadyCallback,
  PeriodParams,
  QuoteData,
  QuotesCallback,
  QuotesErrorCallback,
  ResolutionString,
  ResolveCallback,
  SearchSymbolResultItem,
  SearchSymbolsCallback,
  SubscribeBarsCallback,
} from '@/assets/charting_library'
import { ensureAlorAccessToken } from '@/api/alor-client'
import { lookupMoexFortsSecurity } from '@/api/utils/moex-forts-securities-catalog'
import { parseBacktestingMoexCancellationDateTime } from '@/pages/BacktestingPage/backtesting-quarter-range'
import { fetchAlorQuotesSnapshot, subscribeAlorQuotes } from '@/api/alor-quotes-hub'
import {
  asterSymbolFromChartTicker,
  fetchAsterCandles,
  fetchAsterFuturesQuotes,
  isAsterChartTicker,
  mapTfToAsterInterval,
  searchAsterSymbols,
} from '@/api/aster-futures'
import { subscribeAsterKline, subscribeAsterMarkPrice } from '@/api/aster-futures-ws-hub'
import {
  edgexSymbolFromChartTicker,
  fetchEdgexCandles,
  fetchEdgexFuturesQuotes,
  isEdgexChartTicker,
  searchEdgexSymbols,
  subscribeEdgexLastPrice,
} from '@/api/edgex-futures'
import { subscribeEdgexKline } from '@/api/edgex-ws-hub'
import {
  binanceSymbolFromChartTicker,
  fetchBinanceCandles,
  fetchBinanceFuturesQuotes,
  isBinanceChartTicker,
  mapTfToBinanceInterval,
  searchBinanceSymbols,
} from '@/api/binance-futures'
import {
  subscribeBinanceKline,
  subscribeBinanceMarkPrice,
} from '@/api/binance-futures-ws-hub'
import {
  bybitSymbolFromChartTicker,
  fetchBybitCandles,
  fetchBybitFuturesQuotes,
  isBybitChartTicker,
  mapTfToBybitInterval,
  searchBybitSymbols,
} from '@/api/bybit-futures'
import { subscribeBybitKline, subscribeBybitMarkPrice } from '@/api/bybit-futures-ws-hub'
import {
  fetchCtraderCandles,
  fetchCtraderQuotes,
  isFxproChartTicker,
  normalizeFxproTicker,
  searchFxproSymbols,
  subscribeCtraderCandle,
  subscribeCtraderQuotes,
} from '@/api/ctrader-fxpro'
import {
  fetchMetatraderCandles,
  fetchMetatraderQuotes,
  isMetatraderChartTicker,
  normalizeMetatraderTicker,
  subscribeMetatraderQuotes,
} from '@/api/metatrader.api'
import {
  fetchVantageCandles,
  fetchVantageQuotesMap,
  isVantageChartTicker,
  normalizeVantageTicker,
  subscribeVantageQuotes,
  vantageBareSymbol,
} from '@/api/vantage.api'
import {
  fetchBybitfxCandles,
  fetchBybitfxQuotesMap,
  isBybitfxChartTicker,
  normalizeBybitfxTicker,
  searchBybitfxSymbols,
  subscribeBybitfxCandles,
  subscribeBybitfxQuotes,
} from '@/api/bybitfx.api'
import {
  fetchGateCandles,
  fetchGateFuturesQuotes,
  gateSymbolFromChartTicker,
  isGateChartTicker,
  mapTfToGateInterval,
  searchGateSymbols,
} from '@/api/gate-futures'
import { subscribeGateKline, subscribeGateMarkPrice } from '@/api/gate-futures-ws-hub'
import { isTauriShell } from '@/tauri/is-tauri-shell'
import {
  fetchHyperliquidCoinQuotes,
  fetchHyperliquidCandles,
  hyperliquidCoinFromChartTicker,
  hyperliquidDexFromCoin,
  isHyperliquidChartTicker,
  mapTfToHyperliquidInterval,
} from '@/api/hyperliquid-info'
import { subscribeHyperliquidCandle, subscribeHyperliquidMids } from '@/api/hyperliquid-ws-hub'
import {
  alorSharedRpc,
  alorSharedSubscribe,
} from '@/api/shared-ws/alor-shared-bridge'
import { buildCompositeQuoteRow } from '@/arbitrages/arb-quote'
import { mapAlorSymbolToQuote } from '@/chart/alor-quotes'
import {
  earliestBarTimeMs,
  mergeCompositeHistory,
  mergeCompositeLiveBarsRelaxed,
  nextTimeForEmptyCompositeMerge,
  MOEX_SPREAD_MULTIPLE,
  parseCompositeTicker as parseCompositeTickerRaw,
} from '@/chart/alor-spread'
import {
  resolveSymbolSearchNeedle,
  resolveSymbolSearchQuery,
  resolveSymbolSearchVenue,
} from '@/chart/symbol-search-query'
import {
  applyFairQuarterlyBarOffset,
  buildFairQuarterlyBarFromSeries,
  fetchChartFairForeignRateSeries,
  fetchChartFairRubRateSeries,
  parseChartFairQuarterlyAlias,
  type ChartFairForeignRate,
  type FairRateSeries,
} from '@/chart/chart-fair-quarterly'
import { processChartBarForAlerts } from '@/chart/chart-price-alerts'
import { getArbSiTwapMarksForRange } from '@/chart/arb-si-twap'
import {
  CHART_SESSION_TZ,
  resolveChartSessionForTicker,
  TRADINGVIEW_MOEX_SESSION_MSK,
} from '@/chart/chart-session'

/** Нога Alor/MOEX (не CEX / FXPRO / MT5 / Vantage / BybitFX). */
function isAlorLegCode(code: string): boolean {
  return (
    !isHyperliquidChartTicker(code) &&
    !isBinanceChartTicker(code) &&
    !isAsterChartTicker(code) &&
    !isEdgexChartTicker(code) &&
    !isBybitChartTicker(code) &&
    !isGateChartTicker(code) &&
    !isFxproChartTicker(code) &&
    !isMetatraderChartTicker(code) &&
    !isVantageChartTicker(code) &&
    !isBybitfxChartTicker(code)
  )
}

/**
 * Нужен ли Alor refresh token для графика тикера.
 * CEX/DEX (Hyperliquid, Aster, EdgeX, …) и их спреды работают без Alor.
 */
export function alorChartSymbolNeedsAlorToken(symbol: string): boolean {
  const trimmed = symbol.trim()
  if (!trimmed) {
    return false
  }
  const legs = parseComposite(trimmed)
  if (legs) {
    return legs.some((leg) => isAlorLegCode(leg.code))
  }
  return isAlorLegCode(bareSymbol(trimmed))
}

/** Сессия MOEX для TradingView (как в smartmoney chart-session). */
const MOEX_SESSION = TRADINGVIEW_MOEX_SESSION_MSK
const MOEX_TIMEZONE = CHART_SESSION_TZ

/** Поддерживаемые ТФ (Alor tf в секундах: 1 / 5 / 15 / 60 / …). */
const SUPPORTED_RESOLUTIONS = [
  '1S',
  '5S',
  '15S',
  '1',
  '5',
  '15',
  '60',
  '240',
  'D',
  'W',
] as ResolutionString[]

const configurationData: DatafeedConfiguration = {
  supported_resolutions: SUPPORTED_RESOLUTIONS,
  exchanges: [
    { value: 'MOEX', name: 'MOEX', desc: 'Московская биржа' },
    { value: 'SPBX', name: 'SPBX', desc: 'СПБ Биржа' },
    { value: 'BINANCE', name: 'Binance', desc: 'Binance USDT-M' },
    { value: 'ASTER', name: 'Aster', desc: 'Aster USDT-M' },
    { value: 'BYBIT', name: 'Bybit', desc: 'Bybit linear' },
    { value: 'GATEIO', name: 'Gate', desc: 'Gate USDT-M' },
  ],
  symbols_types: [
    { name: 'Все типы', value: '' },
    { name: 'Фьючерсы', value: 'futures' },
    { name: 'Спот', value: 'spot' },
    { name: 'Акции', value: 'stock' },
    { name: 'Forex', value: 'forex' },
  ],
  supports_marks: true,
  supports_timescale_marks: false,
  supports_time: true,
}

/** Биржи CEX в Symbol Search. */
const CEX_SEARCH_EXCHANGES = new Set(['BINANCE', 'ASTER', 'EDGEX', 'BYBIT', 'GATEIO', 'GATE'])

/** Конфиг datafeed: в Tauri добавляем FXPRO / VANTAGE в фильтр бирж. */
function resolveConfigurationData(): DatafeedConfiguration {
  if (!isTauriShell()) {
    return configurationData
  }
  const exchanges = [...(configurationData.exchanges ?? [])]
  if (!exchanges.some((ex) => ex.value === 'FXPRO')) {
    exchanges.push({ value: 'FXPRO', name: 'FXPRO', desc: 'cTrader / FXPRO' })
  }
  if (!exchanges.some((ex) => ex.value === 'VANTAGE')) {
    exchanges.push({ value: 'VANTAGE', name: 'Vantage', desc: 'Vantage Web Trading' })
  }
  if (!exchanges.some((ex) => ex.value === 'BYBITFX')) {
    exchanges.push({ value: 'BYBITFX', name: 'BybitFX', desc: 'Bybit TradFi CFD' })
  }
  return {
    ...configurationData,
    exchanges,
  }
}

/**
 * TV resolution → Alor `tf` (секунды или D/W/M/Y).
 * Как `DataService.parseTimeframe` в smartmoney-client.
 */
export function mapResolutionToAlorTf(resolution: ResolutionString): string {
  const code = resolution.slice(-1)
  if (['D', 'W', 'M', 'Y'].includes(code)) {
    return resolution
  }
  if (code === 'S') {
    return Number(resolution.substring(0, resolution.length - 1)).toString()
  }
  if (code === 'H') {
    return (Number(resolution.substring(0, resolution.length - 1)) * 60 * 60).toString()
  }
  return (Number(resolution) * 60).toString()
}

/**
 * Alor tf → длительность бара в секундах (`3600` → 3600, `D` → 86400).
 */
export function alorTfToSeconds(tf: string): number {
  const key = String(tf).trim()
  if (key === 'D' || key === '1D') {
    return 86_400
  }
  if (key === 'W' || key === '1W') {
    return 604_800
  }
  if (key === 'M' || key === '1M') {
    return 2_592_000
  }
  if (key === 'Y' || key === '1Y') {
    return 31_536_000
  }
  const n = Number(key)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * Подрезает `from` к хвосту окна (Binance отдаёт страницу от startTime).
 * Как на фронте: без этого первый getBars CEX/MOEX часто с merge=0.
 */
export function clampHistoryFromSec(
  fromSec: number,
  toSec: number,
  tf: string,
  maxBars: number,
): number {
  const step = alorTfToSeconds(tf)
  if (step <= 0 || maxBars <= 0) {
    return Math.max(0, fromSec)
  }
  const minFrom = toSec - maxBars * step
  return Math.max(0, Math.max(fromSec, minFrom))
}

/**
 * TV: countBack приоритетнее from — окно не короче `to − countBack×tf`.
 * Если TV `from` раньше (сессия MOEX / выходные), оставляем его: иначе баров < countBack
 * и библиотека считает, что история слева кончилась.
 */
export function historyFromSecForCountBack(
  fromSec: number,
  toSec: number,
  tf: string,
  countBack: number,
): number {
  const step = alorTfToSeconds(tf)
  if (!(countBack > 0) || step <= 0) {
    return Math.max(0, fromSec)
  }
  const countBackFrom = toSec - countBack * step
  if (!(fromSec > 0)) {
    return Math.max(0, countBackFrom)
  }
  return Math.max(0, Math.min(fromSec, countBackFrom))
}

/**
 * Сдвигает `from` влево, чтобы добрать countBack при дырах сессии.
 * Множитель 4: FORTS ~17ч из 24 плюс выходные.
 */
export function expandHistoryFromSec(fromSec: number, tf: string, countBack: number): number {
  const step = Math.max(alorTfToSeconds(tf), 1)
  const bars = Math.max(countBack, 1)
  return Math.max(0, fromSec - bars * step * 4)
}

/** Сколько раз расширять окно getBars, пока не наберём countBack. */
const HISTORY_COUNTBACK_EXPAND_LIMIT = 10

/**
 * Отбор баров под PeriodParams: `to` exclusive, countBack важнее from.
 * @see https://www.tradingview.com/charting-library-docs/latest/connecting_data/datafeed-api/required-methods/#correct-amount-of-data
 */
export function selectBarsForTvPeriod(
  bars: Bar[],
  fromSec: number,
  toSec: number,
  countBack: number,
): Bar[] {
  const toMs = toSec * 1000
  const fromMs = fromSec * 1000
  const sorted = bars
    .filter((bar) => Number.isFinite(bar.time) && bar.time < toMs)
    .sort((a, b) => a.time - b.time)
  if (sorted.length === 0) {
    return []
  }
  if (!(countBack > 0)) {
    return sorted.filter((bar) => bar.time >= fromMs)
  }
  const inRange = sorted.filter((bar) => bar.time >= fromMs)
  // В [from,to) уже ≥ countBack — отдаём весь диапазон (не режем по countBack).
  if (inRange.length >= countBack) {
    return inRange
  }
  // В диапазоне мало — добиваем барами левее from до countBack.
  if (sorted.length > countBack) {
    return sorted.slice(sorted.length - countBack)
  }
  return sorted
}

/**
 * Safety-cap окна спреда, когда countBack=0 (Binance startTime иначе уезжает влево).
 * При countBack>0 берём needFrom без обрезания — иначе Bybit/1m стопорит пагинацию.
 */
const COMPOSITE_HISTORY_PAGE_BARS = 5000

/** Страниц CEX за один getBars (Binance/Aster 1500, Gate 1000). */
const CEX_HISTORY_MAX_PAGES = 16

/**
 * Собирает `[from, to)` страницами справа налево.
 * Binance startTime+limit иначе отдаёт левый край широкого окна.
 */
async function fetchCexHistoryPages(
  fromSec: number,
  toSec: number,
  tf: string,
  pageBars: number,
  fetchPage: (pageFrom: number, pageTo: number) => Promise<Bar[]>,
): Promise<Bar[]> {
  const step = Math.max(alorTfToSeconds(tf), 1)
  const byTime = new Map<number, Bar>()
  let pageTo = toSec
  for (let page = 0; page < CEX_HISTORY_MAX_PAGES && pageTo > fromSec; page += 1) {
    const pageFrom = Math.max(fromSec, pageTo - pageBars * step)
    const bars = await fetchPage(pageFrom, pageTo)
    for (const bar of bars) {
      byTime.set(bar.time, bar)
    }
    if (pageFrom <= fromSec) {
      break
    }
    pageTo = pageFrom
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time)
}

/**
 * Число знаков после запятой у шага цены (как smartmoney `getPrecision`).
 */
function getPrecision(step: number): number {
  if (!Number.isFinite(step)) {
    return 0
  }
  let e = 1
  let p = 0
  while (Math.round(step * e) / e !== step) {
    e *= 10
    p++
  }
  return p
}

/**
 * Тикер без префикса MOEX/SPBX / скобок TV: `MOEX:SBER`, `[MOEX:SBER]`.
 * Композит (`A/B`) и `HYPERLIQUID:…` / `BINANCE:…` / `FXPRO:…` не режем по первому `:`.
 */
function bareSymbol(symbolName: string): string {
  const trimmed = symbolName.trim().replace(/^\[/, '').replace(/\]$/, '')
  if (trimmed.includes('/')) {
    return trimmed
  }
  const colon = trimmed.indexOf(':')
  if (colon > 0) {
    const ex = trimmed.slice(0, colon).toUpperCase()
    if (ex === 'MOEX' || ex === 'SPBX' || ex === 'SPB') {
      return trimmed.slice(colon + 1).trim()
    }
  }
  return trimmed
}

/** Фильтр Symbol Search включает FXPRO (пустой / FXPRO / FOREX). */
function wantsFxproSearch(exchange: string): boolean {
  if (!isTauriShell()) {
    return false
  }
  const parts = String(exchange)
    .split(',')
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean)
  if (parts.length === 0) {
    return true
  }
  return parts.some((ex) => ex === 'FXPRO' || ex === 'FOREX' || ex === 'CTRADER')
}

/** Поиск только по FXPRO (без Alor). */
function wantsFxproOnly(exchange: string): boolean {
  const parts = String(exchange)
    .split(',')
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean)
  return parts.length > 0 && parts.every((ex) => ex === 'FXPRO' || ex === 'FOREX' || ex === 'CTRADER')
}

/** Части фильтра бирж (upper). */
function parseExchangeFilter(exchange: string): string[] {
  return String(exchange)
    .split(',')
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean)
}

/**
 * Нужен ли поиск по конкретной CEX-бирже.
 * Включаем: фильтр «все» / явная биржа / префикс в query (`BINANCE:BTC`).
 */
function wantsCexExchangeSearch(
  exchange: string,
  venue: string,
  queryVenue: string | null = null,
): boolean {
  if (queryVenue) {
    return queryVenue === venue || (venue === 'GATEIO' && queryVenue === 'GATE')
  }
  const parts = parseExchangeFilter(exchange)
  if (parts.length === 0) {
    return true
  }
  return parts.some((ex) => ex === venue || (venue === 'GATEIO' && ex === 'GATE'))
}

/** Поиск только по CEX (без Alor). */
function wantsCexOnly(exchange: string): boolean {
  const parts = parseExchangeFilter(exchange)
  return parts.length > 0 && parts.every((ex) => CEX_SEARCH_EXCHANGES.has(ex))
}

/**
 * Биржа из тикера / LibrarySymbolInfo (по умолчанию MOEX).
 */
function resolveExchange(symbolName: string, fallback = 'MOEX'): 'MOEX' | 'SPBX' {
  const trimmed = symbolName.trim().replace(/^\[/, '').replace(/\]$/, '')
  const colon = trimmed.indexOf(':')
  if (colon > 0) {
    const ex = trimmed.slice(0, colon).toUpperCase()
    if (ex === 'SPBX' || ex === 'SPB') {
      return 'SPBX'
    }
    if (ex === 'MOEX') {
      return 'MOEX'
    }
  }
  const fb = fallback.toUpperCase()
  return fb === 'SPBX' || fb === 'SPB' ? 'SPBX' : 'MOEX'
}

/** Alor sector по типу Symbol Search. */
function sectorsForSymbolType(symbolType: string): Array<'FORTS' | 'FOND' | 'CURR' | undefined> {
  const t = symbolType.trim().toLowerCase()
  if (t === 'futures' || t === 'index' || t === 'spread') {
    return ['FORTS']
  }
  if (t === 'stock') {
    return ['FOND']
  }
  if (t === 'spot') {
    return ['CURR']
  }
  // Как на фронте: FORTS + общий MD (FOND/CURR без sector)
  return ['FORTS', undefined]
}

/** Нормализация type Alor → TV Symbol Search. */
function normalizeSearchType(rawType: string | null | undefined, exchange: string): string {
  const t = String(rawType ?? '')
    .trim()
    .toLowerCase()
  if (t === 'futures' || t === 'future' || t === 'fut' || t === 'forts') {
    return 'futures'
  }
  if (t === 'stock' || t === 'cs' || t === 'equity' || t === 'shares' || t === 'share' || t === 'etf') {
    return 'stock'
  }
  if (t === 'spot' || t === 'cur' || t === 'currency' || t === 'for' || t === 'fx_spot') {
    return 'spot'
  }
  if (exchange === 'SPBX') {
    return 'stock'
  }
  if (t) {
    return t
  }
  return exchange === 'MOEX' ? 'futures' : 'stock'
}

/**
 * Время свечи Alor → ms для TradingView.
 */
function candleTimeToMs(raw: number): number {
  return raw < 1e12 ? raw * 1000 : raw
}

/** Композит `A/B` / `A*31.1/B/C` без префиксов биржи. */
function parseComposite(symbol: string) {
  return parseCompositeTickerRaw(symbol, bareSymbol)
}

/**
 * QuoteData для спреда: last/change из ног (не дергать Alor с тикером `A/B`).
 */
function mapCompositeChartQuote(
  chartName: string,
  quotesByCode: Map<string, AlorSymbol | null | undefined>,
): QuoteData {
  const row = buildCompositeQuoteRow(chartName, quotesByCode)
  const prev =
    row.last != null && row.change != null ? row.last - row.change : row.last ?? undefined
  return {
    n: chartName,
    s: 'ok',
    v: {
      short_name: chartName,
      description: chartName,
      original_name: chartName,
      exchange: 'MOEX',
      ch: row.change ?? 0,
      chp: row.changePercent ?? 0,
      ...(row.last != null ? { lp: row.last } : {}),
      ...(prev != null ? { prev_close_price: prev } : {}),
    },
  }
}

type UnsubscribeFn = () => void | Promise<void>
type AlorTf = '15' | '60' | '300' | '3600' | 'D' | 'W' | 'M' | 'Y'

/**
 * Datafeed: история + свечи WS + котировки Watchlist (Alor quotes REST/WS).
 */
export class AlorDatafeed implements IBasicDataFeed, IDatafeedQuotesApi {
  private readonly subscriptions = new Map<string, UnsubscribeFn[]>()
  /** Подписки Quote Session (Watchlist / Details). */
  private readonly quoteSubscriptions = new Map<string, UnsubscribeFn[]>()
  /** Последняя свеча по ключу symbol|resolution (ms) — чтобы WS не сбрасывал график историей. */
  private readonly lastBarTimeMs = new Map<string, number>()
  /** Кэш carry fair квартальных: futuresCode → expiry + ряды ставок. */
  private readonly fairCarryByFutures = new Map<
    string,
    Promise<{
      expirySec: number
      rubSeries: FairRateSeries
      foreignSeries: FairRateSeries
    } | null>
  >()

  onReady(callback: OnReadyCallback): void {
    setTimeout(() => callback(resolveConfigurationData()), 0)
  }

  searchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResult: SearchSymbolsCallback,
  ): void {
    void this.runSearchSymbols(userInput, exchange, symbolType, onResult)
  }

  resolveSymbol(symbolName: string, onResolve: ResolveCallback, onError: DatafeedErrorCallback): void {
    void this.resolveSymbolAsync(symbolName, onResolve, onError)
  }

  getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    periodParams: PeriodParams,
    onResult: HistoryCallback,
    onError: DatafeedErrorCallback,
  ): void {
    void this.fetchBars(symbolInfo, resolution, periodParams, onResult, onError)
  }

  /**
   * Bar marks TWAP SI (точки). Пусто, если оверлей не загружен.
   */
  getMarks(
    symbolInfo: LibrarySymbolInfo,
    from: number,
    to: number,
    onDataCallback: GetMarksCallback<Mark>,
    resolution: ResolutionString,
  ): void {
    const ticker = String(symbolInfo.ticker || symbolInfo.name || '')
    onDataCallback(getArbSiTwapMarksForRange(ticker, from, to, resolution))
  }

  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    onTick: SubscribeBarsCallback,
    listenerGuid: string,
    _onResetCacheNeededCallback: () => void,
  ): void {
    const subState = { cancelled: false }
    this.subscriptions.set(listenerGuid, [
      () => {
        subState.cancelled = true
      },
    ])

    const ticker =
      (typeof symbolInfo.ticker === 'string' && symbolInfo.ticker.trim()) ||
      (typeof symbolInfo.name === 'string' && symbolInfo.name.trim()) ||
      ''
    const wrappedOnTick: SubscribeBarsCallback = (bar) => {
      if (ticker && typeof bar.close === 'number') {
        processChartBarForAlerts(ticker, bar.close)
      }
      onTick(bar)
    }

    void this.startCandleSubscription(symbolInfo, resolution, wrappedOnTick, listenerGuid, subState)
  }

  unsubscribeBars(listenerGuid: string): void {
    this.clearUnsubs(this.subscriptions, listenerGuid)
  }

  /**
   * Снимок котировок для Watchlist / Details / Legend — Alor REST getQuotes.
   */
  getQuotes(symbols: string[], onDataCallback: QuotesCallback, onErrorCallback: QuotesErrorCallback): void {
    void this.fetchQuotesSnapshot(symbols, onDataCallback, onErrorCallback)
  }

  /**
   * Live-котировки Watchlist — Alor WS QuotesSubscribe.
   */
  subscribeQuotes(
    symbols: string[],
    fastSymbols: string[],
    onRealtimeCallback: QuotesCallback,
    listenerGUID: string,
  ): void {
    const subState = { cancelled: false }
    this.quoteSubscriptions.set(listenerGUID, [
      () => {
        subState.cancelled = true
      },
    ])
    void this.startQuotesSubscription(symbols, fastSymbols, onRealtimeCallback, listenerGUID, subState)
  }

  unsubscribeQuotes(listenerGUID: string): void {
    this.clearUnsubs(this.quoteSubscriptions, listenerGUID)
  }

  private clearUnsubs(store: Map<string, UnsubscribeFn[]>, listenerGuid: string): void {
    const unsubs = store.get(listenerGuid)
    if (!unsubs) {
      return
    }
    for (const unsub of unsubs) {
      try {
        void unsub()
      } catch {
        // ignore
      }
    }
    store.delete(listenerGuid)
  }

  private barKey(symbol: string, resolution: ResolutionString): string {
    return `${symbol}|${resolution}`
  }

  /**
   * REST-снимок: GET /md/v2/Securities/quotes?symbols=MOEX:SBER,...
   * Композиты (`A/B`) — только котировки ног, без path с `/`.
   */
  private async fetchQuotesSnapshot(
    symbols: string[],
    onDataCallback: QuotesCallback,
    onErrorCallback: QuotesErrorCallback,
  ): Promise<void> {
    try {
      const unique = [...new Set(symbols.map((s) => s.trim()).filter(Boolean))]
      if (unique.length === 0) {
        onDataCallback([])
        return
      }

      const simple: Array<{ chartName: string; code: string; exchange: string; wire: string }> = []
      const composites: string[] = []
      const legCodes = new Set<string>()

      for (const chartName of unique) {
        const legs = parseComposite(chartName)
        if (legs && legs.length >= 2) {
          composites.push(chartName)
          for (const leg of legs) {
            legCodes.add(leg.code)
          }
          continue
        }
        const code = bareSymbol(chartName)
        if (!code || code.includes('/')) {
          continue
        }
        const exchange = resolveExchange(chartName)
        simple.push({ chartName, code, exchange, wire: `${exchange}:${code}` })
      }

      const byCode = new Map<string, AlorSymbol>()
      const allLegCodes = [...simple.map((k) => k.code), ...legCodes]
      const moexCodes = allLegCodes.filter((code) => isAlorLegCode(code))
      const hlCodes = allLegCodes.filter((code) => isHyperliquidChartTicker(code))
      const bnCodes = allLegCodes.filter((code) => isBinanceChartTicker(code))
      const asterCodes = allLegCodes.filter((code) => isAsterChartTicker(code))
      const edgexCodes = allLegCodes.filter((code) => isEdgexChartTicker(code))
      const bybitCodes = allLegCodes.filter((code) => isBybitChartTicker(code))
      const gateCodesSnap = allLegCodes.filter((code) => isGateChartTicker(code))
      if (moexCodes.length > 0) {
        try {
          const snapshot = await fetchAlorQuotesSnapshot(moexCodes, 'MOEX')
          for (const [code, row] of snapshot) {
            byCode.set(code, row)
            const ex = String(row.exchange ?? 'MOEX').toUpperCase()
            byCode.set(`${ex}:${code}`, row)
          }
        } catch (error) {
          console.warn('Alor quotes REST snapshot:', error)
        }
      }
      if (hlCodes.length > 0) {
        try {
          const coins = hlCodes
            .map((code) => hyperliquidCoinFromChartTicker(code))
            .filter((coin): coin is string => Boolean(coin))
          const quotes = await fetchHyperliquidCoinQuotes(coins)
          for (const code of hlCodes) {
            const coin = hyperliquidCoinFromChartTicker(code)
            const q = coin ? quotes.get(coin) : undefined
            if (!q) {
              continue
            }
            byCode.set(code, {
              symbol: code,
              last_price: q.mid,
              prev_close_price: q.prevDay ?? undefined,
            } as AlorSymbol)
          }
        } catch (error) {
          console.warn('HL quotes snapshot:', error)
        }
      }
      if (bnCodes.length > 0) {
        try {
          const symbols = bnCodes
            .map((code) => binanceSymbolFromChartTicker(code))
            .filter((symbol): symbol is string => Boolean(symbol))
          const quotes = await fetchBinanceFuturesQuotes(symbols)
          for (const code of bnCodes) {
            const symbol = binanceSymbolFromChartTicker(code)
            const q = symbol ? quotes.get(symbol) : undefined
            if (!q) {
              continue
            }
            byCode.set(code, {
              symbol: code,
              last_price: q.last,
              prev_close_price: q.prevDay ?? undefined,
            } as AlorSymbol)
          }
        } catch (error) {
          console.warn('BN quotes initial:', error)
        }
      }
      const fillCexQuotes = async (
        codes: string[],
        label: string,
        parse: (code: string) => string | null,
        fetchQuotes: (
          symbols: string[],
        ) => Promise<Map<string, { last: number; prevDay: number | null }>>,
      ) => {
        if (codes.length === 0) {
          return
        }
        try {
          const symbols = codes
            .map((code) => parse(code))
            .filter((symbol): symbol is string => Boolean(symbol))
          const quotes = await fetchQuotes(symbols)
          for (const code of codes) {
            const symbol = parse(code)
            const q = symbol ? quotes.get(symbol) : undefined
            if (!q) {
              continue
            }
            byCode.set(code, {
              symbol: code,
              last_price: q.last,
              prev_close_price: q.prevDay ?? undefined,
            } as AlorSymbol)
          }
        } catch (error) {
          console.warn(`${label} quotes initial:`, error)
        }
      }
      await fillCexQuotes(asterCodes, 'Aster', asterSymbolFromChartTicker, fetchAsterFuturesQuotes)
      await fillCexQuotes(edgexCodes, 'EdgeX', edgexSymbolFromChartTicker, fetchEdgexFuturesQuotes)
      await fillCexQuotes(bybitCodes, 'Bybit', bybitSymbolFromChartTicker, fetchBybitFuturesQuotes)
      await fillCexQuotes(gateCodesSnap, 'Gate', gateSymbolFromChartTicker, fetchGateFuturesQuotes)
      const fxCodes = allLegCodes.filter((code) => isFxproChartTicker(code))
      if (fxCodes.length > 0) {
        try {
          const quotes = await fetchCtraderQuotes(fxCodes.map((c) => normalizeFxproTicker(c)))
          for (const code of fxCodes) {
            const key = normalizeFxproTicker(code)
            const q = quotes.get(key)
            if (!q || q.last == null) {
              continue
            }
            byCode.set(code, {
              symbol: code,
              last_price: q.last,
            } as AlorSymbol)
            byCode.set(key, {
              symbol: key,
              last_price: q.last,
            } as AlorSymbol)
          }
        } catch (error) {
          console.warn('FXPRO quotes snapshot:', error)
        }
      }
      const mtCodesSnap = allLegCodes.filter((code) => isMetatraderChartTicker(code))
      if (mtCodesSnap.length > 0) {
        try {
          const quotes = await fetchMetatraderQuotes(
            mtCodesSnap.map((c) => normalizeMetatraderTicker(c)),
          )
          for (const code of mtCodesSnap) {
            const key = normalizeMetatraderTicker(code)
            const q = quotes.get(key)
            if (!q || q.last == null) {
              continue
            }
            byCode.set(code, {
              symbol: code,
              last_price: q.last,
            } as AlorSymbol)
            byCode.set(key, {
              symbol: key,
              last_price: q.last,
            } as AlorSymbol)
          }
        } catch (error) {
          console.warn('MetaTrader quotes snapshot:', error)
        }
      }
      const bybitfxCodesSnap = allLegCodes.filter((code) => isBybitfxChartTicker(code))
      if (bybitfxCodesSnap.length > 0) {
        try {
          const quotes = await fetchBybitfxQuotesMap(
            bybitfxCodesSnap.map((c) => normalizeBybitfxTicker(c)),
          )
          for (const code of bybitfxCodesSnap) {
            const key = normalizeBybitfxTicker(code)
            const q = quotes.get(key)
            if (!q || q.last == null) {
              continue
            }
            byCode.set(code, {
              symbol: code,
              last_price: q.last,
            } as AlorSymbol)
            byCode.set(key, {
              symbol: key,
              last_price: q.last,
            } as AlorSymbol)
          }
        } catch (error) {
          console.warn('BybitFX quotes snapshot:', error)
        }
      }
      const vantCodesSnap = allLegCodes.filter((code) => isVantageChartTicker(code))
      if (vantCodesSnap.length > 0) {
        try {
          const quotes = await fetchVantageQuotesMap(
            vantCodesSnap.map((c) => normalizeVantageTicker(c)),
          )
          for (const code of vantCodesSnap) {
            const key = normalizeVantageTicker(code)
            const q = quotes.get(key)
            if (!q || q.last == null) {
              continue
            }
            byCode.set(code, {
              symbol: code,
              last_price: q.last,
            } as AlorSymbol)
            byCode.set(key, {
              symbol: key,
              last_price: q.last,
            } as AlorSymbol)
          }
        } catch (error) {
          console.warn('Vantage quotes snapshot:', error)
        }
      }
      const out: QuoteData[] = []
      for (const { chartName, code, wire } of simple) {
        out.push(mapAlorSymbolToQuote(chartName, byCode.get(wire) ?? byCode.get(code)))
      }
      for (const chartName of composites) {
        out.push(mapCompositeChartQuote(chartName, byCode))
      }
      onDataCallback(out)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      onErrorCallback(message)
    }
  }

  /**
   * WS quotes через общий hub (refcount на тикер во вкладке).
   */
  private async startQuotesSubscription(
    symbols: string[],
    fastSymbols: string[],
    onRealtimeCallback: QuotesCallback,
    listenerGUID: string,
    subState: { cancelled: boolean },
  ): Promise<void> {
    try {
      if (subState.cancelled) {
        return
      }

      const unique = [...new Set([...symbols, ...fastSymbols].map((s) => s.trim()).filter(Boolean))]
      void this.fetchQuotesSnapshot(unique, onRealtimeCallback, () => undefined)

      const unsubs: UnsubscribeFn[] = []
      const compositeLegs = new Map<string, AlorSymbol>()
      const subscribedLegs = new Set<string>()
      const compositeTickers = unique.filter((name) => {
        const legs = parseComposite(name)
        return legs != null && legs.length >= 2
      })

      const emitComposites = () => {
        if (subState.cancelled || compositeTickers.length === 0) {
          return
        }
        onRealtimeCallback(
          compositeTickers.map((ticker) => mapCompositeChartQuote(ticker, compositeLegs)),
        )
      }

      const hlLegCodes = new Set<string>()
      const bnLegCodes = new Set<string>()
      const asterLegCodes = new Set<string>()
      const edgexLegCodes = new Set<string>()
      const bybitLegCodes = new Set<string>()
      const gateLegCodes = new Set<string>()
      const fxLegCodes = new Set<string>()
      const mtLegCodes = new Set<string>()
      const vantLegCodes = new Set<string>()
      const bybitfxLegCodes = new Set<string>()
      for (const chartName of unique) {
        const legs = parseComposite(chartName)
        if (legs && legs.length >= 2) {
          for (const leg of legs) {
            const code = leg.code
            if (!code || subscribedLegs.has(code)) {
              continue
            }
            subscribedLegs.add(code)
            if (isHyperliquidChartTicker(code)) {
              hlLegCodes.add(code)
              continue
            }
            if (isBinanceChartTicker(code)) {
              bnLegCodes.add(code)
              continue
            }
            if (isAsterChartTicker(code)) {
              asterLegCodes.add(code)
              continue
            }
            if (isEdgexChartTicker(code)) {
              edgexLegCodes.add(code)
              continue
            }
            if (isBybitChartTicker(code)) {
              bybitLegCodes.add(code)
              continue
            }
            if (isGateChartTicker(code)) {
              gateLegCodes.add(code)
              continue
            }
            if (isFxproChartTicker(code)) {
              fxLegCodes.add(code)
              continue
            }
            if (isMetatraderChartTicker(code)) {
              mtLegCodes.add(code)
              continue
            }
            if (isVantageChartTicker(code)) {
              vantLegCodes.add(code)
              continue
            }
            if (isBybitfxChartTicker(code)) {
              bybitfxLegCodes.add(code)
              continue
            }
            unsubs.push(
              subscribeAlorQuotes(code, 'MOEX', (row) => {
                if (subState.cancelled || !row) {
                  return
                }
                const sym = String(row.symbol ?? code).trim() || code
                compositeLegs.set(sym, row)
                compositeLegs.set(code, row)
                emitComposites()
              }),
            )
          }
          continue
        }

        const code = bareSymbol(chartName)
        if (!code || code.includes('/')) {
          onRealtimeCallback([mapAlorSymbolToQuote(chartName, null)])
          continue
        }
        if (isBinanceChartTicker(code)) {
          bnLegCodes.add(code)
          continue
        }
        if (isAsterChartTicker(code)) {
          asterLegCodes.add(code)
          continue
        }
        if (isEdgexChartTicker(code)) {
          edgexLegCodes.add(code)
          continue
        }
        if (isBybitChartTicker(code)) {
          bybitLegCodes.add(code)
          continue
        }
        if (isGateChartTicker(code)) {
          gateLegCodes.add(code)
          continue
        }
        if (isFxproChartTicker(code)) {
          fxLegCodes.add(code)
          continue
        }
        if (isMetatraderChartTicker(code)) {
          mtLegCodes.add(code)
          continue
        }
        if (isVantageChartTicker(code)) {
          vantLegCodes.add(code)
          continue
        }
        if (isBybitfxChartTicker(code)) {
          bybitfxLegCodes.add(code)
          continue
        }
        if (isHyperliquidChartTicker(code)) {
          hlLegCodes.add(code)
          continue
        }
        const exchange = resolveExchange(chartName)
        unsubs.push(
          subscribeAlorQuotes(code, exchange, (row) => {
            if (subState.cancelled) {
              return
            }
            onRealtimeCallback([mapAlorSymbolToQuote(chartName, row)])
          }),
        )
      }

      if (hlLegCodes.size > 0) {
        const hlCodesList = [...hlLegCodes]
        const prevByCode = new Map<string, number | null>()
        void (async () => {
          try {
            const coins = hlCodesList
              .map((code) => hyperliquidCoinFromChartTicker(code))
              .filter((coin): coin is string => Boolean(coin))
            const quotes = await fetchHyperliquidCoinQuotes(coins)
            if (subState.cancelled) {
              return
            }
            for (const code of hlCodesList) {
              const coin = hyperliquidCoinFromChartTicker(code)
              const q = coin ? quotes.get(coin) : undefined
              if (!q) {
                continue
              }
              prevByCode.set(code, q.prevDay)
              compositeLegs.set(code, {
                symbol: code,
                last_price: q.mid,
                prev_close_price: q.prevDay ?? undefined,
              } as AlorSymbol)
            }
            emitComposites()
          } catch (error) {
            console.warn('HL quotes snapshot:', error)
          }
        })()

        const dexSet = new Set<string>()
        for (const code of hlCodesList) {
          const coin = hyperliquidCoinFromChartTicker(code)
          if (coin) {
            dexSet.add(hyperliquidDexFromCoin(coin) ?? '')
          }
        }
        for (const dex of dexSet) {
          unsubs.push(
            subscribeHyperliquidMids(dex, (mids) => {
              if (subState.cancelled) {
                return
              }
              let changed = false
              for (const code of hlCodesList) {
                const coin = hyperliquidCoinFromChartTicker(code)
                const mid = coin ? mids.get(coin) : undefined
                if (mid == null) {
                  continue
                }
                const prev = prevByCode.get(code) ?? null
                compositeLegs.set(code, {
                  symbol: code,
                  last_price: mid,
                  prev_close_price: prev ?? undefined,
                } as AlorSymbol)
                changed = true
              }
              if (changed) {
                emitComposites()
              }
            }),
          )
        }
      }

      if (bnLegCodes.size > 0) {
        const bnCodesList = [...bnLegCodes]
        const prevByCode = new Map<string, number | null>()
        void (async () => {
          try {
            const symbols = bnCodesList
              .map((code) => binanceSymbolFromChartTicker(code))
              .filter((symbol): symbol is string => Boolean(symbol))
            const quotes = await fetchBinanceFuturesQuotes(symbols)
            if (subState.cancelled) {
              return
            }
            for (const code of bnCodesList) {
              const symbol = binanceSymbolFromChartTicker(code)
              const q = symbol ? quotes.get(symbol) : undefined
              if (!q) {
                continue
              }
              prevByCode.set(code, q.prevDay)
              compositeLegs.set(code, {
                symbol: code,
                last_price: q.last,
                prev_close_price: q.prevDay ?? undefined,
              } as AlorSymbol)
            }
            emitComposites()
          } catch (error) {
            console.warn('BN quotes initial:', error)
          }
        })()

        for (const code of bnCodesList) {
          const symbol = binanceSymbolFromChartTicker(code)
          if (!symbol) {
            continue
          }
          unsubs.push(
            subscribeBinanceMarkPrice(symbol, (quote) => {
              if (subState.cancelled) {
                return
              }
              const prev = prevByCode.get(code) ?? null
              compositeLegs.set(code, {
                symbol: code,
                last_price: quote.last,
                prev_close_price: prev ?? undefined,
              } as AlorSymbol)
              emitComposites()
            }),
          )
        }
      }

      const startPrefixedQuoteLegs = (
        codesSet: Set<string>,
        label: string,
        parse: (code: string) => string | null,
        fetchQuotes: (
          symbols: string[],
        ) => Promise<Map<string, { last: number; prevDay: number | null }>>,
        subscribe: (symbol: string, onData: (q: { last: number }) => void) => () => void,
      ) => {
        if (codesSet.size === 0) {
          return
        }
        const codesList = [...codesSet]
        const prevByCode = new Map<string, number | null>()
        void (async () => {
          try {
            const symbols = codesList
              .map((code) => parse(code))
              .filter((symbol): symbol is string => Boolean(symbol))
            const quotes = await fetchQuotes(symbols)
            if (subState.cancelled) {
              return
            }
            for (const code of codesList) {
              const symbol = parse(code)
              const q = symbol ? quotes.get(symbol) : undefined
              if (!q) {
                continue
              }
              prevByCode.set(code, q.prevDay)
              compositeLegs.set(code, {
                symbol: code,
                last_price: q.last,
                prev_close_price: q.prevDay ?? undefined,
              } as AlorSymbol)
            }
            emitComposites()
          } catch (error) {
            console.warn(`${label} quotes initial:`, error)
          }
        })()
        for (const code of codesList) {
          const symbol = parse(code)
          if (!symbol) {
            continue
          }
          unsubs.push(
            subscribe(symbol, (quote) => {
              if (subState.cancelled) {
                return
              }
              const prev = prevByCode.get(code) ?? null
              compositeLegs.set(code, {
                symbol: code,
                last_price: quote.last,
                prev_close_price: prev ?? undefined,
              } as AlorSymbol)
              emitComposites()
            }),
          )
        }
      }

      startPrefixedQuoteLegs(
        asterLegCodes,
        'Aster',
        asterSymbolFromChartTicker,
        fetchAsterFuturesQuotes,
        subscribeAsterMarkPrice,
      )
      startPrefixedQuoteLegs(
        edgexLegCodes,
        'EdgeX',
        edgexSymbolFromChartTicker,
        fetchEdgexFuturesQuotes,
        subscribeEdgexLastPrice,
      )
      startPrefixedQuoteLegs(
        bybitLegCodes,
        'Bybit',
        bybitSymbolFromChartTicker,
        fetchBybitFuturesQuotes,
        subscribeBybitMarkPrice,
      )
      startPrefixedQuoteLegs(
        gateLegCodes,
        'Gate',
        gateSymbolFromChartTicker,
        fetchGateFuturesQuotes,
        subscribeGateMarkPrice,
      )

      if (fxLegCodes.size > 0) {
        const fxCodesList = [...fxLegCodes]
        void (async () => {
          try {
            const quotes = await fetchCtraderQuotes(fxCodesList.map((c) => normalizeFxproTicker(c)))
            if (subState.cancelled) {
              return
            }
            for (const code of fxCodesList) {
              const key = normalizeFxproTicker(code)
              const q = quotes.get(key)
              if (!q || q.last == null) {
                continue
              }
              compositeLegs.set(code, {
                symbol: code,
                last_price: q.last,
              } as AlorSymbol)
            }
            emitComposites()
          } catch (error) {
            console.warn('FXPRO quotes snapshot:', error)
          }
        })()
        for (const code of fxCodesList) {
          const key = normalizeFxproTicker(code)
          unsubs.push(
            subscribeCtraderQuotes(key, (quote) => {
              if (subState.cancelled || quote.last == null) {
                return
              }
              compositeLegs.set(code, {
                symbol: code,
                last_price: quote.last,
              } as AlorSymbol)
              emitComposites()
            }),
          )
        }
      }

      if (mtLegCodes.size > 0) {
        const mtCodesList = [...mtLegCodes]
        void (async () => {
          try {
            const quotes = await fetchMetatraderQuotes(
              mtCodesList.map((c) => normalizeMetatraderTicker(c)),
            )
            if (subState.cancelled) {
              return
            }
            for (const code of mtCodesList) {
              const key = normalizeMetatraderTicker(code)
              const q = quotes.get(key)
              if (!q || q.last == null) {
                continue
              }
              compositeLegs.set(code, {
                symbol: code,
                last_price: q.last,
              } as AlorSymbol)
            }
            emitComposites()
          } catch (error) {
            console.warn('MetaTrader quotes snapshot:', error)
          }
        })()
        for (const code of mtCodesList) {
          const key = normalizeMetatraderTicker(code)
          unsubs.push(
            subscribeMetatraderQuotes(key, (quote) => {
              if (subState.cancelled || quote.last == null) {
                return
              }
              compositeLegs.set(code, {
                symbol: code,
                last_price: quote.last,
              } as AlorSymbol)
              emitComposites()
            }),
          )
        }
      }

      if (vantLegCodes.size > 0) {
        const vantCodesList = [...vantLegCodes]
        void (async () => {
          try {
            const quotes = await fetchVantageQuotesMap(
              vantCodesList.map((c) => normalizeVantageTicker(c)),
            )
            if (subState.cancelled) {
              return
            }
            for (const code of vantCodesList) {
              const key = normalizeVantageTicker(code)
              const q = quotes.get(key)
              if (!q || q.last == null) {
                continue
              }
              compositeLegs.set(code, {
                symbol: code,
                last_price: q.last,
              } as AlorSymbol)
              if (!code.includes('/')) {
                onRealtimeCallback([
                  mapAlorSymbolToQuote(code, {
                    symbol: code,
                    last_price: q.last,
                  } as AlorSymbol),
                ])
              }
            }
            emitComposites()
          } catch (error) {
            console.warn('Vantage quotes snapshot:', error)
          }
        })()
        unsubs.push(
          subscribeVantageQuotes(vantCodesList, (quote) => {
            if (subState.cancelled || quote.last == null) {
              return
            }
            const bare = vantageBareSymbol(quote.symbol).toUpperCase()
            for (const code of vantCodesList) {
              if (vantageBareSymbol(code).toUpperCase() !== bare) {
                continue
              }
              compositeLegs.set(code, {
                symbol: code,
                last_price: quote.last,
              } as AlorSymbol)
              if (!code.includes('/')) {
                onRealtimeCallback([
                  mapAlorSymbolToQuote(code, {
                    symbol: code,
                    last_price: quote.last,
                  } as AlorSymbol),
                ])
              }
            }
            emitComposites()
          }),
        )
      }

      if (bybitfxLegCodes.size > 0) {
        const fxCodesList = [...bybitfxLegCodes]
        void (async () => {
          try {
            const quotes = await fetchBybitfxQuotesMap(
              fxCodesList.map((c) => normalizeBybitfxTicker(c)),
            )
            if (subState.cancelled) {
              return
            }
            for (const code of fxCodesList) {
              const key = normalizeBybitfxTicker(code)
              const q = quotes.get(key)
              if (!q || q.last == null) {
                continue
              }
              compositeLegs.set(code, {
                symbol: code,
                last_price: q.last,
              } as AlorSymbol)
              if (!code.includes('/')) {
                onRealtimeCallback([
                  mapAlorSymbolToQuote(code, {
                    symbol: code,
                    last_price: q.last,
                  } as AlorSymbol),
                ])
              }
            }
            emitComposites()
          } catch (error) {
            console.warn('BybitFX quotes snapshot:', error)
          }
        })()
        for (const code of fxCodesList) {
          unsubs.push(
            subscribeBybitfxQuotes(code, (quote) => {
              if (subState.cancelled || quote.last == null) {
                return
              }
              compositeLegs.set(code, {
                symbol: code,
                last_price: quote.last,
              } as AlorSymbol)
              if (!code.includes('/')) {
                onRealtimeCallback([
                  mapAlorSymbolToQuote(code, {
                    symbol: code,
                    last_price: quote.last,
                  } as AlorSymbol),
                ])
              }
              emitComposites()
            }),
          )
        }
      }

      if (subState.cancelled) {
        for (const unsub of unsubs) {
          void unsub()
        }
        return
      }

      const existing = this.quoteSubscriptions.get(listenerGUID) ?? []
      this.quoteSubscriptions.set(listenerGUID, [...existing, ...unsubs])
    } catch (error) {
      console.warn('Alor quotes: ошибка subscribeQuotes', error)
    }
  }

  /**
   * Symbol Search: Alor getSecurities + CEX REST + FXPRO (Tauri) при необходимости.
   */
  private async runSearchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResult: SearchSymbolsCallback,
  ): Promise<void> {
    try {
      const query = resolveSymbolSearchQuery(userInput)
      const queryVenue = resolveSymbolSearchVenue(query)
      const searchNeedle = resolveSymbolSearchNeedle(query)
      const fxOnly = wantsFxproOnly(exchange)
      const cexOnly = wantsCexOnly(exchange)
      const includeFxpro =
        wantsFxproSearch(exchange) &&
        (symbolType === '' || symbolType === 'forex' || symbolType === 'spot') &&
        (queryVenue == null || queryVenue === 'FXPRO')
      const includeCexFutures =
        (symbolType === '' || symbolType === 'futures') &&
        (queryVenue == null || CEX_SEARCH_EXCHANGES.has(queryVenue))
      const includeBybitfx =
        isTauriShell() &&
        (symbolType === '' || symbolType === 'forex' || symbolType === 'stock') &&
        (queryVenue == null || queryVenue === 'BYBITFX') &&
        (parseExchangeFilter(exchange).length === 0 ||
          parseExchangeFilter(exchange).includes('BYBITFX') ||
          queryVenue === 'BYBITFX')

      const seen = new Set<string>()
      const mapped: SearchSymbolResultItem[] = []

      if (includeFxpro) {
        try {
          const fxRows = await searchFxproSymbols(searchNeedle || query)
          for (const row of fxRows) {
            if (seen.has(row.symbol)) {
              continue
            }
            seen.add(row.symbol)
            mapped.push({
              symbol: row.symbol,
              exchange: 'FXPRO',
              ticker: row.symbol,
              description: row.description,
              type: 'forex',
            })
          }
        } catch (error) {
          console.warn('FXPRO Symbol Search:', error)
        }
      }

      if (includeBybitfx) {
        try {
          const fxNeedle =
            searchNeedle || (queryVenue === 'BYBITFX' ? '' : query)
          const fxRows = await searchBybitfxSymbols(fxNeedle)
          for (const row of fxRows) {
            const rowType = row.symbolType === 'stock' ? 'stock' : 'forex'
            if (symbolType === 'stock' && rowType !== 'stock') {
              continue
            }
            if (symbolType === 'forex' && rowType === 'stock') {
              continue
            }
            if (seen.has(row.symbol)) {
              continue
            }
            seen.add(row.symbol)
            mapped.push({
              symbol: row.symbol,
              exchange: 'BYBITFX',
              ticker: row.symbol,
              description: row.description,
              type: rowType,
            })
          }
        } catch (error) {
          console.warn('BybitFX Symbol Search:', error)
        }
      }

      if (includeCexFutures) {
        const pushCex = async (
          venue: string,
          enabled: boolean,
          search: (q: string) => Promise<Array<{ symbol: string; description: string }>>,
        ) => {
          if (!enabled) {
            return
          }
          try {
            const rows = await search(searchNeedle)
            for (const row of rows) {
              if (seen.has(row.symbol)) {
                continue
              }
              seen.add(row.symbol)
              mapped.push({
                symbol: row.symbol,
                exchange: venue,
                ticker: row.symbol,
                description: row.description,
                type: 'futures',
              })
            }
          } catch (error) {
            console.warn(`${venue} Symbol Search:`, error)
          }
        }
        await pushCex(
          'BINANCE',
          wantsCexExchangeSearch(exchange, 'BINANCE', queryVenue),
          searchBinanceSymbols,
        )
        await pushCex(
          'ASTER',
          wantsCexExchangeSearch(exchange, 'ASTER', queryVenue),
          searchAsterSymbols,
        )
        await pushCex(
          'EDGEX',
          wantsCexExchangeSearch(exchange, 'EDGEX', queryVenue),
          searchEdgexSymbols,
        )
        await pushCex(
          'BYBIT',
          wantsCexExchangeSearch(exchange, 'BYBIT', queryVenue),
          searchBybitSymbols,
        )
        await pushCex(
          'GATEIO',
          wantsCexExchangeSearch(exchange, 'GATEIO', queryVenue),
          searchGateSymbols,
        )
      }

      const bybitfxOnly =
        parseExchangeFilter(exchange).length > 0 &&
        parseExchangeFilter(exchange).every((ex) => ex === 'BYBITFX')
      if (
        fxOnly ||
        cexOnly ||
        bybitfxOnly ||
        (queryVenue != null &&
          (CEX_SEARCH_EXCHANGES.has(queryVenue) || queryVenue === 'BYBITFX'))
      ) {
        onResult(mapped)
        return
      }

      const exchangeFilter = parseExchangeFilter(exchange).filter(
        (ex) =>
          ex !== 'FXPRO' &&
          ex !== 'VANTAGE' &&
          ex !== 'BYBITFX' &&
          ex !== 'FOREX' &&
          ex !== 'CTRADER' &&
          !CEX_SEARCH_EXCHANGES.has(ex),
      )
      const exchanges: Array<'MOEX' | 'SPBX'> =
        exchangeFilter.length === 0
          ? ['MOEX']
          : exchangeFilter.includes('SPBX') || exchangeFilter.includes('SPB')
            ? exchangeFilter.includes('MOEX')
              ? ['MOEX', 'SPBX']
              : ['SPBX']
            : ['MOEX']

      const sectors = sectorsForSymbolType(symbolType)
      type SecurityRow = {
        symbol?: string
        exchange?: string
        description?: string
        shortname?: string
        type?: string | null
      }
      const fetchSecurities = async (
        ex: 'MOEX' | 'SPBX',
        sector: 'FORTS' | 'FOND' | 'CURR' | undefined,
      ): Promise<SecurityRow[]> => {
        const params = {
          query: query || ' ',
          exchange: ex,
          limit: 80,
          ...(sector ? { sector } : {}),
        }
        const shared = alorSharedRpc<SecurityRow[]>('getSecurities', params)
        if (shared) {
          try {
            const rows = await shared
            return Array.isArray(rows) ? rows : []
          } catch (error) {
            console.warn('Alor SharedWorker getSecurities → tab fallback', error)
          }
        }
        const api = await ensureAlorAccessToken()
        const rows = await api.instruments
          .getSecurities({
            query: params.query,
            format: 'Simple',
            exchange: ex,
            limit: 80,
            ...(sector ? { sector } : {}),
          })
          .catch(() => [] as SecurityRow[])
        return Array.isArray(rows) ? (rows as SecurityRow[]) : []
      }

      const batches = await Promise.all(
        exchanges.flatMap((ex) => sectors.map((sector) => fetchSecurities(ex, sector))),
      )

      for (const results of batches) {
        for (const row of results) {
          const symbol = String(row.symbol ?? '').trim()
          if (!symbol || seen.has(symbol)) {
            continue
          }
          seen.add(symbol)
          const ex = String(row.exchange ?? 'MOEX').toUpperCase() === 'SPBX' ? 'SPBX' : 'MOEX'
          mapped.push({
            symbol,
            exchange: ex,
            ticker: symbol,
            description: String(row.description ?? row.shortname ?? symbol),
            type: normalizeSearchType(row.type, ex),
          })
        }
      }

      /** Пара обычка/преф — как в diary/smartmoney. */
      const queryBase = query.toUpperCase()
      if (queryBase && !queryBase.includes('/')) {
        const pref = mapped.find((row) => {
          const sym = row.symbol.toUpperCase()
          return sym === `${queryBase}P` || sym.startsWith(`${queryBase}P-`)
        })
        if (pref && mapped.length) {
          const base = mapped.find((row) => row.symbol.toUpperCase() === queryBase) ?? mapped[0]
          const composite = `${queryBase}/${queryBase}P`
          if (!seen.has(composite)) {
            mapped.unshift({
              symbol: composite,
              exchange: base.exchange,
              ticker: composite,
              description: `${base.description}/${pref.description}`,
              type: 'spread',
            })
          }
        }
      }

      onResult(mapped)
    } catch (error) {
      console.warn('Alor Symbol Search: ошибка', error)
      onResult([])
    }
  }

  /**
   * Синтетический LibrarySymbolInfo для fair SI|EU|CNY|GL Overlay.
   */
  private buildFairQuarterlySymbolInfo(symbol: string): LibrarySymbolInfo {
    const precision = 3
    const pricescale = 10 ** precision
    return {
      ticker: symbol,
      name: symbol,
      description: 'Справедливая квартальная (спот × carry ЦБ/foreign)',
      type: 'spread',
      session: MOEX_SESSION,
      timezone: MOEX_TIMEZONE,
      exchange: 'MOEX',
      listed_exchange: 'MOEX',
      currency_code: 'RUB',
      format: 'price',
      pricescale,
      minmov: 1,
      has_intraday: true,
      has_daily: true,
      has_seconds: true,
      seconds_multipliers: ['1', '5', '15'],
      has_weekly_and_monthly: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      volume_precision: 0,
      data_status: 'streaming',
    }
  }

  /**
   * Экспирация фьючерса + ряды r_RUB / r_foreign (as-of по дате бара).
   */
  private loadFairQuarterlyCarry(
    futuresCode: string,
    foreignRate: ChartFairForeignRate,
  ): Promise<{
    expirySec: number
    rubSeries: FairRateSeries
    foreignSeries: FairRateSeries
  } | null> {
    const key = `${futuresCode.toUpperCase()}|${foreignRate}`
    const cached = this.fairCarryByFutures.get(key)
    if (cached) {
      return cached
    }
    const pending = (async () => {
      const [row, rubSeries, foreignSeries] = await Promise.all([
        lookupMoexFortsSecurity(futuresCode),
        fetchChartFairRubRateSeries(),
        fetchChartFairForeignRateSeries(foreignRate),
      ])
      const expiry = row?.cancellation
        ? parseBacktestingMoexCancellationDateTime(row.cancellation)
        : null
      if (!expiry) {
        console.warn(`Fair quarterly: нет cancellation для ${futuresCode}`, row)
        return null
      }
      const rubLatest =
        rubSeries.points.length > 0
          ? rubSeries.points[rubSeries.points.length - 1]!.annual
          : rubSeries.fallbackAnnual
      const foreignLatest =
        foreignSeries.points.length > 0
          ? foreignSeries.points[foreignSeries.points.length - 1]!.annual
          : foreignSeries.fallbackAnnual
      console.info(
        `Fair ${futuresCode}: expiry=${expiry.format('YYYY-MM-DD HH:mm')} MSK, r_RUB=${(rubLatest * 100).toFixed(2)}% (${rubSeries.points.length} точек), r_${foreignRate}=${(foreignLatest * 100).toFixed(2)}% (${foreignSeries.points.length} точек)`,
      )
      return { expirySec: expiry.unix(), rubSeries, foreignSeries }
    })()
    this.fairCarryByFutures.set(key, pending)
    return pending
  }

  /**
   * Синтетический LibrarySymbolInfo для композита (как smartmoney isSentetic).
   * Не зависит от Alor securities — иначе TV пишет «такого инструмента не существует».
   */
  private buildSpreadSymbolInfo(
    symbol: string,
    legs: Array<{ code: string }>,
    exchange: 'MOEX' | 'SPBX',
    currency = 'RUB',
  ): LibrarySymbolInfo {
    /** Как DEFAULT_CHART_PRECISION на фронте для спредов. */
    const precision = 3
    const pricescale = 10 ** precision
    const codes = legs.map((leg) => leg.code).join('/')
    const { session, timezone } = resolveChartSessionForTicker(symbol)
    return {
      ticker: symbol,
      name: symbol,
      description: `(${codes})×${MOEX_SPREAD_MULTIPLE}`,
      type: 'spread',
      session,
      timezone,
      exchange,
      listed_exchange: exchange,
      currency_code: currency,
      format: 'price',
      pricescale,
      minmov: 1,
      has_intraday: true,
      has_daily: true,
      has_seconds: true,
      seconds_multipliers: ['1', '5', '15'],
      has_weekly_and_monthly: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      volume_precision: 0,
      data_status: 'streaming',
    }
  }

  /**
   * Синтетический LibrarySymbolInfo для FXPRO (cTrader).
   */
  private buildFxproSymbolInfo(symbolName: string): LibrarySymbolInfo {
    const symbol = normalizeFxproTicker(symbolName)
    const bare = symbol.replace(/^FXPRO:/i, '')
    const precision = 5
    const pricescale = 10 ** precision
    const { session, timezone } = resolveChartSessionForTicker(symbol)
    return {
      ticker: symbol,
      name: symbol,
      description: bare,
      type: 'forex',
      session,
      timezone,
      exchange: 'FXPRO',
      listed_exchange: 'FXPRO',
      currency_code: 'USD',
      format: 'price',
      pricescale,
      minmov: 1,
      has_intraday: true,
      has_daily: true,
      has_seconds: true,
      seconds_multipliers: ['1', '5', '15'],
      has_weekly_and_monthly: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      volume_precision: 0,
      data_status: 'streaming',
    }
  }

  /**
   * Синтетический LibrarySymbolInfo для BybitFX CFD.
   */
  private buildBybitfxSymbolInfo(symbolName: string): LibrarySymbolInfo {
    const symbol = normalizeBybitfxTicker(symbolName)
    const bare = symbol.replace(/^BYBITFX:/i, '')
    const precision = 5
    const pricescale = 10 ** precision
    const { session, timezone } = resolveChartSessionForTicker(symbol)
    return {
      ticker: symbol,
      name: symbol,
      description: bare,
      type: 'forex',
      session,
      timezone,
      exchange: 'BYBITFX',
      listed_exchange: 'BYBITFX',
      currency_code: 'USD',
      format: 'price',
      pricescale,
      minmov: 1,
      has_intraday: true,
      has_daily: true,
      has_seconds: false,
      has_weekly_and_monthly: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      volume_precision: 0,
      data_status: 'streaming',
    }
  }

  /**
   * Синтетический LibrarySymbolInfo для Vantage Web.
   */
  private buildVantageSymbolInfo(symbolName: string): LibrarySymbolInfo {
    const symbol = normalizeVantageTicker(symbolName)
    const bare = vantageBareSymbol(symbol)
    const precision = 5
    const pricescale = 10 ** precision
    const { session, timezone } = resolveChartSessionForTicker(symbol)
    return {
      ticker: symbol,
      name: symbol,
      description: bare,
      type: 'forex',
      session,
      timezone,
      exchange: 'VANTAGE',
      listed_exchange: 'VANTAGE',
      currency_code: 'USD',
      format: 'price',
      pricescale,
      minmov: 1,
      has_intraday: true,
      has_daily: true,
      has_seconds: false,
      has_weekly_and_monthly: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      volume_precision: 0,
      data_status: 'streaming',
    }
  }

  /**
   * Синтетический LibrarySymbolInfo для CEX futures (`ASTER:` / `BYBIT:` / …).
   */
  private buildCexFuturesSymbolInfo(
    symbolName: string,
    exchange: string,
    bare: string,
  ): LibrarySymbolInfo {
    const precision = 4
    const pricescale = 10 ** precision
    const { session, timezone } = resolveChartSessionForTicker(symbolName)
    return {
      ticker: symbolName,
      name: symbolName,
      description: bare,
      type: 'futures',
      session,
      timezone,
      exchange,
      listed_exchange: exchange,
      currency_code: 'USDT',
      format: 'price',
      pricescale,
      minmov: 1,
      has_intraday: true,
      has_daily: true,
      has_seconds: false,
      has_weekly_and_monthly: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      volume_precision: 0,
      data_status: 'streaming',
    }
  }

  /**
   * Resolve: одиночный — Alor / FXPRO / CEX; композит — всегда синтетика.
   */
  private async resolveSymbolAsync(
    symbolName: string,
    onResolve: ResolveCallback,
    onError: DatafeedErrorCallback,
  ): Promise<void> {
    const symbol = bareSymbol(symbolName)
    if (!symbol) {
      onError('Пустой тикер')
      return
    }

    const fairAlias = parseChartFairQuarterlyAlias(symbol)
    if (fairAlias) {
      onResolve(this.buildFairQuarterlySymbolInfo(symbol))
      return
    }

    const legs = parseComposite(symbol)
    const exchange = resolveExchange(symbolName)

    if (legs) {
      let currency = 'RUB'
      try {
        const left = legs[0]!.code
        if (isAlorLegCode(left)) {
          const security = await this.fetchSecurity(left, exchange)
          if (
            security &&
            typeof security === 'object' &&
            'currency' in security &&
            security.currency
          ) {
            currency = String(security.currency)
          }
        } else if (
          isFxproChartTicker(left) ||
          isMetatraderChartTicker(left) ||
          isVantageChartTicker(left) ||
          isBybitfxChartTicker(left) ||
          isBinanceChartTicker(left) ||
          isAsterChartTicker(left) ||
          isEdgexChartTicker(left) ||
          isBybitChartTicker(left) ||
          isGateChartTicker(left) ||
          isHyperliquidChartTicker(left)
        ) {
          currency = 'USD'
        }
      } catch (error) {
        console.warn(`Alor resolve spread ${symbol}:`, error)
      }
      onResolve(this.buildSpreadSymbolInfo(symbol, legs, exchange, currency))
      return
    }

    if (isFxproChartTicker(symbol)) {
      onResolve(this.buildFxproSymbolInfo(symbol))
      return
    }

    if (isMetatraderChartTicker(symbol)) {
      onResolve(this.buildFxproSymbolInfo(symbol))
      return
    }

    if (isVantageChartTicker(symbol)) {
      onResolve(this.buildVantageSymbolInfo(symbol))
      return
    }

    if (isBybitfxChartTicker(symbol)) {
      onResolve(this.buildBybitfxSymbolInfo(symbol))
      return
    }

    if (isAsterChartTicker(symbol)) {
      const bare = asterSymbolFromChartTicker(symbol) ?? symbol
      onResolve(this.buildCexFuturesSymbolInfo(symbol, 'ASTER', bare))
      return
    }
    if (isEdgexChartTicker(symbol)) {
      const bare = edgexSymbolFromChartTicker(symbol) ?? symbol
      onResolve(this.buildCexFuturesSymbolInfo(symbol, 'EDGEX', bare))
      return
    }
    if (isBybitChartTicker(symbol)) {
      const bare = bybitSymbolFromChartTicker(symbol) ?? symbol
      onResolve(this.buildCexFuturesSymbolInfo(symbol, 'BYBIT', bare))
      return
    }
    if (isGateChartTicker(symbol)) {
      const bare = gateSymbolFromChartTicker(symbol) ?? symbol
      onResolve(this.buildCexFuturesSymbolInfo(symbol, 'GATEIO', bare))
      return
    }
    if (isBinanceChartTicker(symbol)) {
      const bare = binanceSymbolFromChartTicker(symbol) ?? symbol
      onResolve(this.buildCexFuturesSymbolInfo(symbol, 'BINANCE', bare))
      return
    }
    if (isHyperliquidChartTicker(symbol)) {
      const bare = hyperliquidCoinFromChartTicker(symbol) ?? symbol
      onResolve(this.buildCexFuturesSymbolInfo(symbol, 'HYPERLIQUID', bare))
      return
    }

    try {
      const security = (await this.fetchSecurity(symbol, exchange)) as {
        minstep?: number
        shortname?: string
        description?: string
        type?: string
        currency?: string
      }

      const minstep = Number(security.minstep ?? 0.01)
      const step = Number.isFinite(minstep) && minstep > 0 ? minstep : 0.01
      const precision = getPrecision(step)
      const pricescale = Number((10 ** precision).toFixed(precision))

      const { session, timezone } = resolveChartSessionForTicker(symbol)
      const info: LibrarySymbolInfo = {
        ticker: symbol,
        name: String(security.shortname ?? symbol),
        description: String(security.description ?? security.shortname ?? symbol),
        type: normalizeSearchType(security.type, exchange),
        session,
        timezone,
        exchange,
        listed_exchange: exchange,
        currency_code: String(security.currency ?? 'RUB'),
        format: 'price',
        pricescale,
        minmov: Math.max(1, Math.round(step * pricescale)),
        has_intraday: true,
        has_daily: true,
        has_seconds: true,
        seconds_multipliers: ['1', '5', '15'],
        has_weekly_and_monthly: true,
        supported_resolutions: SUPPORTED_RESOLUTIONS,
        volume_precision: 0,
        data_status: 'streaming',
      }
      onResolve(info)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      onError(message || `Инструмент не найден: ${symbol}`)
    }
  }

  /**
   * Security через SharedWorker (fallback — вкладка).
   */
  private async fetchSecurity(symbol: string, exchange: 'MOEX' | 'SPBX'): Promise<unknown> {
    const shared = alorSharedRpc<unknown>('getSecurity', { symbol, exchange })
    if (shared) {
      try {
        return await shared
      } catch (error) {
        console.warn('Alor SharedWorker getSecurity → tab fallback', error)
      }
    }
    const api = await ensureAlorAccessToken()
    return api.instruments.getSecurityByExchangeAndSymbol({
      symbol,
      exchange: exchange === 'SPBX' ? Exchange.SPBX : Exchange.MOEX,
      format: 'Simple',
    })
  }

  /**
   * Подписка на свечи: SharedWorker (refcount между вкладками) → tab fallback.
   */
  private async subscribeCandleLeg(opts: {
    code: string
    exchange: 'MOEX' | 'SPBX'
    tf: string
    fromSec: number
    onData: (data: {
      time?: number
      open?: number
      high?: number
      low?: number
      close?: number
      volume?: number
    }) => void
    subState: { cancelled: boolean }
  }): Promise<UnsubscribeFn> {
    if (isHyperliquidChartTicker(opts.code)) {
      const coin = hyperliquidCoinFromChartTicker(opts.code)
      const interval = mapTfToHyperliquidInterval(opts.tf)
      if (!coin || !interval) {
        return () => undefined
      }
      return subscribeHyperliquidCandle(coin, interval, (bar) => {
        if (opts.subState.cancelled) {
          return
        }
        opts.onData({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        })
      })
    }

    if (isBinanceChartTicker(opts.code)) {
      const symbol = binanceSymbolFromChartTicker(opts.code)
      const interval = mapTfToBinanceInterval(opts.tf)
      if (!symbol || !interval) {
        return () => undefined
      }
      return subscribeBinanceKline(symbol, interval, (bar) => {
        if (opts.subState.cancelled) {
          return
        }
        opts.onData({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        })
      })
    }

    if (isAsterChartTicker(opts.code)) {
      const symbol = asterSymbolFromChartTicker(opts.code)
      const interval = mapTfToAsterInterval(opts.tf)
      if (!symbol || !interval) {
        return () => undefined
      }
      return subscribeAsterKline(symbol, interval, (bar) => {
        if (opts.subState.cancelled) {
          return
        }
        opts.onData({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        })
      })
    }

    if (isEdgexChartTicker(opts.code)) {
      const symbol = edgexSymbolFromChartTicker(opts.code)
      if (!symbol) {
        return () => undefined
      }
      return subscribeEdgexKline(symbol, opts.tf, (bar) => {
        if (opts.subState.cancelled) {
          return
        }
        opts.onData({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        })
      })
    }

    if (isBybitChartTicker(opts.code)) {
      const symbol = bybitSymbolFromChartTicker(opts.code)
      const interval = mapTfToBybitInterval(opts.tf)
      if (!symbol || !interval) {
        return () => undefined
      }
      return subscribeBybitKline(symbol, interval, (bar) => {
        if (opts.subState.cancelled) {
          return
        }
        opts.onData({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        })
      })
    }

    if (isGateChartTicker(opts.code)) {
      const symbol = gateSymbolFromChartTicker(opts.code)
      const interval = mapTfToGateInterval(opts.tf)
      if (!symbol || !interval) {
        return () => undefined
      }
      return subscribeGateKline(symbol, interval, (bar) => {
        if (opts.subState.cancelled) {
          return
        }
        opts.onData({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        })
      })
    }

    if (isFxproChartTicker(opts.code)) {
      return subscribeCtraderCandle(opts.code, opts.tf, (bar) => {
        if (opts.subState.cancelled) {
          return
        }
        opts.onData({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        })
      })
    }

    if (isMetatraderChartTicker(opts.code)) {
      // Live-свечей в hub пока нет — обновляем last бара по quote mid.
      return subscribeMetatraderQuotes(opts.code, (quote) => {
        if (opts.subState.cancelled || quote.last == null) {
          return
        }
        const tfSec = Number.parseInt(opts.tf, 10)
        const period = Number.isFinite(tfSec) && tfSec > 0 ? tfSec : 60
        const nowSec = Math.floor(Date.now() / 1000)
        const time = nowSec - (nowSec % period)
        const px = quote.last
        opts.onData({
          time,
          open: px,
          high: px,
          low: px,
          close: px,
          volume: 0,
        })
      })
    }

    if (isBybitfxChartTicker(opts.code)) {
      return subscribeBybitfxCandles(opts.code, opts.tf, (bar) => {
        if (opts.subState.cancelled) {
          return
        }
        opts.onData({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        })
      })
    }

    if (isVantageChartTicker(opts.code)) {
      return subscribeVantageQuotes([opts.code], (quote) => {
        if (opts.subState.cancelled || quote.last == null) {
          return
        }
        const tfSec = Number.parseInt(opts.tf, 10)
        const period = Number.isFinite(tfSec) && tfSec > 0 ? tfSec : 60
        const nowSec = Math.floor(Date.now() / 1000)
        const time = nowSec - (nowSec % period)
        const px = quote.last
        opts.onData({
          time,
          open: px,
          high: px,
          low: px,
          close: px,
          volume: 0,
        })
      })
    }

    const sharedUnsub = alorSharedSubscribe({
      kind: 'candles',
      params: {
        code: opts.code,
        exchange: opts.exchange,
        tf: opts.tf,
        from: opts.fromSec,
      },
      onData: (data) => {
        if (opts.subState.cancelled || !data) return
        opts.onData(data as never)
      },
      onError: (message) => {
        console.warn(`Alor SharedWorker candles ${opts.code}:`, message)
      },
    })
    if (sharedUnsub) {
      return () => {
        opts.subState.cancelled = true
        sharedUnsub()
      }
    }

    const api = await ensureAlorAccessToken()
    if (opts.subState.cancelled) {
      return () => undefined
    }
    const unsubscribe = await api.subscriptions.candles(
      {
        code: opts.code,
        exchange: opts.exchange === 'SPBX' ? Exchange.SPBX : Exchange.MOEX,
        format: Format.Simple,
        tf: opts.tf as AlorTf,
        from: opts.fromSec,
      },
      (data) => {
        if (opts.subState.cancelled || !data) return
        opts.onData(data)
      },
    )
    return () => {
      opts.subState.cancelled = true
      return unsubscribe()
    }
  }

  private async startCandleSubscription(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    onTick: SubscribeBarsCallback,
    listenerGuid: string,
    subState: { cancelled: boolean },
  ): Promise<void> {
    try {
      if (subState.cancelled) {
        return
      }

      const symbol = bareSymbol(symbolInfo.ticker || symbolInfo.name)
      const exchange = resolveExchange(symbolInfo.ticker || symbolInfo.name, symbolInfo.exchange || 'MOEX')
      const key = this.barKey(symbol, resolution)
      const tf = mapResolutionToAlorTf(resolution)
      const lastMs = this.lastBarTimeMs.get(key)
      // Без from Alor льёт историю → TV сбрасывает кэш и снова getBars (цикл).
      const fromSec = lastMs
        ? Math.floor(lastMs / 1000)
        : Math.floor(Date.now() / 1000) - Math.max(Number(tf) || 60, 60)

      const toBar = (data: {
        time?: number
        open?: number
        high?: number
        low?: number
        close?: number
        volume?: number
      }): Bar | null => {
        const timeMs = candleTimeToMs(Number(data.time))
        if (!(timeMs > 0)) {
          return null
        }
        return {
          time: timeMs,
          open: Number(data.open),
          high: Number(data.high),
          low: Number(data.low),
          close: Number(data.close),
          volume: Number(data.volume ?? 0),
        }
      }

      const fairAlias = parseChartFairQuarterlyAlias(symbol)
      if (fairAlias) {
        const carry = await this.loadFairQuarterlyCarry(
          fairAlias.futuresCode,
          fairAlias.foreignRate,
        )
        if (!carry || subState.cancelled) {
          return
        }
        const unsubscribe = await this.subscribeCandleLeg({
          code: fairAlias.spotCode,
          exchange,
          tf,
          fromSec,
          subState,
          onData: (data) => {
            const spot = toBar(data)
            if (!spot) {
              return
            }
            const fair = applyFairQuarterlyBarOffset(
              buildFairQuarterlyBarFromSeries(
                spot.time,
                carry.expirySec,
                carry.rubSeries,
                carry.foreignSeries,
                spot.volume ?? 0,
                fairAlias.invertChartOrder,
              ),
              fairAlias.offset,
            )
            const knownLast = this.lastBarTimeMs.get(key)
            if (knownLast != null && fair.time < knownLast) {
              return
            }
            this.lastBarTimeMs.set(key, fair.time)
            onTick(fair)
          },
        })
        if (subState.cancelled) {
          void unsubscribe()
          return
        }
        const existing = this.subscriptions.get(listenerGuid) ?? []
        this.subscriptions.set(listenerGuid, [...existing, unsubscribe])
        return
      }

      const legs = parseComposite(symbol)
      if (legs) {
        const lastBars: Array<Bar | null> = legs.map(() => null)
        const tfSec = alorTfToSeconds(tf)

        const emitSpread = () => {
          if (subState.cancelled || lastBars.some((b) => !b)) {
            return
          }
          const spread = mergeCompositeLiveBarsRelaxed(
            lastBars as Bar[],
            legs,
            symbol,
            tfSec,
          )
          if (!spread) {
            return
          }
          const knownLast = this.lastBarTimeMs.get(key)
          if (knownLast != null && spread.time < knownLast) {
            return
          }
          this.lastBarTimeMs.set(key, spread.time)
          onTick(spread)
        }

        /**
         * Сид последних баров с REST: иначе ждём первый WS Alor,
         * а тики Binance до него отбрасываются → «WS не работает».
         */
        const nowSec = Math.floor(Date.now() / 1000)
        const seedFrom = Math.max(
          0,
          nowSec - Math.max(tfSec * 5, 300),
        )
        const seeds = await Promise.all(
          legs.map((leg) =>
            this.fetchHistoryBars(leg.code, exchange, tf, seedFrom, nowSec).catch(
              () => [] as Bar[],
            ),
          ),
        )
        if (!subState.cancelled) {
          for (let i = 0; i < legs.length; i++) {
            const seed = seeds[i]
            if (seed && seed.length > 0) {
              lastBars[i] = seed[seed.length - 1]!
            }
          }
          emitSpread()
        }

        const unsubs = await Promise.all(
          legs.map((leg, idx) =>
            this.subscribeCandleLeg({
              code: leg.code,
              exchange,
              tf,
              fromSec,
              subState,
              onData: (data) => {
                const bar = toBar(data)
                if (!bar) return
                lastBars[idx] = bar
                emitSpread()
              },
            }),
          ),
        )

        if (subState.cancelled) {
          for (const unsub of unsubs) {
            void unsub()
          }
          return
        }

        const existing = this.subscriptions.get(listenerGuid) ?? []
        this.subscriptions.set(listenerGuid, [...existing, ...unsubs])
        return
      }

      const unsubscribe = await this.subscribeCandleLeg({
        code: symbol,
        exchange,
        tf,
        fromSec,
        subState,
        onData: (data) => {
          const bar = toBar(data)
          if (!bar) return
          const knownLast = this.lastBarTimeMs.get(key)
          if (knownLast != null && bar.time < knownLast) {
            return
          }
          this.lastBarTimeMs.set(key, bar.time)
          onTick(bar)
        },
      })

      if (subState.cancelled) {
        void unsubscribe()
        return
      }

      const existing = this.subscriptions.get(listenerGuid) ?? []
      this.subscriptions.set(listenerGuid, [...existing, unsubscribe])
    } catch (error) {
      console.warn('Alor WS candles: ошибка подписки', error)
    }
  }

  private async fetchHistoryBars(
    symbol: string,
    exchange: 'MOEX' | 'SPBX',
    tf: string,
    fromSec: number,
    toSec: number,
  ): Promise<Bar[]> {
    if (isHyperliquidChartTicker(symbol)) {
      const coin = hyperliquidCoinFromChartTicker(symbol)
      const interval = mapTfToHyperliquidInterval(tf)
      if (!coin || !interval) {
        return []
      }
      const toMs = toSec * 1000
      return fetchCexHistoryPages(fromSec, toSec, tf, 1500, async (pageFrom, pageTo) => {
        const candles = await fetchHyperliquidCandles({
          coin,
          interval,
          fromSec: pageFrom,
          toSec: pageTo,
        })
        return candles
          .map((bar) => ({
            time: bar.time * 1000,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: bar.volume,
          }))
          .filter((bar) => Number.isFinite(bar.time) && bar.time < toMs)
          .sort((a, b) => a.time - b.time)
      })
    }

    const mapCexBars = (
      candles: Array<{
        time: number
        open: number
        high: number
        low: number
        close: number
        volume: number
      }>,
    ): Bar[] => {
      const toMs = toSec * 1000
      return candles
        .map((bar) => ({
          time: bar.time * 1000,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        }))
        .filter((bar) => Number.isFinite(bar.time) && bar.time < toMs)
        .sort((a, b) => a.time - b.time)
    }

    if (isBinanceChartTicker(symbol)) {
      const bnSymbol = binanceSymbolFromChartTicker(symbol)
      const interval = mapTfToBinanceInterval(tf)
      if (!bnSymbol || !interval) {
        return []
      }
      return fetchCexHistoryPages(fromSec, toSec, tf, 1500, async (pageFrom, pageTo) =>
        mapCexBars(
          await fetchBinanceCandles({
            symbol: bnSymbol,
            interval,
            fromSec: pageFrom,
            toSec: pageTo,
          }),
        ),
      )
    }

    if (isAsterChartTicker(symbol)) {
      const cexSymbol = asterSymbolFromChartTicker(symbol)
      const interval = mapTfToAsterInterval(tf)
      if (!cexSymbol || !interval) {
        return []
      }
      return fetchCexHistoryPages(fromSec, toSec, tf, 1500, async (pageFrom, pageTo) =>
        mapCexBars(
          await fetchAsterCandles({
            symbol: cexSymbol,
            interval,
            fromSec: pageFrom,
            toSec: pageTo,
          }),
        ),
      )
    }

    if (isEdgexChartTicker(symbol)) {
      const cexSymbol = edgexSymbolFromChartTicker(symbol)
      if (!cexSymbol) {
        return []
      }
      return fetchCexHistoryPages(fromSec, toSec, tf, 1000, async (pageFrom, pageTo) =>
        mapCexBars(
          await fetchEdgexCandles({
            symbol: cexSymbol,
            tf,
            fromSec: pageFrom,
            toSec: pageTo,
          }),
        ),
      )
    }

    if (isBybitChartTicker(symbol)) {
      const cexSymbol = bybitSymbolFromChartTicker(symbol)
      const interval = mapTfToBybitInterval(tf)
      if (!cexSymbol || !interval) {
        return []
      }
      // Без clamp: Bybit отдаёт от end назад; clamp+countBack>1000 → TV думает, что история кончилась.
      return mapCexBars(
        await fetchBybitCandles({
          symbol: cexSymbol,
          interval,
          fromSec,
          toSec,
        }),
      )
    }

    if (isGateChartTicker(symbol)) {
      const cexSymbol = gateSymbolFromChartTicker(symbol)
      const interval = mapTfToGateInterval(tf)
      if (!cexSymbol || !interval) {
        return []
      }
      return fetchCexHistoryPages(fromSec, toSec, tf, 1000, async (pageFrom, pageTo) =>
        mapCexBars(
          await fetchGateCandles({
            symbol: cexSymbol,
            interval,
            fromSec: pageFrom,
            toSec: pageTo,
          }),
        ),
      )
    }

    if (isFxproChartTicker(symbol)) {
      return mapCexBars(
        await fetchCtraderCandles({
          symbol,
          tf,
          fromSec,
          toSec,
        }),
      )
    }

    if (isMetatraderChartTicker(symbol)) {
      return mapCexBars(
        await fetchMetatraderCandles({
          symbol,
          tf,
          fromSec,
          toSec,
        }),
      )
    }

    if (isVantageChartTicker(symbol)) {
      return mapCexBars(await fetchVantageCandles(symbol, fromSec, toSec, tf))
    }

    if (isBybitfxChartTicker(symbol)) {
      return mapCexBars(await fetchBybitfxCandles(symbol, fromSec, toSec, tf))
    }

    const params = { symbol, exchange, tf, from: fromSec, to: toSec }
    let result: { history?: Array<Record<string, unknown>> }
    const shared = alorSharedRpc<{ history?: Array<Record<string, unknown>> }>('getHistory', params)
    if (shared) {
      try {
        result = await shared
      } catch (error) {
        console.warn('Alor SharedWorker getHistory → tab fallback', error)
        const api = await ensureAlorAccessToken()
        result = (await api.instruments.getHistory({
          symbol,
          exchange,
          tf: tf as AlorTf,
          from: fromSec,
          to: toSec,
          format: 'Simple',
        })) as { history?: Array<Record<string, unknown>> }
      }
    } else {
      const api = await ensureAlorAccessToken()
      result = (await api.instruments.getHistory({
        symbol,
        exchange,
        tf: tf as AlorTf,
        from: fromSec,
        to: toSec,
        format: 'Simple',
      })) as { history?: Array<Record<string, unknown>> }
    }
    const toMs = toSec * 1000
    return (result.history ?? [])
      .map((candle) => {
        const timeMs = candleTimeToMs(Number(candle.time))
        return {
          time: timeMs,
          open: Number(candle.open),
          high: Number(candle.high),
          low: Number(candle.low),
          close: Number(candle.close),
          volume: Number(candle.volume ?? 0),
        }
      })
      .filter((bar) => Number.isFinite(bar.time) && bar.time < toMs)
      .sort((a, b) => a.time - b.time)
  }

  private async fetchBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    periodParams: PeriodParams,
    onResult: HistoryCallback,
    onError: DatafeedErrorCallback,
  ): Promise<void> {
    try {
      // Как на фронте: на первом запросе to=now — иначе TV тащит stale to от прошлого символа.
      const effectiveParams: PeriodParams = periodParams.firstDataRequest
        ? { ...periodParams, to: Math.floor(Date.now() / 1000) }
        : periodParams

      const symbol = bareSymbol(symbolInfo.ticker || symbolInfo.name)
      const exchange = resolveExchange(symbolInfo.ticker || symbolInfo.name, symbolInfo.exchange || 'MOEX')
      const fromSec = Math.max(effectiveParams.from, 0)
      const toSec = Math.max(effectiveParams.to, 1)
      const countBack = Math.max(0, effectiveParams.countBack ?? 0)
      const tf = mapResolutionToAlorTf(resolution)
      const fairAlias = parseChartFairQuarterlyAlias(symbol)
      const legs = parseComposite(symbol)

      if (fairAlias) {
        const carry = await this.loadFairQuarterlyCarry(
          fairAlias.futuresCode,
          fairAlias.foreignRate,
        )
        if (!carry) {
          onResult([], { noData: true })
          return
        }
      }

      /**
       * Грузит историю в `[rangeFrom, to)` для обычного тикера, fair и спреда.
       */
      const loadRange = async (
        rangeFrom: number,
      ): Promise<{ bars: Bar[]; nextTime?: number }> => {
        if (fairAlias) {
          const carry = await this.loadFairQuarterlyCarry(
            fairAlias.futuresCode,
            fairAlias.foreignRate,
          )
          if (!carry) {
            return { bars: [] }
          }
          const spotHistory = await this.fetchHistoryBars(
            fairAlias.spotCode,
            exchange,
            tf,
            rangeFrom,
            toSec,
          ).catch((err) => {
            console.warn(`Fair quarterly history ${fairAlias.spotCode}:`, err)
            return [] as Bar[]
          })
          const fairBars = spotHistory.map((spot) =>
            applyFairQuarterlyBarOffset(
              buildFairQuarterlyBarFromSeries(
                spot.time,
                carry.expirySec,
                carry.rubSeries,
                carry.foreignSeries,
                spot.volume ?? 0,
                fairAlias.invertChartOrder,
              ),
              fairAlias.offset,
            ),
          )
          return {
            bars: fairBars,
            nextTime: fairBars.length === 0 ? earliestBarTimeMs([spotHistory]) : undefined,
          }
        }
        if (legs) {
          // countBack>0: не clamp'ить — иначе CEX/1m не добирает countBack.
          const pageFrom =
            countBack > 0
              ? rangeFrom
              : clampHistoryFromSec(rangeFrom, toSec, tf, COMPOSITE_HISTORY_PAGE_BARS)
          if (legs.some((leg) => isAlorLegCode(leg.code))) {
            await ensureAlorAccessToken().catch((err) => {
              console.warn(`Alor spread warmup ${symbol}:`, err)
            })
          }
          const histories = await Promise.all(
            legs.map((leg) =>
              this.fetchHistoryBars(leg.code, exchange, tf, pageFrom, toSec).catch((err) => {
                console.warn(`Alor history ${leg.code}:`, err)
                return [] as Bar[]
              }),
            ),
          )
          const merged = mergeCompositeHistory(histories, legs, symbol, alorTfToSeconds(tf))
          if (merged.length === 0) {
            // Пустая CEX-нога до листинга → без nextTime (не крутить влево по MOEX).
            console.warn(
              `Alor spread ${symbol}: legs=${histories.map((h) => h.length).join('/')} merged=0 from=${pageFrom}`,
            )
            return { bars: [], nextTime: nextTimeForEmptyCompositeMerge(histories) }
          }
          return { bars: merged }
        }
        // Bybit: multi-page; Binance/Aster/Gate/HL пагинируются внутри fetchHistoryBars.
        const bars = await this.fetchHistoryBars(symbol, exchange, tf, rangeFrom, toSec)
        return { bars }
      }

      let fetchFrom = historyFromSecForCountBack(fromSec, toSec, tf, countBack)
      let loaded = await loadRange(fetchFrom)
      let filtered = selectBarsForTvPeriod(loaded.bars, fromSec, toSec, countBack)
      let reachedHistoryStart = fetchFrom <= 0

      // Календарное окно и clamp CEX часто дают < countBack при живой истории слева.
      for (
        let expand = 0;
        expand < HISTORY_COUNTBACK_EXPAND_LIMIT &&
        countBack > 0 &&
        filtered.length < countBack &&
        !reachedHistoryStart;
        expand += 1
      ) {
        const nextFrom = expandHistoryFromSec(fetchFrom, tf, countBack)
        if (nextFrom >= fetchFrom) {
          reachedHistoryStart = true
          break
        }
        const prevOldest = filtered[0]?.time
        const prevLen = filtered.length
        fetchFrom = nextFrom
        loaded = await loadRange(fetchFrom)
        filtered = selectBarsForTvPeriod(loaded.bars, fromSec, toSec, countBack)
        const oldest = filtered[0]?.time
        const grewLeft =
          filtered.length > prevLen ||
          (oldest != null && (prevOldest == null || oldest < prevOldest))
        if (!grewLeft) {
          reachedHistoryStart = true
          break
        }
        if (fetchFrom <= 0) {
          reachedHistoryStart = true
        }
      }

      if (filtered.length === 0) {
        // nextTime только в ms; без fallback=from — иначе цикл на пустом окне.
        onResult(
          [],
          loaded.nextTime != null ? { noData: true, nextTime: loaded.nextTime } : { noData: true },
        )
        return
      }

      if (effectiveParams.firstDataRequest) {
        const last = filtered[filtered.length - 1]
        this.lastBarTimeMs.set(this.barKey(symbol, resolution), last.time)
      }

      // noData только если слева больше нет баров. Короткий ответ из‑за сессии/clamp
      // нельзя помечать концом истории — TV тогда не вызывает getBars при листании.
      const historyEnded = countBack > 0 && filtered.length < countBack && reachedHistoryStart
      onResult(filtered, { noData: historyEnded })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      onError(message)
    }
  }
}
