import type {
  Bar,
  DatafeedConfiguration,
  DatafeedErrorCallback,
  HistoryCallback,
  IBasicDataFeed,
  IDatafeedQuotesApi,
  LibrarySymbolInfo,
  OnReadyCallback,
  PeriodParams,
  QuoteData,
  QuotesCallback,
  QuotesErrorCallback,
  ResolutionString,
  ResolveCallback,
  SearchSymbolsCallback,
  SubscribeBarsCallback,
} from '@/assets/charting_library'
import {
  aggregateOiHistoryForChartTf,
  fetchOiHistoryBeforeByTicker,
  fetchOiHistoryByTicker,
  fetchOiRecentByTicker,
  getOiServiceToken,
  mergeOiHistoryPoints,
  type OiHistoryPoint,
} from '@/api/oi-service'
import { AlorDatafeed, mapResolutionToAlorTf } from '@/chart/alor-datafeed'
import {
  formatOiChartSymbol,
  OI_COMPARE_SERIES,
  parseOiMetric,
  type OiChartMetric,
  type ParsedOiChartSymbol,
} from '@/chart/oi-symbols'

/** Сессия как у основного Alor-графика — иначе Overlay не стыкуется по времени. */
const MOEX_SESSION = '0700-2350|1000-1900:17'
const MOEX_TIMEZONE = 'Europe/Moscow'

/** Интервал poll последнего OI (один на тикер на все Overlay). */
const OI_POLL_INTERVAL_MS = 5_000

/** Сколько дней OI догружать за один запрос истории влево. */
const OI_HISTORY_CHUNK_DAYS = 30

const SUPPORTED_RESOLUTIONS = [
  '1',
  '5',
  '15',
  '60',
  '240',
  'D',
  'W',
] as ResolutionString[]

/** Кэш абсолютных точек OI по базовому тикеру. */
interface OiHistoryCacheEntry {
  /** Слитая история. */
  points: OiHistoryPoint[]
  /** In-flight загрузка полной истории. */
  loading: Promise<OiHistoryPoint[]> | null
}

/** Подписчик live-баров одной метрики. */
interface OiBarListener {
  /** Метрика Overlay. */
  metric: OiChartMetric
  /** ТФ TradingView. */
  resolution: ResolutionString
  /** Колбэк TV. */
  onTick: SubscribeBarsCallback
}

/** Общий poll FUTOI на базовый тикер. */
interface OiTickerPoll {
  /** timer id. */
  timer: number
  /** listenerGuid → подписка. */
  listeners: Map<string, OiBarListener>
}

/**
 * Datafeed: Alor + синтетические OI titles для Overlay.
 * Δ ОИ → OHLC (close = дельта), Column как Volume.
 */
export class OiAlorDatafeed implements IBasicDataFeed, IDatafeedQuotesApi {
  private readonly alor = new AlorDatafeed()
  private readonly oiCache = new Map<string, OiHistoryCacheEntry>()
  private readonly oiListenerTicker = new Map<string, string>()
  private readonly oiPollByTicker = new Map<string, OiTickerPoll>()
  /** Базовый Alor-тикер текущей вкладки (SI-12.26 …). */
  private baseTicker = 'SI-12.26'

  /** Обновляет базовый тикер для всех OI Overlay. */
  setBaseTicker(ticker: string): void {
    const next = ticker.trim()
    if (next) {
      this.baseTicker = next
    }
  }

  onReady(callback: OnReadyCallback): void {
    this.alor.onReady((config: DatafeedConfiguration) => {
      callback({
        ...config,
        symbols_types: [
          ...(config.symbols_types ?? []),
          { name: 'Открытый интерес', value: 'oi' },
        ],
      })
    })
  }

  searchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResult: SearchSymbolsCallback,
  ): void {
    const q = userInput.trim().toLowerCase()
    if (symbolType === 'oi' || q.includes('ои') || q.includes('oi')) {
      onResult(
        OI_COMPARE_SERIES.filter(
          (item) =>
            !q ||
            item.title.toLowerCase().includes(q) ||
            item.metric.toLowerCase().includes(q),
        ).map((item) => ({
          symbol: item.title,
          full_name: item.title,
          description: item.title,
          exchange: 'OI',
          ticker: item.title,
          type: 'oi',
        })),
      )
      return
    }
    this.alor.searchSymbols(userInput, exchange, symbolType, onResult)
  }

  resolveSymbol(symbolName: string, onResolve: ResolveCallback, onError: DatafeedErrorCallback): void {
    const metric = parseOiMetric(symbolName)
    if (!metric) {
      this.alor.resolveSymbol(symbolName, onResolve, onError)
      return
    }
    if (!getOiServiceToken()) {
      onError('Добавьте AlgoPack API key в Настройках')
      return
    }
    const title = formatOiChartSymbol(metric)
    // name === ticker: иначе TV делает второй resolve по name и ломает Overlay.
    const info: LibrarySymbolInfo = {
      ticker: title,
      name: title,
      description: title,
      type: 'oi',
      session: MOEX_SESSION,
      timezone: MOEX_TIMEZONE,
      exchange: 'OI',
      listed_exchange: 'OI',
      format: 'price',
      pricescale: 1,
      minmov: 1,
      has_intraday: true,
      has_daily: true,
      has_weekly_and_monthly: true,
      intraday_multipliers: ['1', '5', '15', '60', '240'],
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      volume_precision: 0,
      data_status: 'streaming',
      visible_plots_set: 'ohlc',
      has_empty_bars: false,
    }
    setTimeout(() => onResolve(info), 0)
  }

  getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    periodParams: PeriodParams,
    onResult: HistoryCallback,
    onError: DatafeedErrorCallback,
  ): void {
    const oi = this.resolveOiFromSymbolInfo(symbolInfo)
    if (!oi) {
      this.alor.getBars(symbolInfo, resolution, periodParams, onResult, onError)
      return
    }
    void this.fetchOiBars(oi, resolution, periodParams, onResult, onError)
  }

  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    onTick: SubscribeBarsCallback,
    listenerGuid: string,
    onResetCacheNeededCallback: () => void,
  ): void {
    const oi = this.resolveOiFromSymbolInfo(symbolInfo)
    if (!oi) {
      this.alor.subscribeBars(
        symbolInfo,
        resolution,
        onTick,
        listenerGuid,
        onResetCacheNeededCallback,
      )
      return
    }

    if (!getOiServiceToken()) {
      return
    }

    let poll = this.oiPollByTicker.get(oi.ticker)
    if (!poll) {
      poll = { timer: 0, listeners: new Map() }
      this.oiPollByTicker.set(oi.ticker, poll)
      poll.timer = window.setInterval(() => {
        void this.pollOiTicker(oi.ticker)
      }, OI_POLL_INTERVAL_MS)
    }
    poll.listeners.set(listenerGuid, {
      metric: oi.metric,
      resolution,
      onTick,
    })
    this.oiListenerTicker.set(listenerGuid, oi.ticker)
  }

  unsubscribeBars(listenerGuid: string): void {
    const ticker = this.oiListenerTicker.get(listenerGuid)
    if (ticker) {
      this.oiListenerTicker.delete(listenerGuid)
      const poll = this.oiPollByTicker.get(ticker)
      if (poll) {
        poll.listeners.delete(listenerGuid)
        if (poll.listeners.size === 0) {
          window.clearInterval(poll.timer)
          this.oiPollByTicker.delete(ticker)
        }
      }
      return
    }
    this.alor.unsubscribeBars(listenerGuid)
  }

  getQuotes(symbols: string[], onDataCallback: QuotesCallback, onErrorCallback: QuotesErrorCallback): void {
    const oiSymbols: string[] = []
    const rest: string[] = []
    for (const symbol of symbols) {
      if (parseOiMetric(symbol)) {
        oiSymbols.push(symbol)
      } else {
        rest.push(symbol)
      }
    }

    const emitOi = (): QuoteData[] =>
      oiSymbols.map((n) => {
        const metric = parseOiMetric(n)
        const title = metric ? formatOiChartSymbol(metric) : n
        return {
          n,
          s: 'ok' as const,
          v: {
            short_name: title,
            description: title,
            original_name: n,
            exchange: 'OI',
          },
        }
      })

    if (rest.length === 0) {
      onDataCallback(emitOi())
      return
    }

    this.alor.getQuotes(
      rest,
      (data) => {
        onDataCallback([...data, ...emitOi()])
      },
      onErrorCallback,
    )
  }

  subscribeQuotes(
    symbols: string[],
    fastSymbols: string[],
    onRealtimeCallback: QuotesCallback,
    listenerGUID: string,
  ): void {
    const rest = symbols.filter((s) => !parseOiMetric(s))
    const restFast = fastSymbols.filter((s) => !parseOiMetric(s))
    if (rest.length === 0 && restFast.length === 0) {
      return
    }
    this.alor.subscribeQuotes(rest, restFast, onRealtimeCallback, listenerGUID)
  }

  unsubscribeQuotes(listenerGUID: string): void {
    this.alor.unsubscribeQuotes(listenerGUID)
  }

  private resolveOiFromSymbolInfo(symbolInfo: LibrarySymbolInfo): ParsedOiChartSymbol | null {
    const metric =
      parseOiMetric(symbolInfo.ticker || '') || parseOiMetric(symbolInfo.name || '')
    if (!metric) {
      return null
    }
    return { ticker: this.baseTicker, metric }
  }

  private async pollOiTicker(ticker: string): Promise<void> {
    const poll = this.oiPollByTicker.get(ticker)
    if (!poll || poll.listeners.size === 0 || !getOiServiceToken()) {
      return
    }
    try {
      const latest = await fetchOiRecentByTicker(ticker, 2)
      const entry = this.oiCache.get(ticker)
      const merged = mergeOiHistoryPoints(entry?.points ?? [], latest)
      this.oiCache.set(ticker, { points: merged, loading: null })
      for (const listener of poll.listeners.values()) {
        const bars = this.buildOiDeltaBars(merged, listener.metric, listener.resolution)
        const last = bars[bars.length - 1]
        if (last) {
          listener.onTick(last)
        }
      }
    } catch {
      // Poll без шума — история уже на графике.
    }
  }

  private async fetchOiBars(
    oi: ParsedOiChartSymbol,
    resolution: ResolutionString,
    periodParams: PeriodParams,
    onResult: HistoryCallback,
    onError: DatafeedErrorCallback,
  ): Promise<void> {
    try {
      if (!getOiServiceToken()) {
        onError('Добавьте AlgoPack API key в Настройках')
        return
      }

      let points = await this.ensureOiHistory(oi.ticker)
      const fromSec = Math.floor(periodParams.from)
      const earliest = points[0]?.time

      if (earliest != null && fromSec < earliest) {
        const older = await fetchOiHistoryBeforeByTicker(
          oi.ticker,
          earliest,
          Math.max(OI_HISTORY_CHUNK_DAYS, Math.ceil((earliest - fromSec) / 86_400) + 1),
        )
        if (older.length > 0) {
          points = mergeOiHistoryPoints(points, older)
          this.oiCache.set(oi.ticker, { points, loading: null })
        }
      }

      const allBars = this.buildOiDeltaBars(points, oi.metric, resolution)
      // TV: важнее countBack, чем точное попадание в [from, to).
      let bars = allBars.filter((bar) => {
        const t = Math.floor(bar.time / 1000)
        if (periodParams.to > 0 && t >= periodParams.to) {
          return false
        }
        return true
      })

      if (periodParams.countBack > 0 && bars.length > periodParams.countBack) {
        // Оставляем правый хвост до `to`, длиной countBack.
        const right = bars.filter((bar) => {
          if (!(periodParams.to > 0)) {
            return true
          }
          return Math.floor(bar.time / 1000) < periodParams.to
        })
        bars = right.slice(Math.max(0, right.length - periodParams.countBack))
      } else if (fromSec > 0) {
        const inRange = bars.filter((bar) => Math.floor(bar.time / 1000) >= fromSec)
        // Если в [from,to) мало — всё равно отдаём хвост countBack из allBars.
        if (inRange.length >= Math.min(2, periodParams.countBack || 2)) {
          bars = inRange
        } else if (periodParams.countBack > 0) {
          bars = allBars
            .filter((bar) => !(periodParams.to > 0) || Math.floor(bar.time / 1000) < periodParams.to)
            .slice(Math.max(0, allBars.length - periodParams.countBack))
        }
      }

      if (bars.length === 0) {
        const oldest = points[0]?.time
        const noMore = oldest == null || oldest >= fromSec
        onResult([], { noData: noMore })
        return
      }

      onResult(bars, { noData: false })
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      onError(message || 'Не удалось загрузить OI')
    }
  }

  private async ensureOiHistory(ticker: string): Promise<OiHistoryPoint[]> {
    const existing = this.oiCache.get(ticker)
    if (existing?.points.length) {
      return existing.points
    }
    if (existing?.loading) {
      return existing.loading
    }
    const loading = fetchOiHistoryByTicker(ticker)
      .then((points) => {
        this.oiCache.set(ticker, { points, loading: null })
        return points
      })
      .catch((err: unknown) => {
        this.oiCache.delete(ticker)
        throw err
      })
    this.oiCache.set(ticker, { points: [], loading })
    return loading
  }

  private buildOiDeltaBars(
    points: readonly OiHistoryPoint[],
    metric: OiChartMetric,
    resolution: ResolutionString,
  ): Bar[] {
    const alorTf = mapResolutionToAlorTf(resolution)
    const aggregated = aggregateOiHistoryForChartTf(points, alorTf)
    const out: Bar[] = []
    for (let i = 1; i < aggregated.length; i += 1) {
      const prev = pickOiMetric(aggregated[i - 1]!, metric)
      const curr = pickOiMetric(aggregated[i]!, metric)
      const delta = curr - prev
      // open=0, close=Δ → Column up/down по знаку (как LWC Histogram).
      out.push({
        time: aggregated[i]!.time * 1000,
        open: 0,
        high: Math.max(0, delta),
        low: Math.min(0, delta),
        close: delta,
      })
    }
    return out
  }
}

function pickOiMetric(point: OiHistoryPoint, metric: OiChartMetric): number {
  switch (metric) {
    case 'fizLong':
      return point.fizLong
    case 'fizShort':
      return point.fizShort
    case 'yurLong':
      return point.yurLong
    case 'yurShort':
      return point.yurShort
    default:
      return point.value
  }
}
