import { useEffect, useState } from 'react'
import type { Subscription } from 'rxjs'
import type { Orderbook } from 'alor-api'
import {
  subscribeAlorAlltrades,
  subscribeAlorOrderbook,
} from '@/ClusterChart/cluster-chart-alor-data'
import {
  MoexIcebergDetector,
  type MoexIcebergOrderbookLevel,
} from '@/ClusterChart/deps/ScalpingMoex/detection/moex-iceberg-detection'
import {
  MoexTapeIceTracker,
  moexTapeIceMinVolume,
  usesMoexTapeIceDetection,
} from '@/ClusterChart/deps/ScalpingMoex/detection/moex-tape-ice-detection'
import {
  getMoexDetectionTickerSettings,
  loadMoexDetectionSettingsMap,
} from '@/ClusterChart/deps/ScalpingMoex/moex-detection-settings'
import {
  mapAlorBookToIcebergLevels,
  MOEX_SCALPING_ORDERBOOK_DEPTH,
} from '@/ClusterChart/deps/ScalpingMoex/moex-orderbook-ice-map'
import type { ClusterChartTrade } from '@/ClusterChart/cluster-chart-types'

/** Минимальный тип detection для исторического ice (replay не используем). */
interface ReplayStoredDetection {
  kind: string
  price: number
  volume: number
  side?: string
}

/** Уровень айсберга для подсветки кластеров (цена + пиковый объём). */
export interface ClusterChartIcebergLevel {
  /** Цена */
  price: number;
  /** Пиковый / Σ объём эпизода (лоты); для market-ice = удар + айс */
  volume: number;
  /**
   * Resting-сторона: ask = шортовый айс, bid = лонговый.
   * Нет стороны — только голубая заливка без цветного border.
   */
  side?: 'bid' | 'ask';
  /** Источник: вставка → тултип «Вставка» */
  source?: 'insertion' | 'market' | 'tape' | 'book';
  /** Объём удара (прострел) перед continuation-айсом, лоты */
  sweepVolume?: number;
  /** Мин. цена прострела */
  sweepMinPrice?: number;
  /** Макс. цена прострела */
  sweepMaxPrice?: number;
  /** Начало эпизода, ms (tape: старт накопления; market-ice: прострел→айс); без окна — весь день */
  fromMs?: number;
  /** Конец эпизода, ms */
  toMs?: number;
}

/** Маркер подсветки ячейки (цена + сторона для обводки). */
export interface ClusterChartIcebergMark {
  /** Цена */
  price: number;
  /** Resting-сторона для border */
  side?: 'bid' | 'ask';
  /** Источник: вставка → тултип «Вставка» */
  source?: 'insertion' | 'market' | 'tape' | 'book';
  /** Σ реализованного на айс (удар + добор), лоты */
  volume?: number;
  /** Объём удара (прострел), лоты */
  sweepVolume?: number;
  /** Мин. цена прострела */
  sweepMinPrice?: number;
  /** Макс. цена прострела */
  sweepMaxPrice?: number;
  /** Начало эпизода, ms */
  fromMs?: number;
  /** Конец эпизода, ms */
  toMs?: number;
}

/**
 * Нормализует цену айсберга для sticky-набора.
 */
function icePriceKey(price: number): string {
  if (!(Number.isFinite(price) && price > 0)) return '';
  return price.toFixed(10);
}

/**
 * Ключ sticky: сторона|цена (bid и ask на одной цене — разные уровни).
 */
function iceStickyKey(price: number, side?: 'bid' | 'ask'): string {
  const pk = icePriceKey(price);
  if (!pk) return '';
  return side ? `${side}|${pk}` : pk;
}

/**
 * Пишет/обновляет sticky-уровень (макс. объём на цене[/стороне]).
 */
function upsertStickyIcebergLevel(
  sticky: Map<string, ClusterChartIcebergLevel>,
  price: number,
  volume: number,
  side?: 'bid' | 'ask',
): void {
  const key = iceStickyKey(price, side);
  if (!key || !(volume > 0)) return;
  const prev = sticky.get(key);
  if (!prev || volume > prev.volume) {
    sticky.set(key, { price, volume, ...(side ? { side } : {}) });
  }
}

/**
 * Уровни айсбергов с фильтром по мин. объёму (пусто / 0 — без доп. фильтра).
 */
export function filterClusterChartIcebergLevels(
  levels: readonly ClusterChartIcebergLevel[],
  minVolume: number,
): ClusterChartIcebergLevel[] {
  const floor = Number.isFinite(minVolume) && minVolume > 0 ? minVolume : 0;
  const out: ClusterChartIcebergLevel[] = [];
  for (const level of levels) {
    if (!(level.price > 0)) continue;
    if (floor > 0 && !(level.volume >= floor)) continue;
    out.push(level);
  }
  return out;
}

/**
 * Цены айсбергов с фильтром по мин. объёму (пусто / 0 — без доп. фильтра).
 */
export function filterClusterChartIcebergPrices(
  levels: readonly ClusterChartIcebergLevel[],
  minVolume: number,
): number[] {
  return filterClusterChartIcebergLevels(levels, minVolume).map((level) => level.price);
}

/**
 * Уровни → маркеры подсветки.
 * Эпизоды с from/to не схлопываем по цене (разные окна времени).
 * Без окна — sticky по цене (больший volume).
 */
export function mapClusterChartIcebergLevelsToMarks(
  levels: readonly ClusterChartIcebergLevel[],
): ClusterChartIcebergMark[] {
  const byPrice = new Map<string, ClusterChartIcebergLevel>();
  const timed: ClusterChartIcebergLevel[] = [];
  for (const level of levels) {
    if (!(level.price > 0)) continue;
    const hasWindow =
      level.fromMs != null &&
      level.fromMs > 0 &&
      level.toMs != null &&
      level.toMs > 0;
    if (hasWindow) {
      timed.push(level);
      continue;
    }
    const key = icePriceKey(level.price);
    if (!key) continue;
    const prev = byPrice.get(key);
    if (!prev || level.volume > prev.volume) byPrice.set(key, level);
  }
  const toMark = (level: ClusterChartIcebergLevel): ClusterChartIcebergMark => ({
    price: level.price,
    ...(level.side ? { side: level.side } : {}),
    ...(level.source ? { source: level.source } : {}),
    ...(level.volume > 0 ? { volume: level.volume } : {}),
    ...(level.sweepVolume != null && level.sweepVolume > 0
      ? { sweepVolume: level.sweepVolume }
      : {}),
    ...(level.sweepMinPrice != null && level.sweepMinPrice > 0
      ? { sweepMinPrice: level.sweepMinPrice }
      : {}),
    ...(level.sweepMaxPrice != null && level.sweepMaxPrice > 0
      ? { sweepMaxPrice: level.sweepMaxPrice }
      : {}),
    ...(level.fromMs != null && level.fromMs > 0 ? { fromMs: level.fromMs } : {}),
    ...(level.toMs != null && level.toMs > 0 ? { toMs: level.toMs } : {}),
  });
  return [...Array.from(byPrice.values()).map(toMark), ...timed.map(toMark)];
}

/**
 * Уровни айсбергов из CH (`kind=ice`) — max volume на цене.
 */
export function collectClusterChartIcebergLevelsFromDetections(
  rows: readonly ReplayStoredDetection[],
): ClusterChartIcebergLevel[] {
  const sticky = new Map<string, ClusterChartIcebergLevel>();
  for (const row of rows) {
    if (row.kind !== 'ice') continue;
    const side = row.side === 'ask' || row.side === 'bid' ? row.side : undefined;
    upsertStickyIcebergLevel(sticky, row.price, row.volume, side);
  }
  return Array.from(sticky.values());
}

/**
 * @deprecated Используй {@link collectClusterChartIcebergLevelsFromDetections} + фильтр.
 */
export function collectClusterChartIcebergPricesFromDetections(
  rows: readonly ReplayStoredDetection[],
): number[] {
  return filterClusterChartIcebergPrices(collectClusterChartIcebergLevelsFromDetections(rows), 0);
}

/**
 * Конец эпизода tape-ice: проеденный — момент пробоя;
 * стоящий айс держится до последней сделки, даже если цена ушла выше/ниже уровня.
 */
function resolveTapeIceEpisodeToMs(
  level: { finishedAtMs?: number; updatedAtMs: number; appearedAtMs: number },
  lastTradeMs: number,
): number {
  if (level.finishedAtMs != null && level.finishedAtMs > 0) return level.finishedAtMs;
  const updated = level.updatedAtMs > 0 ? level.updatedAtMs : level.appearedAtMs;
  return lastTradeMs > updated ? lastTradeMs : updated;
}

/**
 * Уровни дня из tape-ice трекера.
 */
function mapTapeIceDayLevels(
  tracker: MoexTapeIceTracker,
  lastTradeMs: number,
): ClusterChartIcebergLevel[] {
  const out: ClusterChartIcebergLevel[] = [];
  for (const level of tracker.getDayLevels()) {
    if (!(level.price > 0) || !(level.volume > 0)) continue;
    const fromMs = level.appearedAtMs > 0 ? level.appearedAtMs : 0;
    const endRaw = resolveTapeIceEpisodeToMs(level, lastTradeMs);
    const toMs = fromMs > 0 ? Math.max(fromMs, endRaw) : endRaw;
    out.push({
      price: level.price,
      volume: level.volume,
      side: level.side,
      source: 'tape',
      ...(fromMs > 0 ? { fromMs } : {}),
      ...(toMs > 0 ? { toMs } : {}),
    });
  }
  return out;
}

/**
 * Одна и та же сделка для append-only буфера.
 */
function sameTapeIceTrade(a: ClusterChartTrade, b: ClusterChartTrade): boolean {
  if (a.id != null && a.id !== '' && b.id != null && b.id !== '') return a.id === b.id;
  return a.timeMs === b.timeMs && a.price === b.price && a.qty === b.qty && a.side === b.side;
}

/**
 * Новый буфер — продолжение старого в хвост.
 */
function isAppendOnlyTapeIceTrades(
  prev: readonly ClusterChartTrade[],
  next: readonly ClusterChartTrade[],
): boolean {
  if (!prev.length || next.length < prev.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (!sameTapeIceTrade(prev[i]!, next[i]!)) return false;
  }
  let lastMs = prev[prev.length - 1]?.timeMs ?? 0;
  for (let i = prev.length; i < next.length; i += 1) {
    if (next[i]!.timeMs < lastMs) return false;
    lastMs = next[i]!.timeMs;
  }
  return true;
}

/**
 * Инкрементальный tape-ice: live догоняет только новые сделки.
 */
export class ClusterChartTapeIceSession {
  private tracker = new MoexTapeIceTracker();
  private symbol = '';
  private synced: readonly ClusterChartTrade[] = [];
  /** Время последней сделки в трекере, ms */
  private lastTradeMs = 0;

  /**
   * Сбрасывает день / смену тикера.
   */
  reset(): void {
    this.tracker = new MoexTapeIceTracker();
    this.symbol = '';
    this.synced = [];
    this.lastTradeMs = 0;
  }

  /**
   * Синхронизирует буфер: append в live, иначе полный replay.
   */
  sync(symbol: string, trades: readonly ClusterChartTrade[]): void {
    if (!usesMoexTapeIceDetection(symbol) || !trades.length) {
      this.reset();
      return;
    }
    if (this.symbol === symbol && trades === this.synced) return;
    if (this.symbol === symbol && isAppendOnlyTapeIceTrades(this.synced, trades)) {
      for (let i = this.synced.length; i < trades.length; i += 1) {
        this.pushTrade(trades[i]!);
      }
      this.synced = trades;
      return;
    }
    this.tracker = new MoexTapeIceTracker(moexTapeIceMinVolume(symbol));
    this.symbol = symbol;
    this.lastTradeMs = 0;
    const sorted = trades.slice().sort((a, b) => a.timeMs - b.timeMs);
    for (const trade of sorted) {
      this.pushTrade(trade);
    }
    this.synced = trades;
  }

  /**
   * Эпизоды дня после sync.
   */
  levels(): ClusterChartIcebergLevel[] {
    return mapTapeIceDayLevels(this.tracker, this.lastTradeMs);
  }

  /**
   * Кладёт одну сделку в трекер.
   */
  private pushTrade(trade: ClusterChartTrade): void {
    if (!(trade.timeMs > 0) || !(trade.price > 0) || !(trade.qty > 0)) return;
    if (trade.timeMs > this.lastTradeMs) this.lastTradeMs = trade.timeMs;
    this.tracker.onTrade({
      time: trade.timeMs,
      price: trade.price,
      volume: trade.qty,
      side: trade.side === 'sell' ? 'sell' : 'buy',
    });
  }
}

/**
 * Эпизоды tape-ice по сделкам дня (CNYRUB_TOM / CNY-*.** и др.).
 * Каждый проеденный айс — отдельный уровень с from/to (appeared→finished);
 * повтор на той же цене после проедания не схлопывается.
 */
export function collectClusterChartTapeIcebergLevels(
  symbol: string,
  trades: readonly ClusterChartTrade[],
): ClusterChartIcebergLevel[] {
  const session = new ClusterChartTapeIceSession();
  session.sync(symbol, trades);
  return session.levels();
}

/**
 * @deprecated Используй {@link collectClusterChartTapeIcebergLevels} + фильтр.
 */
export function collectClusterChartTapeIcebergPrices(
  symbol: string,
  trades: readonly ClusterChartTrade[],
): number[] {
  return filterClusterChartIcebergPrices(collectClusterChartTapeIcebergLevels(symbol, trades), 0);
}

/**
 * Live-детект айсбергов для кластерного графика (та же логика, что стакан).
 * Только активные уровни: проеденные снимаем (не sticky на весь день).
 */
export function useClusterChartIcebergLevels(opts: {
  /** Тикер MOEX */
  symbol: string
  /** Включена ли подсветка */
  enabled: boolean
}): readonly ClusterChartIcebergLevel[] {
  const { symbol, enabled } = opts
  const [levels, setLevels] = useState<readonly ClusterChartIcebergLevel[]>([])

  useEffect(() => {
    setLevels([])
  }, [symbol])

  useEffect(() => {
    if (!enabled || !symbol.trim()) {
      setLevels([])
      return
    }

    const tapeMode = usesMoexTapeIceDetection(symbol)
    const settings = getMoexDetectionTickerSettings(loadMoexDetectionSettingsMap(), symbol)
    const detector = tapeMode
      ? null
      : new MoexIcebergDetector({ minVisibleVolume: settings.icebergMinVisible })
    const tapeTracker = tapeMode ? new MoexTapeIceTracker(moexTapeIceMinVolume(symbol)) : null
    const subscriptions: Subscription[] = []
    let raf = 0
    let disposed = false

    const publish = () => {
      if (disposed) return
      /** Снимок только текущих кандидатов — без вечного sticky после проедания. */
      const next = new Map<string, ClusterChartIcebergLevel>()
      if (tapeMode) {
        for (const level of tapeTracker?.getActiveLevels() ?? []) {
          upsertStickyIcebergLevel(next, level.price, level.volume, level.side)
        }
      } else {
        for (const candidate of detector?.getCandidates(Date.now()) ?? []) {
          const volume =
            candidate.estimatedFullVolume > 0
              ? candidate.estimatedFullVolume
              : candidate.clusterVolume > 0
                ? candidate.clusterVolume
                : candidate.peakVisibleVolume
          const side =
            candidate.side === 'ask' || candidate.side === 'bid' ? candidate.side : undefined
          upsertStickyIcebergLevel(next, candidate.price, volume, side)
        }
      }
      setLevels(Array.from(next.values()))
    }

    const schedulePublish = () => {
      if (raf) return
      raf = window.requestAnimationFrame(() => {
        raf = 0
        publish()
      })
    }

    subscriptions.push(
      subscribeAlorAlltrades(symbol).subscribe({
        next: (trade) => {
          if (trade.existing === true && !tapeMode) return
          const side = trade.side === 'sell' ? 'sell' : 'buy'
          if (tapeMode) {
            const changed = tapeTracker!.onTrade({
              time: trade.timestamp,
              price: trade.price,
              volume: trade.qty,
              side,
            })
            if (changed) schedulePublish()
            return
          }
          detector!.onTrades(
            [
              {
                time: trade.timestamp,
                price: trade.price,
                volume: trade.qty,
                side,
              },
            ],
            Date.now(),
          )
          schedulePublish()
        },
      }),
    )

    if (!tapeMode) {
      subscriptions.push(
        subscribeAlorOrderbook(symbol, MOEX_SCALPING_ORDERBOOK_DEPTH).subscribe({
          next: (book: Orderbook) => {
            const bookLevels: MoexIcebergOrderbookLevel[] = mapAlorBookToIcebergLevels(book)
            detector!.onOrderbook(bookLevels, Date.now())
            schedulePublish()
          },
        }),
      )
    }

    const timer = window.setInterval(() => {
      publish()
    }, 1_000)

    publish()

    return () => {
      disposed = true
      window.clearInterval(timer)
      if (raf) window.cancelAnimationFrame(raf)
      for (const sub of subscriptions) sub.unsubscribe()
      detector?.reset()
      tapeTracker?.reset()
    }
  }, [enabled, symbol])

  return enabled ? levels : []
}

/**
 * Live-цены айсбергов с фильтром по объёму (удобная обёртка).
 */
export function useClusterChartIcebergPrices(opts: {
  /** Тикер MOEX */
  symbol: string
  /** Включена ли подсветка */
  enabled: boolean
  /** Мин. объём для отображения (0 — без доп. фильтра) */
  minVolume?: number
}): readonly number[] {
  const { minVolume = 0, ...rest } = opts
  const levels = useClusterChartIcebergLevels(rest)
  if (!rest.enabled) return []
  return filterClusterChartIcebergPrices(levels, minVolume)
}
