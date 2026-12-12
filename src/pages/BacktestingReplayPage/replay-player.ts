// @ts-nocheck
import {
  mergeScalpingOrderbookTradeClusters,
  SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS,
} from '../Scalping/scalping-orderbook-draw';
import type {
  ScalpingOrderbookBook,
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
} from '../Scalping/scalping-orderbook-types';
import { normalizeScalpingOrderbookTicksAggregateMs } from '../Scalping/scalping-orderbook-settings';
import { mergeReplayTimelineAsc, type ReplayTimelineEvent } from './replay-api';
import { mapReplayOrderbookToScalping, mapReplayTradeToScalping, replayEventTimeMs } from './replay-map';

/** Макс. пауза без событий (event-time): дальше playhead прыгает к следующему событию. */
const MAX_IDLE_GAP_MS = 10_000;

/**
 * Интервал checkpoint для seek назад: префикс заморожен, догон только хвоста.
 * −1 мин почти всегда попадает в последний checkpoint.
 */
export const REPLAY_SEEK_CHECKPOINT_INTERVAL_MS = 5 * 60 * 1000;

/** Сколько checkpoint держим (покрытие ≈ interval × max назад без полного rebuild). */
const REPLAY_SEEK_CHECKPOINT_MAX = 4;

/** Снимок состояния для дешёвого seek назад. */
interface ReplaySeekCheckpoint {
  /** Playhead на момент снимка */
  playheadMs: number;
  /** nextIndex после применения событий ≤ playhead */
  nextIndex: number;
  /** Число сделок в this.trades */
  tradeCount: number;
  /** Стакан (ссылка; дальше book только заменяется, не мутируется) */
  book: ScalpingOrderbookBook | null;
  /** Копия массива кластеров */
  clusters: ScalpingOrderbookTradeCluster[];
}

/**
 * Seed-стакан (initialOrderbook) нельзя тащить на playhead далеко вперёд:
 * сделки уже на 14:30, а seed с утра → «стакан сильно ниже ленты».
 */
export const REPLAY_SEED_BOOK_MAX_AGE_MS = 60_000;

/**
 * Допуск: снимок стакана чуть после playhead (сделка раньше sample OB).
 * Без этого при старте дня book остаётся null до Play/Seek.
 */
export const REPLAY_ORDERBOOK_PLAYHEAD_SLACK_MS = 750;

/** Состояние плеера для UI. */
export interface ReplayPlayerState {
  /** Playhead ms */
  playheadMs: number;
  /** Играет */
  playing: boolean;
  /** Скорость */
  speed: number;
  /** Текущий стакан */
  book: ScalpingOrderbookBook | null;
  /** Кластеры сделок (лента по окну агрегации) */
  clusters: ScalpingOrderbookTradeCluster[];
  /** Сделки до playhead (для столбиков кластеров 5 мин) */
  trades: ScalpingOrderbookTrade[];
  /** Индекс следующего события */
  nextIndex: number;
  /** Число событий в буфере */
  eventCount: number;
  /** Число сделок в буфере */
  tradeEventCount: number;
}

/**
 * Клиентский timeline-плеер: применяет события по event_time с учётом speed.
 * Длинные дыры без событий пропускаются (иначе SI: 3 часа тишины между стаканом и сделками).
 */
export class ReplayPlayer {
  private events: ReplayTimelineEvent[] = [];
  private nextIndex = 0;
  private playheadMs = 0;
  private rangeFromMs = 0;
  private rangeToMs = 0;
  private playing = false;
  private speed = 1;
  private book: ScalpingOrderbookBook | null = null;
  /** Стакан из initialOrderbook (для seek, если в буфере ещё нет снимков). */
  private seedBook: ScalpingOrderbookBook | null = null;
  /** Время seed-стакана, ms (effective t). */
  private seedBookMs = 0;
  private clusters: ScalpingOrderbookTradeCluster[] = [];
  private trades: ScalpingOrderbookTrade[] = [];
  private wallAnchorMs = 0;
  private playheadAnchorMs = 0;
  /** Окно агрегации тиков ленты, мс. */
  private ticksAggregateMs = SCALPING_ORDERBOOK_TRADES_AGGREGATE_MS;
  /** Упёрлись в конец буфера во время play — ждём догрузку. */
  private waitingForMore = false;
  private listeners = new Set<() => void>();
  /** Checkpoint'ы для seek назад (ASC по playheadMs). */
  private checkpoints: ReplaySeekCheckpoint[] = [];

  /**
   * Загружает буфер событий и опциональный начальный стакан.
   */
  load(params: {
    /** События */
    events: ReplayTimelineEvent[];
    /** Начало диапазона */
    fromMs: number;
    /** Конец диапазона */
    toMs: number;
    /** Начальный стакан */
    initialOrderbook?: ReplayTimelineEvent | null;
    /** Стартовый playhead */
    playheadMs?: number;
  }): void {
    this.events = [...params.events].sort((a, b) => replayEventTimeMs(a) - replayEventTimeMs(b));
    this.rangeFromMs = params.fromMs;
    this.rangeToMs = params.toMs;
    this.setSeedBook(params.initialOrderbook);
    this.book = null;
    this.clusters = [];
    this.trades = [];
    this.checkpoints = [];
    const firstEventMs = this.events.length > 0 ? replayEventTimeMs(this.events[0]) : params.fromMs;
    const requested = params.playheadMs ?? firstEventMs;
    this.playheadMs = Math.min(Math.max(requested, this.rangeFromMs), this.rangeToMs);
    this.nextIndex = 0;
    this.waitingForMore = false;
    this.applyEventsUntil(this.playheadMs, true);
    this.notify();
  }

  /**
   * Дописывает события в конец буфера (progressive load вперёд).
   * События с t ≤ последнему уже загруженному отбрасываются.
   * Если playhead уже впереди буфера (seek во время догрузки) — догоняет стакан/ленту.
   * Если play упёрся в конец буфера — возобновляет воспроизведение.
   */
  appendEvents(events: readonly ReplayTimelineEvent[]): number {
    if (!events.length) return 0;
    const lastMs =
      this.events.length > 0
        ? replayEventTimeMs(this.events[this.events.length - 1])
        : Number.NEGATIVE_INFINITY;
    const toAdd = [...events]
      .filter((event) => replayEventTimeMs(event) > lastMs)
      .sort((a, b) => replayEventTimeMs(a) - replayEventTimeMs(b));
    if (!toAdd.length) return 0;
    const resume = this.waitingForMore;
    this.events.push(...toAdd);
    // Seek вперёд при loadingTail: график уже видит сделки из React-state,
    // а book/clusters обновлялись только до старого конца буфера.
    const needsCatchUp = toAdd.some((event) => replayEventTimeMs(event) <= this.playheadMs);
    if (needsCatchUp) {
      this.applyEventsUntil(this.playheadMs, true);
    }
    if (resume) {
      this.waitingForMore = false;
      this.playing = true;
      this.wallAnchorMs = performance.now();
      this.playheadAnchorMs = this.playheadMs;
    }
    this.notify();
    return toAdd.length;
  }

  /**
   * Вставляет более ранние события в начало буфера (загрузка с конца дня).
   * Сдвигает nextIndex без полного rebuild (стакан/лента у playhead уже валидны).
   */
  prependEvents(events: readonly ReplayTimelineEvent[]): number {
    if (!events.length) return 0;
    const firstMs =
      this.events.length > 0 ? replayEventTimeMs(this.events[0]) : Number.POSITIVE_INFINITY;
    const toAdd = [...events]
      .filter((event) => {
        const ms = replayEventTimeMs(event);
        return ms > 0 && ms < firstMs;
      })
      .sort((a, b) => replayEventTimeMs(a) - replayEventTimeMs(b));
    if (!toAdd.length) return 0;
    this.events = [...toAdd, ...this.events];
    this.nextIndex += toAdd.length;
    for (const cp of this.checkpoints) {
      cp.nextIndex += toAdd.length;
    }
    this.notify();
    return toAdd.length;
  }

  /**
   * Вливает новые события в ASC-буфер (parallel trades/orderbooks, middle insert).
   * Pure prepend (догрузка назад с конца дня) — без rebuild: book у playhead уже валиден.
   * Interleave / догон хвоста / первый стакан после сделок — полный rebuild до playhead
   * (иначе seed-утро + сделки вечера расходятся до Play/Seek).
   */
  integrateEvents(params: {
    /** Новые события (любой порядок) */
    events: readonly ReplayTimelineEvent[];
    /** Обновить seed-стакан (если передан) */
    initialOrderbook?: ReplayTimelineEvent | null;
  }): number {
    const hadBook = this.book != null;
    if (params.initialOrderbook !== undefined) {
      this.setSeedBook(params.initialOrderbook);
    }
    if (!params.events.length) {
      // Только seed: не подставляем утренний снимок как «текущий» book без прогона событий.
      if (!hadBook && this.seedBook) {
        this.applyEventsUntil(this.playheadMs, true);
      }
      this.notify();
      return 0;
    }

    const prevLen = this.events.length;
    const prevFirstMs =
      prevLen > 0 ? replayEventTimeMs(this.events[0]) : Number.POSITIVE_INFINITY;
    const prevLastMs =
      prevLen > 0 ? replayEventTimeMs(this.events[prevLen - 1]) : Number.NEGATIVE_INFINITY;
    const sorted = [...params.events].sort((a, b) => replayEventTimeMs(a) - replayEventTimeMs(b));
    this.events = mergeReplayTimelineAsc(this.events, sorted);
    const added = this.events.length - prevLen;
    if (added <= 0) {
      // Дубликаты в ответе, но seed мог обновиться (nearest с API).
      if (!hadBook && this.seedBook) {
        this.applyEventsUntil(this.playheadMs, true);
      }
      this.notify();
      return 0;
    }

    // nextIndex = первый индекс с t > playhead (события ≤ playhead считаем «пройденными»).
    this.nextIndex = lowerBoundReplayEventIndex(this.events, this.playheadMs);

    const hasNewer = sorted.some((event) => replayEventTimeMs(event) > prevLastMs);
    const interleaved = sorted.some((event) => {
      const ms = replayEventTimeMs(event);
      return ms >= prevFirstMs && ms <= prevLastMs;
    });
    const relevantToPlayhead = sorted.some((event) => replayEventTimeMs(event) <= this.playheadMs);
    const nearbyAfterPlayhead = sorted.some((event) => {
      if (!(event.kind === 'orderbook' || event.orderbook)) return false;
      const ms = replayEventTimeMs(event);
      return ms > this.playheadMs && ms <= this.playheadMs + REPLAY_ORDERBOOK_PLAYHEAD_SLACK_MS;
    });
    // Pure prepend (все новые t < prevFirst) при уже собранном book — без rebuild.
    // !hadBook + seed / OB чуть после playhead — иначе стакан пуст до Play/Seek.
    const needsRebuild =
      (!hadBook && (relevantToPlayhead || nearbyAfterPlayhead || this.seedBook != null)) ||
      (interleaved && relevantToPlayhead) ||
      (hasNewer &&
        sorted.some((event) => {
          const ms = replayEventTimeMs(event);
          return ms > prevLastMs && ms <= this.playheadMs;
        }));

    if (needsRebuild) {
      this.checkpoints = [];
      this.applyEventsUntil(this.playheadMs, true);
    } else if (interleaved) {
      // Индексы checkpoint могли съехать при merge в середину — сбрасываем.
      this.checkpoints = [];
    }
    if (!this.book) {
      this.adoptNearbyOrderbook(this.playheadMs);
    }
    if (
      this.waitingForMore &&
      hasNewer &&
      this.nextIndex < this.events.length &&
      !sorted.some((event) => {
        const ms = replayEventTimeMs(event);
        return ms > prevLastMs && ms <= this.playheadMs;
      })
    ) {
      // Новые события строго после playhead — продолжаем play после упора в хвост буфера.
      this.waitingForMore = false;
      this.playing = true;
      this.wallAnchorMs = performance.now();
      this.playheadAnchorMs = this.playheadMs;
    }

    this.notify();
    return added;
  }

  /**
   * Заменяет буфер объединённым timeline (полный rebuild — для тестов / аварийный путь).
   * Сохраняет playhead и play/waitingForMore.
   */
  replaceEvents(params: {
    /** Полный объединённый timeline ASC */
    events: readonly ReplayTimelineEvent[];
    /** Обновить seed-стакан (если передан) */
    initialOrderbook?: ReplayTimelineEvent | null;
  }): void {
    const playhead = this.playheadMs;
    const wasPlaying = this.playing;
    const wasWaiting = this.waitingForMore;
    this.events = [...params.events].sort((a, b) => replayEventTimeMs(a) - replayEventTimeMs(b));
    if (params.initialOrderbook !== undefined) {
      this.setSeedBook(params.initialOrderbook);
    }
    this.nextIndex = 0;
    this.clusters = [];
    this.trades = [];
    this.book = null;
    this.checkpoints = [];
    this.applyEventsUntil(playhead, true);
    if (wasWaiting && this.nextIndex < this.events.length) {
      this.waitingForMore = false;
      this.playing = true;
      this.wallAnchorMs = performance.now();
      this.playheadAnchorMs = this.playheadMs;
    } else if (wasPlaying) {
      this.playing = true;
      this.wallAnchorMs = performance.now();
      this.playheadAnchorMs = this.playheadMs;
    }
    this.notify();
  }

  /**
   * Подписка на обновления.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Снимок состояния.
   */
  getState(): ReplayPlayerState {
    return {
      playheadMs: this.playheadMs,
      playing: this.playing,
      speed: this.speed,
      book: this.book,
      clusters: this.clusters,
      trades: this.trades,
      nextIndex: this.nextIndex,
      eventCount: this.events.length,
      tradeEventCount: this.events.reduce(
        (n, event) => n + (event.trade || event.kind === 'trade' ? 1 : 0),
        0,
      ),
    };
  }

  /** Диапазон from. */
  getRangeFromMs(): number {
    return this.rangeFromMs;
  }

  /** Диапазон to. */
  getRangeToMs(): number {
    return this.rangeToMs;
  }

  /**
   * Play.
   */
  play(): void {
    if (this.playing) return;
    this.waitingForMore = false;
    this.playing = true;
    this.wallAnchorMs = performance.now();
    this.playheadAnchorMs = this.playheadMs;
    this.notify();
  }

  /**
   * Pause.
   */
  pause(): void {
    if (!this.playing) return;
    this.waitingForMore = false;
    this.playing = false;
    this.notify();
  }

  /**
   * Скорость.
   */
  setSpeed(speed: number): void {
    if (this.playing) {
      this.playheadAnchorMs = this.playheadMs;
      this.wallAnchorMs = performance.now();
    }
    this.speed = speed > 0 ? speed : 1;
    this.notify();
  }

  /**
   * Окно агрегации тиков ленты (мс). При смене — пересборка кластеров до playhead.
   */
  setTicksAggregateMs(ms: number): void {
    const next = normalizeScalpingOrderbookTicksAggregateMs(ms, this.ticksAggregateMs);
    if (next === this.ticksAggregateMs) return;
    this.ticksAggregateMs = next;
    this.applyEventsUntil(this.playheadMs, true);
    if (this.playing) {
      this.wallAnchorMs = performance.now();
      this.playheadAnchorMs = this.playheadMs;
    }
    this.notify();
  }

  /**
   * Seek к абсолютному времени.
   * Вперёд — догон; назад — restore ближайшего checkpoint + догон хвоста
   * (полный rebuild только если checkpoint левее цели нет).
   */
  seek(playheadMs: number): void {
    const clamped = Math.min(Math.max(playheadMs, this.rangeFromMs), this.rangeToMs);
    this.waitingForMore = false;
    const seekingBack = clamped < this.playheadMs;
    if (seekingBack) {
      const cp = this.findCheckpointAtOrBefore(clamped);
      if (cp) {
        this.dropCheckpointsAfter(cp.playheadMs);
        this.restoreCheckpoint(cp);
        this.playheadMs = clamped;
        this.applyEventsUntil(clamped, false);
      } else {
        this.playheadMs = clamped;
        this.checkpoints = [];
        this.applyEventsUntil(clamped, true);
      }
    } else {
      this.playheadMs = clamped;
      this.applyEventsUntil(clamped, false);
    }
    if (this.playing) {
      this.wallAnchorMs = performance.now();
      this.playheadAnchorMs = this.playheadMs;
    }
    this.notify();
  }

  /**
   * Сдвиг на deltaMs (с учётом знака).
   */
  skip(deltaMs: number): void {
    this.seek(this.playheadMs + deltaMs);
  }

  /**
   * Тик анимации (performance.now()).
   * Длинные паузы без событий (выходные SI: стакан утром, сделки через часы) пропускаются.
   */
  tick(nowMs: number): void {
    if (!this.playing) return;

    for (let skip = 0; skip < 32; skip += 1) {
      if (this.nextIndex >= this.events.length) {
        this.waitingForMore = true;
        this.playing = false;
        this.notify();
        return;
      }
      const nextEventMs = replayEventTimeMs(this.events[this.nextIndex]);
      const gapMs = nextEventMs - this.playheadMs;
      if (gapMs <= MAX_IDLE_GAP_MS) break;
      this.playheadMs = nextEventMs;
      this.playheadAnchorMs = this.playheadMs;
      this.wallAnchorMs = nowMs;
      this.applyEventsUntil(this.playheadMs, false);
    }

    if (!this.playing) {
      this.notify();
      return;
    }

    const elapsedWall = Math.max(0, nowMs - this.wallAnchorMs);
    const nextPlayhead = this.playheadAnchorMs + elapsedWall * this.speed;
    if (nextPlayhead >= this.rangeToMs) {
      this.playheadMs = this.rangeToMs;
      this.applyEventsUntil(this.playheadMs, false);
      this.playing = false;
      this.notify();
      return;
    }
    this.playheadMs = nextPlayhead;
    this.applyEventsUntil(this.playheadMs, false);
    this.notify();
  }

  private applyEventsUntil(untilMs: number, rebuild: boolean): void {
    if (rebuild) {
      this.checkpoints = [];
      this.nextIndex = 0;
      this.clusters = [];
      this.trades = [];
      this.book = null;
      let lastOb: ReplayTimelineEvent | null = null;
      for (const event of this.events) {
        const t = replayEventTimeMs(event);
        if (t > untilMs) break;
        if (event.kind === 'orderbook' || event.orderbook) lastOb = event;
      }
      if (lastOb?.orderbook) {
        const lastObMs = replayEventTimeMs(lastOb);
        const staleWithTrades =
          !isReplayOrderbookTimeFresh(lastObMs, untilMs) &&
          hasReplayTradeAfter(this.events, lastObMs, untilMs);
        if (!staleWithTrades) {
          const mapped = mapReplayOrderbookToScalping(lastOb.orderbook);
          if (mapped) this.book = mapped;
        } else {
          this.book = this.resolveSeedBookAt(untilMs);
        }
      } else {
        this.book = this.resolveSeedBookAt(untilMs);
      }
    }

    while (this.nextIndex < this.events.length) {
      const event = this.events[this.nextIndex];
      const t = replayEventTimeMs(event);
      if (t > untilMs) break;
      if (event.orderbook && (event.kind === 'orderbook' || !event.trade)) {
        const mapped = mapReplayOrderbookToScalping(event.orderbook);
        if (mapped) this.book = mapped;
      }
      if (event.trade) {
        const trade = mapReplayTradeToScalping(event.trade, t);
        if (
          Number.isFinite(trade.qty) &&
          trade.qty > 0 &&
          Number.isFinite(trade.price) &&
          trade.price > 0
        ) {
          this.clusters = mergeScalpingOrderbookTradeClusters(
            this.clusters,
            [trade],
            this.ticksAggregateMs,
          );
          this.trades.push(trade);
        }
      }
      this.nextIndex += 1;
      this.captureCheckpointAt(t);
    }

    /** Play/seek ушёл вперёд, а свежих OB в буфере ещё нет — не держим утренний BBO. */
    this.discardStaleBook(untilMs);
    if (!this.book) {
      this.adoptNearbyOrderbook(untilMs);
    }
    this.captureCheckpointAt(untilMs);
  }

  /**
   * Ближайший checkpoint с playheadMs ≤ targetMs.
   */
  private findCheckpointAtOrBefore(targetMs: number): ReplaySeekCheckpoint | null {
    let best: ReplaySeekCheckpoint | null = null;
    for (const cp of this.checkpoints) {
      if (cp.playheadMs <= targetMs) best = cp;
      else break;
    }
    return best;
  }

  /**
   * Удаляет checkpoint'ы строго после playhead (после seek назад).
   */
  private dropCheckpointsAfter(playheadMs: number): void {
    while (
      this.checkpoints.length > 0 &&
      this.checkpoints[this.checkpoints.length - 1].playheadMs > playheadMs
    ) {
      this.checkpoints.pop();
    }
  }

  /**
   * Восстанавливает префикс из checkpoint (trades обрезаются по tradeCount).
   */
  private restoreCheckpoint(cp: ReplaySeekCheckpoint): void {
    this.nextIndex = cp.nextIndex;
    if (this.trades.length > cp.tradeCount) {
      this.trades.length = cp.tradeCount;
    }
    this.clusters = cp.clusters.slice();
    this.book = cp.book;
  }

  /**
   * Пишет checkpoint каждые {@link REPLAY_SEEK_CHECKPOINT_INTERVAL_MS} event-time.
   */
  private captureCheckpointAt(playheadMs: number): void {
    if (!(playheadMs > 0) || !Number.isFinite(playheadMs)) return;
    const last = this.checkpoints[this.checkpoints.length - 1];
    if (last && playheadMs <= last.playheadMs) return;
    if (last && playheadMs - last.playheadMs < REPLAY_SEEK_CHECKPOINT_INTERVAL_MS) return;
    this.checkpoints.push({
      playheadMs,
      nextIndex: this.nextIndex,
      tradeCount: this.trades.length,
      book: this.book,
      clusters: this.clusters.slice(),
    });
    while (this.checkpoints.length > REPLAY_SEEK_CHECKPOINT_MAX) {
      this.checkpoints.shift();
    }
  }

  /**
   * Сбрасывает book, если стакан устарел и после него уже есть сделки
   * (типично: trades догрузились до вечера, а orderbooks ещё на утре).
   * Без сделок после OB — тихий участок, стакан оставляем.
   * После сброса пробуем свежий seed (nearest с API при seek).
   */
  private discardStaleBook(untilMs: number): void {
    const lastObMs = findLastReplayOrderbookMs(this.events, untilMs);
    if (lastObMs != null) {
      if (
        !isReplayOrderbookTimeFresh(lastObMs, untilMs) &&
        hasReplayTradeAfter(this.events, lastObMs, untilMs)
      ) {
        this.book = this.resolveSeedBookAt(untilMs);
      }
      return;
    }
    if (!this.book) {
      this.book = this.resolveSeedBookAt(untilMs);
      return;
    }
    if (!this.resolveSeedBookAt(untilMs)) {
      this.book = null;
    }
  }

  /**
   * Запоминает seed-стакан и его effective time.
   */
  private setSeedBook(event: ReplayTimelineEvent | null | undefined): void {
    if (!event?.orderbook) {
      this.seedBook = null;
      this.seedBookMs = 0;
      return;
    }
    const mapped = mapReplayOrderbookToScalping(event.orderbook);
    this.seedBook = mapped;
    this.seedBookMs = mapped ? replayEventTimeMs(event) : 0;
  }

  /**
   * Seed только если он не старше playhead больше чем {@link REPLAY_SEED_BOOK_MAX_AGE_MS}.
   */
  private resolveSeedBookAt(untilMs: number): ScalpingOrderbookBook | null {
    if (!this.seedBook || !(this.seedBookMs > 0)) return null;
    if (!isReplayOrderbookTimeFresh(this.seedBookMs, untilMs)) return null;
    return this.seedBook;
  }

  /**
   * Ближайший стакан в [playhead − maxAge, playhead + slack] — для старта дня,
   * когда первая сделка чуть раньше первого sample OB.
   */
  private adoptNearbyOrderbook(playheadMs: number): void {
    if (this.book || !(playheadMs > 0)) return;
    let best: ReplayTimelineEvent | null = null;
    let bestDelta = Number.POSITIVE_INFINITY;
    const earliest = playheadMs - REPLAY_SEED_BOOK_MAX_AGE_MS;
    const latest = playheadMs + REPLAY_ORDERBOOK_PLAYHEAD_SLACK_MS;
    for (const event of this.events) {
      if (!(event.kind === 'orderbook' || event.orderbook)) continue;
      const ms = replayEventTimeMs(event);
      if (!(ms > 0) || ms < earliest || ms > latest) continue;
      const delta = Math.abs(ms - playheadMs);
      if (delta < bestDelta) {
        bestDelta = delta;
        best = event;
      }
    }
    if (best?.orderbook) {
      const mapped = mapReplayOrderbookToScalping(best.orderbook);
      if (mapped) {
        this.book = mapped;
        return;
      }
    }
    this.book = this.resolveSeedBookAt(playheadMs);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

/**
 * Время последнего стакана ≤ playhead (или null).
 */
export function findLastReplayOrderbookMs(
  events: readonly ReplayTimelineEvent[],
  playheadMs: number,
): number | null {
  let last: number | null = null;
  for (const event of events) {
    if (!(event.kind === 'orderbook' || event.orderbook)) continue;
    const ms = replayEventTimeMs(event);
    if (!(ms > 0) || ms > playheadMs) continue;
    if (last == null || ms > last) last = ms;
  }
  return last;
}

/**
 * Стакан не старше maxAgeMs относительно playhead.
 */
export function isReplayOrderbookTimeFresh(
  orderbookMs: number,
  playheadMs: number,
  maxAgeMs: number = REPLAY_SEED_BOOK_MAX_AGE_MS,
): boolean {
  if (!(orderbookMs > 0) || !(playheadMs > 0)) return false;
  if (orderbookMs > playheadMs) return false;
  return playheadMs - orderbookMs <= maxAgeMs;
}

/**
 * Есть ли сделка в (afterMs, untilMs].
 */
export function hasReplayTradeAfter(
  events: readonly ReplayTimelineEvent[],
  afterMs: number,
  untilMs: number,
): boolean {
  for (const event of events) {
    if (!(event.kind === 'trade' || event.trade)) continue;
    const ms = replayEventTimeMs(event);
    if (ms > afterMs && ms <= untilMs) return true;
  }
  return false;
}

/**
 * Есть ли свежий стакан у playhead (не старше maxAgeMs).
 */
export function isReplayOrderbookFreshAt(
  events: readonly ReplayTimelineEvent[],
  playheadMs: number,
  maxAgeMs: number = REPLAY_SEED_BOOK_MAX_AGE_MS,
): boolean {
  const lastOb = findLastReplayOrderbookMs(events, playheadMs);
  if (lastOb == null) return false;
  return isReplayOrderbookTimeFresh(lastOb, playheadMs, maxAgeMs);
}

/**
 * Индекс первого события с t > playheadMs (нижняя граница по времени).
 */
function lowerBoundReplayEventIndex(events: readonly ReplayTimelineEvent[], playheadMs: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (replayEventTimeMs(events[mid]) <= playheadMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
