// @ts-nocheck
import { catchError, firstValueFrom, of, take, timeout } from 'rxjs';
import type { ResolutionString } from '../../assets/charting_library';
import { normalizeChartHistoryPayload } from '../../api/common/chart-history-merge';
import type { DataService } from '../../api/common/data.service';
import { fetchPublicTradeCountInWindow } from './scalping-window-trade-count';

/** Число свечей NATR/оборота, как в MetaScalp (среднее / сумма за 10 последних баров ТФ). */
export const SCALPING_NATR_PERIOD = 10;

/** TTL кэша окна свечей, мс. */
export const SCALPING_NATR_CACHE_TTL_MS = 60_000;

/** Параллельных запросов свечей. */
export const SCALPING_NATR_CONCURRENCY = 6;

/** Лимит тикеров без активного фильтра NATR/оборота (чтобы не долбить REST). */
export const SCALPING_NATR_FETCH_MAX_IDLE = 120;

/** Лимит тикеров при включённом фильтре NATR или оборота. */
export const SCALPING_NATR_FETCH_MAX_FILTER = 400;

/**
 * Биржи без NATR/оборота окна через REST-свечи (ни direct, ни наш бэкенд).
 * Hotcoin: публичные candles дорогие и с пагинацией — на /scalping это шторм запросов.
 */
export const SCALPING_NATR_REST_SKIP_EXCHANGES = new Set<string>(['hotcoin']);

/**
 * True, если для биржи не считаем NATR через REST klines.
 */
export function shouldSkipScalpingNatrRest(exchange: string): boolean {
  return SCALPING_NATR_REST_SKIP_EXCHANGES.has(exchange.trim().toLowerCase());
}

/** Таймаут одного запроса свечей, мс. */
export const SCALPING_NATR_REQUEST_TIMEOUT_MS = 12_000;

/** Таймфрейм NATR в UI. */
export type ScalpingNatrTimeframe = '1m' | '5m' | '15m' | '1h';

/** Конфиг таймфрейма NATR. */
export interface ScalpingNatrTimeframeConfig {
  /** Значение в настройках */
  id: ScalpingNatrTimeframe;
  /** Подпись */
  label: string;
  /** Resolution для DataService */
  resolution: string;
  /** Длительность свечи, сек */
  seconds: number;
}

/** Свеча для расчёта NATR, оборота и числа сделок. */
export interface ScalpingNatrCandle {
  /** Unix time (сек) */
  time: number;
  /** High */
  high: number;
  /** Low */
  low: number;
  /** Close */
  close: number;
  /** Объём в базе (если нет quoteVolume) */
  volume?: number;
  /** Оборот в котируемой (USDT), если биржа отдала */
  quoteVolume?: number;
  /** Число сделок на свече (если биржа отдала в klines) */
  tradeCount?: number;
}

/** Метрики окна из тех же 10 свечей ТФ. */
export interface ScalpingCandleWindowMetrics {
  /** NATR % */
  natrPercent?: number;
  /** Суммарный оборот за 10 свечей, USDT */
  turnoverUsdt?: number;
  /** Суммарное число сделок за 10 свечей (или recent trades за то же окно) */
  tradeCount?: number;
  /**
   * true, если REST recent-trades упёрся в лимит биржи (например 100 у KuCoin Spot)
   * и все сделки ещё в окне — реальное число больше `tradeCount`.
   */
  tradeCountCapped?: boolean;
}

/** Доступные ТФ фильтра NATR. */
export const SCALPING_NATR_TIMEFRAMES: readonly ScalpingNatrTimeframeConfig[] = [
  { id: '1m', label: '1m', resolution: '1', seconds: 60 },
  { id: '5m', label: '5m', resolution: '5', seconds: 300 },
  { id: '15m', label: '15m', resolution: '15', seconds: 900 },
  { id: '1h', label: '1h', resolution: '60', seconds: 3600 },
];

const VALID_NATR_TFS = new Set<string>(SCALPING_NATR_TIMEFRAMES.map((item) => item.id));

interface ScalpingNatrCacheEntry {
  /** Метрики окна или null при ошибке загрузки */
  value: ScalpingCandleWindowMetrics | null;
  /** Unix ms записи */
  at: number;
}

const natrCache = new Map<string, ScalpingNatrCacheEntry>();

/**
 * Возвращает конфиг ТФ NATR; неизвестное значение → 1m.
 */
export function getScalpingNatrTimeframe(raw: string): ScalpingNatrTimeframeConfig {
  const found = SCALPING_NATR_TIMEFRAMES.find((item) => item.id === raw);
  return found ?? SCALPING_NATR_TIMEFRAMES[0];
}

/**
 * Проверяет, что строка — допустимый ТФ NATR.
 */
export function isScalpingNatrTimeframe(raw: unknown): raw is ScalpingNatrTimeframe {
  return typeof raw === 'string' && VALID_NATR_TFS.has(raw);
}

/**
 * True Range одной свечи относительно close предыдущей.
 */
export function computeTrueRange(high: number, low: number, prevClose: number): number {
  const hl = high - low;
  const hc = Math.abs(high - prevClose);
  const lc = Math.abs(low - prevClose);
  return Math.max(hl, hc, lc);
}

/**
 * NATR % как в MetaScalp: среднее TR за `period` свечей / last close × 100.
 * Нужно минимум period+1 свечей (для TR первой из окна нужен prev close).
 */
export function computeNatrPercent(candles: ScalpingNatrCandle[], period: number = SCALPING_NATR_PERIOD): number | undefined {
  if (period < 1 || candles.length < period + 1) return undefined;
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const window = sorted.slice(-(period + 1));
  const trs: number[] = [];
  for (let i = 1; i < window.length; i += 1) {
    const candle = window[i];
    const prev = window[i - 1];
    if (!(candle.high > 0 && candle.low > 0 && candle.close > 0 && prev.close > 0)) {
      return undefined;
    }
    const tr = computeTrueRange(candle.high, candle.low, prev.close);
    if (!Number.isFinite(tr) || tr < 0) return undefined;
    trs.push(tr);
  }
  if (trs.length < period) return undefined;
  const lastClose = window[window.length - 1].close;
  if (!(lastClose > 0)) return undefined;
  const atr = trs.reduce((sum, value) => sum + value, 0) / trs.length;
  return (atr / lastClose) * 100;
}

/**
 * Оборот одной свечи в USDT: quoteVolume, иначе volume × close.
 */
export function candleTurnoverUsdt(candle: ScalpingNatrCandle): number {
  if (candle.quoteVolume != null && Number.isFinite(candle.quoteVolume) && candle.quoteVolume >= 0) {
    return candle.quoteVolume;
  }
  const volume = candle.volume ?? 0;
  if (Number.isFinite(volume) && volume >= 0 && candle.close > 0) {
    return volume * candle.close;
  }
  return 0;
}

/**
 * Суммарный оборот $ за последние `period` свечей того же окна, что NATR.
 */
export function computeWindowTurnoverUsdt(candles: ScalpingNatrCandle[], period: number = SCALPING_NATR_PERIOD): number | undefined {
  if (period < 1 || candles.length < period) return undefined;
  const window = [...candles].sort((a, b) => a.time - b.time).slice(-period);
  if (window.length < period) return undefined;
  const sum = window.reduce((acc, candle) => acc + candleTurnoverUsdt(candle), 0);
  return Number.isFinite(sum) && sum >= 0 ? sum : undefined;
}

/**
 * Сумма tradeCount за последние `period` свечей. Нужны tradeCount на каждой свече окна.
 */
export function computeWindowTradeCount(candles: ScalpingNatrCandle[], period: number = SCALPING_NATR_PERIOD): number | undefined {
  if (period < 1 || candles.length < period) return undefined;
  const window = [...candles].sort((a, b) => a.time - b.time).slice(-period);
  if (window.length < period) return undefined;
  let sum = 0;
  for (const candle of window) {
    if (candle.tradeCount == null || !Number.isFinite(candle.tradeCount) || candle.tradeCount < 0) {
      return undefined;
    }
    sum += candle.tradeCount;
  }
  return sum;
}

/**
 * Собирает NATR, оборот и сделки из одного набора свечей.
 */
export function computeCandleWindowMetrics(
  candles: ScalpingNatrCandle[],
  period: number = SCALPING_NATR_PERIOD,
): ScalpingCandleWindowMetrics {
  const natrPercent = computeNatrPercent(candles, period);
  const turnoverUsdt = computeWindowTurnoverUsdt(candles, period);
  const tradeCount = computeWindowTradeCount(candles, period);
  return {
    ...(natrPercent != null && { natrPercent }),
    ...(turnoverUsdt != null && { turnoverUsdt }),
    ...(tradeCount != null && { tradeCount }),
  };
}

/**
 * Ключ кэша окна свечей.
 */
export function scalpingNatrCacheKey(exchange: string, market: string, symbol: string, tf: ScalpingNatrTimeframe): string {
  return `${exchange}|${market}|${symbol}|${tf}`;
}

/**
 * Читает метрики окна из кэша: объект — значение, null — недавний промах, undefined — нет/истекло.
 */
export function getCachedScalpingNatr(
  key: string,
  nowMs: number,
  ttlMs: number = SCALPING_NATR_CACHE_TTL_MS,
): ScalpingCandleWindowMetrics | null | undefined {
  const entry = natrCache.get(key);
  if (!entry) return undefined;
  if (nowMs - entry.at > ttlMs) {
    natrCache.delete(key);
    return undefined;
  }
  return entry.value;
}

/**
 * Пишет метрики окна в кэш.
 */
export function setCachedScalpingNatr(key: string, value: ScalpingCandleWindowMetrics | null, nowMs: number): void {
  natrCache.set(key, { value, at: nowMs });
}

/**
 * Строка проходит фильтр min/max. Если порог задан, а значения нет — строка отсекается.
 */
export function rowMatchesMinMaxFilter(value: number | undefined, min: number | null, max: number | null): boolean {
  if (min == null && max == null) return true;
  if (value == null || !Number.isFinite(value)) return false;
  if (min != null && value < min) return false;
  if (max != null && value > max) return false;
  return true;
}

/**
 * Фильтр числа сделок за окно.
 * При `capped` значение — нижняя оценка: min всегда проходит, max — только если оценка уже выше порога.
 */
export function rowMatchesTradeCountFilter(
  value: number | undefined,
  capped: boolean | undefined,
  min: number | null,
  max: number | null,
): boolean {
  if (min == null && max == null) return true;
  if (value == null || !Number.isFinite(value)) return false;
  if (min != null && value < min && !capped) return false;
  if (max != null && value > max) return false;
  return true;
}

/**
 * Строка проходит фильтр NATR min/max.
 */
export function rowMatchesNatrFilter(natrPercent: number | undefined, min: number | null, max: number | null): boolean {
  return rowMatchesMinMaxFilter(natrPercent, min, max);
}

/**
 * Пул промисов с ограничением параллелизма.
 */
export async function runScalpingNatrPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  const runWorker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      if (signal.aborted) return;
      const index = nextIndex;
      nextIndex += 1;
      await worker(items[index]);
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
}

function readFiniteNumber(raw: unknown): number | undefined {
  const n = typeof raw === 'string' ? Number.parseFloat(raw) : Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Опции догрузки числа сделок (когда в klines нет tradeCount).
 */
export interface FetchScalpingCandleWindowOptions {
  /** Биржа скринера */
  exchange?: string;
  /** Рынок */
  market?: string;
  /** Символ таблицы */
  symbol?: string;
}

/**
 * Грузит свечи и считает NATR %, оборот $ и число сделок за окно.
 */
export async function fetchScalpingCandleWindowMetrics(
  dataService: DataService,
  chartTicker: string,
  tf: ScalpingNatrTimeframeConfig,
  nowSec: number,
  options?: FetchScalpingCandleWindowOptions,
): Promise<ScalpingCandleWindowMetrics | undefined> {
  const countBack = SCALPING_NATR_PERIOD + 3;
  const from = Math.max(0, nowSec - tf.seconds * countBack);
  const result = await firstValueFrom(
    dataService
      .getChartData(chartTicker, tf.resolution as ResolutionString, {
        from,
        to: nowSec,
        firstDataRequest: true,
        countBack,
      })
      .pipe(
        take(1),
        timeout({ first: SCALPING_NATR_REQUEST_TIMEOUT_MS }),
        catchError(() => of({ history: [] })),
      ),
  );
  const history = normalizeChartHistoryPayload(result)
    .filter(
      (candle) =>
        Number.isFinite(candle.time) &&
        Number.isFinite(candle.high) &&
        Number.isFinite(candle.low) &&
        Number.isFinite(candle.close) &&
        candle.close > 0,
    )
    .map((candle) => {
      const rec = candle as unknown as Record<string, unknown>;
      const quoteVolume = readFiniteNumber(rec.quoteVolume ?? rec.quote_volume ?? rec.amount ?? rec.q);
      const volume = readFiniteNumber(rec.volume ?? rec.v ?? rec.vol);
      const tradeCount = readFiniteNumber(rec.tradeCount ?? rec.numberOfTrades ?? rec.trades ?? rec.n ?? rec.count ?? rec.trade_count);
      return {
        time: candle.time,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        ...(volume != null && volume >= 0 && { volume }),
        ...(quoteVolume != null && quoteVolume >= 0 && { quoteVolume }),
        ...(tradeCount != null && tradeCount >= 0 && { tradeCount: Math.round(tradeCount) }),
      };
    })
    .sort((a, b) => a.time - b.time);
  const metrics = computeCandleWindowMetrics(history);

  let tradeCount = metrics.tradeCount;
  let tradeCountCapped = false;
  if (tradeCount == null && options?.exchange && options.symbol) {
    const windowFromSec = Math.max(0, nowSec - tf.seconds * SCALPING_NATR_PERIOD);
    const restCount = await fetchPublicTradeCountInWindow({
      exchange: options.exchange,
      market: options.market ?? 'futures',
      symbol: options.symbol,
      fromSec: windowFromSec,
      toSec: nowSec,
    });
    if (restCount != null) {
      tradeCount = restCount.count;
      tradeCountCapped = restCount.capped;
    }
  }

  const out: ScalpingCandleWindowMetrics = {
    ...metrics,
    ...(tradeCount != null && Number.isFinite(tradeCount) && tradeCount >= 0 && { tradeCount }),
    ...(tradeCountCapped && { tradeCountCapped: true }),
  };
  if (out.natrPercent == null && out.turnoverUsdt == null && out.tradeCount == null) return undefined;
  return out;
}

/**
 * Формат ячейки NATR %.
 */
export function formatNatrPercentCell(natrPercent: number | undefined, loading: boolean): string {
  if (natrPercent != null && Number.isFinite(natrPercent)) {
    return `${natrPercent.toFixed(2)}%`;
  }
  return loading ? '…' : '—';
}

/**
 * Формат ячейки числа сделок за окно.
 */
export function formatWindowTradeCountCell(tradeCount: number | undefined, loading: boolean, _capped = false): string {
  if (tradeCount != null && Number.isFinite(tradeCount) && tradeCount >= 0) {
    if (tradeCount >= 1e6) return `${(tradeCount / 1e6).toFixed(2)}M`;
    if (tradeCount >= 1e3) return `${(tradeCount / 1e3).toFixed(1)}K`;
    return `${Math.round(tradeCount)}`;
  }
  return loading ? '…' : '—';
}
