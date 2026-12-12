// @ts-nocheck
/** Уровень стакана для детекции айсберга. */
export interface MoexIcebergOrderbookLevel {
  /** Цена */
  price: number;
  /** Объём заявок */
  volume: number;
  /** Сторона стакана */
  side?: 'bid' | 'ask';
}

/** Сделка для детекции айсберга. */
export interface MoexIcebergTrade {
  /** Время сделки, ms */
  time: number;
  /** Цена */
  price: number;
  /** Объём */
  volume: number;
  /**
   * Сторона агрессора: buy бьёт в ask, sell — в bid.
   * Нужна, чтобы отнести сделку к resting-уровню.
   */
  side?: 'buy' | 'sell';
}

/** Кандидат в айсберги (refill-детекция). */
export interface MoexIcebergCandidate {
  /** Цена уровня */
  price: number;
  /** Текущий видимый объём в стакане */
  visibleVolume: number;
  /** Оценка «шапки» (типичный размер refill / пик visible) */
  peakVisibleVolume: number;
  /** Объём сделок на цене за окно активности */
  clusterVolume: number;
  /** Оценка полного объёма */
  estimatedFullVolume: number;
  /** % реализации от оценки полного объёма */
  percentFilled: number;
  /** Время последней сделки на цене, ms */
  lastTradeTime: number;
  /** Число refill в окне */
  refillCount: number;
  /** Сторона resting-уровня */
  side: 'bid' | 'ask';
}

/** Параметры refill-детекции айсберга. */
export interface MoexIcebergDetectionOptions {
  /**
   * Мин. размер видимой «шапки» / refill (лоты).
   * 0 — без порога. Используется при первичной детекции.
   */
  minVisibleVolume?: number;
  /** Мин. число refill за refillWindowMs */
  minRefills?: number;
  /** Окно подсчёта refill, ms */
  refillWindowMs?: number;
  /** Скрытый/проторгованный объём ≥ tip × ratio */
  hiddenRatio?: number;
  /**
   * Во сколько раз полный объём больше tip для UI-оценки (по умолчанию 100 частей).
   */
  visibleShareFactor?: number;
  /**
   * Окно кластера сделок для первичной детекции и prune неактивных уровней, ms.
   * Уже активный айсберг при живом уровне в книге не снимается по этому таймауту —
   * только после проедания (см. _finishEatenLevels).
   */
  decayMs?: number;
  /** Макс. задержка refill после просадки/сделки, ms */
  refillMaxDelayMs?: number;
  /**
   * Мин. объём кластера для детекции без серии refill
   * (толстый visible + маленькая шапка, L2 не показывает просадки).
   */
  minClusterVolume?: number;
  /** Мин. число сделок на цене для cluster-детекции */
  minClusterTrades?: number;
}

/** Состояние уровня для refill-трекинга (ключ: цена + сторона). */
interface MoexIcebergLevelState {
  /** Цена */
  price: number;
  /** Resting-сторона */
  side: 'bid' | 'ask';
  /** Последний объём в стакане */
  lastVolume: number;
  /** Типичный размер шапки */
  tipSize: number;
  /** Ожидаем refill после просадки или сделки (для таймаута / проедания) */
  pendingRefill: boolean;
  /** Когда поставили pendingRefill */
  pendingSinceMs: number;
  /**
   * Сделка по resting «зарядила» цикл refill.
   * Без неё рост объёма (cancel/replace) refill не считается.
   */
  tradeArmed: boolean;
  /**
   * После tradeArmed видели просадку / уход уровня — следующий рост = кандидат в refill.
   */
  dropSeenAfterTrade: boolean;
  /**
   * Видимый объём в момент первой сделки текущего arm-цикла.
   * Нужен для неявного refill: tip съели сделками, а в следующем снимке стакана он снова на месте
   * (промежуточная просадка L2 часто не успевает прийти с Alor).
   */
  volumeAtArm: number;
  /** Суммарный объём сделок с момента arm до подтверждения refill / таймаута */
  tradedSinceArm: number;
  /** Уровень сейчас есть в стакане на этой стороне */
  inBook: boolean;
  /** Времена refill */
  refillTimes: number[];
  /** Сделки по resting-стороне */
  trades: Array<{ time: number; volume: number }>;
  /** Уже признан айсбергом */
  active: boolean;
  /** Когда впервые стал active */
  detectedAtMs: number;
}

/** Мин. число refill по умолчанию. */
export const MOEX_ICEBERG_DEFAULT_MIN_REFILLS = 3;
/** Окно refill по умолчанию: 10 с. */
export const MOEX_ICEBERG_DEFAULT_REFILL_WINDOW_MS = 10_000;
/** Проторгованный ≥ tip × ratio. */
export const MOEX_ICEBERG_DEFAULT_HIDDEN_RATIO = 2;
/** Оценка полного = tip × factor (айсберг ≈ 100 «шапок»). */
export const MOEX_ICEBERG_DEFAULT_VISIBLE_SHARE_FACTOR = 100;
/** Окно кластера / prune неактивных: 20 минут (не lifetime активного айсберга). */
export const MOEX_ICEBERG_DEFAULT_DECAY_MS = 20 * 60 * 1000;
/** Refill должен прийти не позже чем через N мс после просадки/сделки. */
export const MOEX_ICEBERG_DEFAULT_REFILL_MAX_DELAY_MS = 2_000;
/** Мин. видимая шапка по умолчанию. */
export const MOEX_ICEBERG_DEFAULT_MIN_VISIBLE_VOLUME = 0;
/** Мин. кластер для детекции без refill (лоты). */
export const MOEX_ICEBERG_DEFAULT_MIN_CLUSTER_VOLUME = 1_000;
/** Мин. число сделок для cluster-детекции. */
export const MOEX_ICEBERG_DEFAULT_MIN_CLUSTER_TRADES = 5;

/** @deprecated используйте MOEX_ICEBERG_DEFAULT_DECAY_MS */
export const MOEX_ICEBERG_DEFAULT_WINDOW_MS = MOEX_ICEBERG_DEFAULT_DECAY_MS;
/** @deprecated используйте MOEX_ICEBERG_DEFAULT_HIDDEN_RATIO */
export const MOEX_ICEBERG_DEFAULT_MIN_RATIO = MOEX_ICEBERG_DEFAULT_HIDDEN_RATIO;

/**
 * Нормализует цену для ключа.
 */
export function normalizeMoexIcebergPriceKey(price: number): number {
  if (!Number.isFinite(price)) return NaN;
  return Math.round(price * 1e8) / 1e8;
}

/**
 * Ключ состояния: цена + сторона (bid/ask не смешиваются).
 */
export function moexIcebergLevelStateKey(price: number, side: 'bid' | 'ask'): string {
  return `${normalizeMoexIcebergPriceKey(price)}_${side}`;
}

/**
 * Resting-сторона по агрессору сделки: buy бьёт ask, sell — bid.
 */
export function moexIcebergRestingSideFromTrade(
  aggressor: 'buy' | 'sell' | undefined,
): 'bid' | 'ask' | null {
  if (aggressor === 'buy') return 'ask';
  if (aggressor === 'sell') return 'bid';
  return null;
}

/**
 * Ищет видимый объём на цене в стакане.
 */
export function visibleVolumeAtPrice(
  levels: MoexIcebergOrderbookLevel[],
  price: number,
  eps = 1e-9,
): number {
  const level = levels.find((row) => Math.abs(row.price - price) < eps);
  return level?.volume ?? 0;
}

/**
 * Детектор айсбергов по паттерну refill (L2 + лента сделок) и по кластеру.
 * Состояние раздельно для bid/ask на одной цене.
 * Refill засчитывается после сделки по resting:
 * 1) явный: сделка → просадка/уход в снимке → восстановление объёма;
 * 2) неявный: сделки съели ≥ tip, а следующий снимок всё ещё показывает tip
 *    (промежуточная просадка не пришла — типично для быстрого iceberg на MOEX/Alor).
 * Дополнительно: если на живом уровне cluster ≫ visible (много сделок, tip не ушёл) —
 * активируем без серии refill (толстый стакан поверх маленькой шапки).
 * Cancel/replace без сделки — не refill.
 * Проеденный уровень (нет в книге и нет refill вовремя) сразу завершается.
 */
export class MoexIcebergDetector {
  private readonly _levels = new Map<string, MoexIcebergLevelState>();
  private _options: Required<
    Pick<
      MoexIcebergDetectionOptions,
      | 'minVisibleVolume'
      | 'minRefills'
      | 'refillWindowMs'
      | 'hiddenRatio'
      | 'visibleShareFactor'
      | 'decayMs'
      | 'refillMaxDelayMs'
      | 'minClusterVolume'
      | 'minClusterTrades'
    >
  >;

  constructor(options: MoexIcebergDetectionOptions = {}) {
    this._options = this._normalizeOptions(options);
  }

  /**
   * Обновляет пороги (например из UI).
   */
  setOptions(options: MoexIcebergDetectionOptions): void {
    this._options = this._normalizeOptions({ ...this._options, ...options });
  }

  /**
   * Полный сброс состояния.
   */
  reset(): void {
    this._levels.clear();
  }

  /**
   * Учитывает сделки: относит к resting-стороне по агрессору и «заряжает» цикл refill.
   */
  onTrades(trades: readonly MoexIcebergTrade[], nowMs: number = Date.now()): void {
    for (const trade of trades) {
      if (!Number.isFinite(trade.price) || !Number.isFinite(trade.volume) || trade.volume <= 0) {
        continue;
      }
      const resting = moexIcebergRestingSideFromTrade(trade.side);
      if (!resting) continue;
      const key = moexIcebergLevelStateKey(trade.price, resting);
      const state = this._getOrCreate(key, trade.price, resting, nowMs);
      // Кластер и prune считают в тех же часах, что nowMs/detectedAtMs (не exchange trade.time).
      state.trades.push({ time: nowMs, volume: trade.volume });
      state.pendingRefill = true;
      // Часы стакана и UI — Date.now()/nowMs; exchange trade.time не смешиваем с delay refill.
      state.pendingSinceMs = nowMs;
      if (!state.tradeArmed) {
        state.volumeAtArm = state.lastVolume > 0 ? state.lastVolume : state.tipSize;
        state.tradedSinceArm = 0;
      }
      state.tradeArmed = true;
      // Не сбрасываем dropSeenAfterTrade: серия сделок может идти уже после просадки.
      state.tradedSinceArm += trade.volume;
    }
    this._finishEatenLevels(nowMs);
    this._prune(nowMs);
  }

  /**
   * Учитывает снимок стакана: просадки и refill по каждой стороне отдельно.
   * Рост объёма без tradeArmed + dropSeenAfterTrade — cancel/replace, не refill.
   */
  onOrderbook(levels: readonly MoexIcebergOrderbookLevel[], nowMs: number = Date.now()): void {
    const seen = new Set<string>();
    for (const level of levels) {
      if (!Number.isFinite(level.price) || !Number.isFinite(level.volume) || level.volume < 0) {
        continue;
      }
      if (level.side !== 'bid' && level.side !== 'ask') continue;
      const key = moexIcebergLevelStateKey(level.price, level.side);
      seen.add(key);
      const state = this._getOrCreate(key, level.price, level.side, nowMs);
      state.inBook = true;

      const prevVol = state.lastVolume;
      const nextVol = level.volume;
      const dropped = nextVol + 1e-9 < prevVol;
      const rose = nextVol > prevVol + 1e-9;

      if (dropped) {
        const dropSize = prevVol - nextVol;
        state.pendingRefill = true;
        state.pendingSinceMs = nowMs;
        if (state.tradeArmed) {
          // Просадка «съедена» сделками — ждём refill; иначе это cancel/replace.
          if (dropSize <= state.tradedSinceArm + 1e-9) {
            state.dropSeenAfterTrade = true;
          } else {
            this._clearTradeRefillArm(state);
            state.pendingRefill = true;
            state.pendingSinceMs = nowMs;
          }
        }
      } else if (rose && state.pendingRefill) {
        const delay = nowMs - state.pendingSinceMs;
        const refillSize = nextVol - (prevVol > 0 ? prevVol : 0);
        const tipCandidate = Math.max(refillSize, nextVol);
        const tradeGated = state.tradeArmed && state.dropSeenAfterTrade;
        if (
          tradeGated &&
          delay >= 0 &&
          delay <= this._options.refillMaxDelayMs &&
          tipCandidate >= this._options.minVisibleVolume
        ) {
          state.refillTimes.push(nowMs);
          // Размер шапки — величина восстановления, не весь visible уровня.
          const hat = refillSize > 0 ? refillSize : tipCandidate;
          state.tipSize = Math.max(state.tipSize, hat);
          this._clearTradeRefillArm(state);
        } else if (delay > this._options.refillMaxDelayMs) {
          this._clearTradeRefillArm(state);
        } else if (!tradeGated) {
          // Cancel/replace: рост без сделки не трогает refillTimes.
          state.pendingRefill = false;
        }
      } else if (state.tradeArmed && !state.dropSeenAfterTrade) {
        // Снимок без явной просадки после сделки.
        // Неявный refill: сделки съели ≥ tip, а уровень всё ещё в книге с объёмом.
        const delay = nowMs - state.pendingSinceMs;
        const tipAtArm = state.volumeAtArm;
        const eatenFullTip =
          tipAtArm > 0 && state.tradedSinceArm + 1e-9 >= tipAtArm;
        const tipStillPresent =
          nextVol + 1e-9 >= Math.max(tipAtArm, this._options.minVisibleVolume) * 0.5;
        if (
          eatenFullTip &&
          tipStillPresent &&
          nextVol >= this._options.minVisibleVolume &&
          delay >= 0 &&
          delay <= this._options.refillMaxDelayMs
        ) {
          const hat = Math.min(tipAtArm, state.tradedSinceArm);
          state.refillTimes.push(nowMs);
          state.tipSize = Math.max(state.tipSize, hat);
          this._clearTradeRefillArm(state);
        } else if (delay > this._options.refillMaxDelayMs) {
          // Долго нет ни просадки, ни подтверждения полного tip — снимаем arm,
          // чтобы поздний cancel/replace не стал refill.
          this._clearTradeRefillArm(state);
        }
        // Иначе ждём ещё сделки / просадку / следующий снимок в окне delay.
      }

      // tipSize — оценка шапки (refill), не раздуваем до всего visible уровня.
      state.lastVolume = nextVol;
    }

    for (const [key, state] of this._levels) {
      if (!seen.has(key)) {
        if (state.inBook || state.lastVolume > 0) {
          const dropSize = state.lastVolume;
          state.pendingRefill = true;
          state.pendingSinceMs = nowMs;
          if (state.tradeArmed) {
            if (dropSize <= state.tradedSinceArm + 1e-9) {
              state.dropSeenAfterTrade = true;
            } else {
              this._clearTradeRefillArm(state);
              state.pendingRefill = true;
              state.pendingSinceMs = nowMs;
            }
          }
        }
        state.inBook = false;
        state.lastVolume = 0;
      }
    }

    this._finishEatenLevels(nowMs);
    this._prune(nowMs);
  }

  /**
   * Текущие активные айсберги.
   */
  getCandidates(nowMs: number = Date.now()): MoexIcebergCandidate[] {
    this._finishEatenLevels(nowMs);
    this._prune(nowMs);
    const out: MoexIcebergCandidate[] = [];

    for (const state of this._levels.values()) {
      const refillCount = state.refillTimes.filter(
        (t) => t >= nowMs - this._options.refillWindowMs,
      ).length;
      const clusterVolume = this._clusterVolume(state, nowMs);
      const tradeCount = this._clusterTradeCount(state, nowMs);
      const visible = state.lastVolume;
      const hat = Math.max(state.tipSize, this._options.minVisibleVolume);
      const tipForRefill = Math.max(hat, visible, this._options.minVisibleVolume);
      const passesRefill =
        refillCount >= this._options.minRefills &&
        tipForRefill > 0 &&
        tipForRefill >= this._options.minVisibleVolume &&
        clusterVolume >= tipForRefill * this._options.hiddenRatio;
      // Толстый visible + маленькая шапка: L2 не видит refill, но кластер ≫ visible.
      const passesCluster =
        state.inBook &&
        visible > 0 &&
        visible >= this._options.minVisibleVolume &&
        clusterVolume >= this._options.minClusterVolume &&
        tradeCount >= this._options.minClusterTrades &&
        clusterVolume >= visible * this._options.hiddenRatio;

      if (passesRefill || passesCluster) {
        state.active = true;
        if (state.detectedAtMs <= 0) state.detectedAtMs = nowMs;
      }

      if (!state.active) continue;

      // Пока tip в книге — показываем, даже без новых сделок/refill (до проедания).
      if (!state.inBook || state.lastVolume <= 0) {
        continue;
      }

      const peakVisibleVolume = Math.max(hat, visible);
      const estimatedFullVolume = Math.max(
        peakVisibleVolume * this._options.visibleShareFactor,
        clusterVolume,
      );
      const percentFilled =
        estimatedFullVolume > 0 ? (clusterVolume / estimatedFullVolume) * 100 : 0;
      const lastTrade = state.trades.length ? state.trades[state.trades.length - 1]!.time : 0;

      out.push({
        price: state.price,
        visibleVolume: state.lastVolume,
        peakVisibleVolume,
        clusterVolume,
        estimatedFullVolume,
        percentFilled,
        lastTradeTime: lastTrade,
        refillCount,
        side: state.side,
      });
    }

    return out.sort((a, b) => b.clusterVolume - a.clusterVolume);
  }

  /**
   * Объём кластера: для активного айсберга — сделки из окна детекции + все после
   * (не режем до refillWindowMs — иначе кластер обнуляется и UI показывает 0%),
   * иначе — окно decayMs для первичной детекции.
   */
  private _clusterVolume(state: MoexIcebergLevelState, nowMs: number): number {
    return this._clusterTrades(state, nowMs).reduce((sum, t) => sum + t.volume, 0);
  }

  /**
   * Число сделок в кластерном окне.
   */
  private _clusterTradeCount(state: MoexIcebergLevelState, nowMs: number): number {
    return this._clusterTrades(state, nowMs).length;
  }

  /**
   * Сделки, входящие в расчёт кластера.
   */
  private _clusterTrades(
    state: MoexIcebergLevelState,
    nowMs: number,
  ): Array<{ time: number; volume: number }> {
    if (state.active && state.detectedAtMs > 0) {
      // Окно, которым детектили, плюс всё после активации.
      const from = state.detectedAtMs - this._options.decayMs;
      return state.trades.filter((t) => t.time >= from);
    }
    return state.trades.filter((t) => t.time >= nowMs - this._options.decayMs);
  }

  /**
   * Закрывает айсберг, если уровень проели: нет в книге и refill не пришёл вовремя.
   */
  private _finishEatenLevels(nowMs: number): void {
    for (const state of this._levels.values()) {
      if (!state.active) continue;
      if (state.inBook && state.lastVolume > 0) continue;

      const waited = nowMs - state.pendingSinceMs;
      const refillTimedOut = !state.pendingRefill || waited > this._options.refillMaxDelayMs;
      if (!state.inBook && refillTimedOut) {
        this._deactivate(state);
      }
    }
  }

  private _deactivate(state: MoexIcebergLevelState): void {
    state.active = false;
    state.detectedAtMs = 0;
    this._clearTradeRefillArm(state);
    state.refillTimes = [];
    // сделки/tip оставляем коротко для возможной новой детекции на том же ключе
  }

  /**
   * Сбрасывает ожидание trade-gated refill.
   */
  private _clearTradeRefillArm(state: MoexIcebergLevelState): void {
    state.pendingRefill = false;
    state.tradeArmed = false;
    state.dropSeenAfterTrade = false;
    state.volumeAtArm = 0;
    state.tradedSinceArm = 0;
  }

  private _normalizeOptions(
    options: MoexIcebergDetectionOptions,
  ): MoexIcebergDetector['_options'] {
    return {
      minVisibleVolume: options.minVisibleVolume ?? MOEX_ICEBERG_DEFAULT_MIN_VISIBLE_VOLUME,
      minRefills: options.minRefills ?? MOEX_ICEBERG_DEFAULT_MIN_REFILLS,
      refillWindowMs: options.refillWindowMs ?? MOEX_ICEBERG_DEFAULT_REFILL_WINDOW_MS,
      hiddenRatio: options.hiddenRatio ?? MOEX_ICEBERG_DEFAULT_HIDDEN_RATIO,
      visibleShareFactor:
        options.visibleShareFactor ?? MOEX_ICEBERG_DEFAULT_VISIBLE_SHARE_FACTOR,
      decayMs: options.decayMs ?? MOEX_ICEBERG_DEFAULT_DECAY_MS,
      refillMaxDelayMs: options.refillMaxDelayMs ?? MOEX_ICEBERG_DEFAULT_REFILL_MAX_DELAY_MS,
      minClusterVolume: options.minClusterVolume ?? MOEX_ICEBERG_DEFAULT_MIN_CLUSTER_VOLUME,
      minClusterTrades: options.minClusterTrades ?? MOEX_ICEBERG_DEFAULT_MIN_CLUSTER_TRADES,
    };
  }

  private _getOrCreate(
    key: string,
    price: number,
    side: 'bid' | 'ask',
    nowMs: number,
  ): MoexIcebergLevelState {
    let state = this._levels.get(key);
    if (!state) {
      state = {
        price,
        side,
        lastVolume: 0,
        tipSize: 0,
        pendingRefill: false,
        pendingSinceMs: nowMs,
        tradeArmed: false,
        dropSeenAfterTrade: false,
        volumeAtArm: 0,
        tradedSinceArm: 0,
        inBook: false,
        refillTimes: [],
        trades: [],
        active: false,
        detectedAtMs: 0,
      };
      this._levels.set(key, state);
    }
    return state;
  }

  private _prune(nowMs: number): void {
    const tradeCutoff = nowMs - this._options.decayMs;
    const refillCutoff = nowMs - Math.max(this._options.decayMs, this._options.refillWindowMs);
    for (const [key, state] of this._levels) {
      if (state.active && state.detectedAtMs > 0) {
        // Активный айсберг: сохраняем кластер детекции (decay до detectedAt) и все сделки после.
        const keepFrom = state.detectedAtMs - this._options.decayMs;
        state.trades = state.trades.filter((t) => t.time >= keepFrom);
        // refillTimes оставляем для UI refillCount в окне; старые всё равно отфильтрует getCandidates
        state.refillTimes = state.refillTimes.filter((t) => t >= refillCutoff);
      } else {
        state.trades = state.trades.filter((t) => t.time >= tradeCutoff);
        state.refillTimes = state.refillTimes.filter((t) => t >= refillCutoff);
      }
      if (
        state.pendingRefill &&
        nowMs - state.pendingSinceMs > this._options.refillMaxDelayMs * 2
      ) {
        this._clearTradeRefillArm(state);
      }
      if (
        !state.active &&
        state.trades.length === 0 &&
        state.refillTimes.length === 0 &&
        state.lastVolume <= 0 &&
        !state.inBook &&
        !state.pendingRefill &&
        !state.tradeArmed
      ) {
        this._levels.delete(key);
      }
    }
  }
}

/**
 * Одноразовый хелпер (слабо детектит без серии снимков). Для тестов — {@link MoexIcebergDetector}.
 */
export function detectMoexIcebergCandidates(
  trades: MoexIcebergTrade[],
  levels: MoexIcebergOrderbookLevel[],
  options: MoexIcebergDetectionOptions & {
    previous?: readonly MoexIcebergCandidate[];
    nowMs?: number;
  } = {},
): MoexIcebergCandidate[] {
  const nowMs = options.nowMs ?? Date.now();
  const detector = new MoexIcebergDetector(options);
  detector.onOrderbook(levels, nowMs - 1);
  detector.onTrades(trades, nowMs);
  detector.onOrderbook(levels, nowMs);
  return detector.getCandidates(nowMs);
}
