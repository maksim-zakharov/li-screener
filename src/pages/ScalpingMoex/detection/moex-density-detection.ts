// @ts-nocheck
/** Уровень стакана для детекции плотности. */
export interface MoexDensityOrderbookLevel {
  /** Цена */
  price: number;
  /** Объём заявок (лоты) */
  volume: number;
  /** Сторона стакана */
  side: 'bid' | 'ask';
}

/** Сделка для атрибуции проедания плотности. */
export interface MoexDensityTrade {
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

/**
 * Характер изменения плотности.
 * eating/eaten — объём ушёл сделками; removed — сняли лимитку без сделок.
 */
export type MoexDensityChangeKind = 'active' | 'eating' | 'eaten' | 'removed';

/** Кандидат в плотности (с трекингом initial / проели / сняли). */
export interface MoexDensityLevel {
  /** Цена уровня */
  price: number;
  /** Сторона стакана */
  side: 'bid' | 'ask';
  /** Текущий объём на уровне (лоты) */
  volume: number;
  /** Исходный (пиковый) объём при трекинге */
  initialVolume: number;
  /** Сколько лотов проели сделками */
  eatenByTradesVolume: number;
  /** Сколько лотов убрали без сделок (cancel/replace) */
  removedVolume: number;
  /** % проели сделками от initial */
  eatenPercent: number;
  /** % сняли от initial */
  removedPercent: number;
  /** Доминирующий характер изменения */
  changeKind: MoexDensityChangeKind;
}

/** Параметры детекции плотности. */
export interface MoexDensityDetectionOptions {
  /**
   * Мин. объём уровня (лоты).
   * ≤ 0 — детекция выключена.
   */
  minVolume?: number;
  /**
   * Держать уровни в сессии (не удалять после keep-окна).
   * Сброс снаружи: закрытие вкладки / смена дня / reset().
   */
  sessionKeep?: boolean;
  /**
   * Какие стороны трекать. Пусто / не задано — bid и ask.
   * Например EU short: `['ask']`.
   */
  sides?: readonly ('bid' | 'ask')[];
}

/** Итог по уровню в сессии: убрали со стакана или проели пробоем цены. */
export type MoexDensitySessionOutcome = 'removed' | 'eaten';

/** Внутреннее состояние отслеживаемого уровня. */
interface MoexDensityLevelState {
  /** Цена */
  price: number;
  /** Resting-сторона */
  side: 'bid' | 'ask';
  /** Исходный / пиковый объём */
  initialVolume: number;
  /** Последний объём в стакане */
  lastVolume: number;
  /** Накоплено проедено сделками */
  eatenByTradesVolume: number;
  /** Накоплено снято без сделок */
  removedVolume: number;
  /** Сделки на цене с прошлого снимка стакана (ещё не атрибутированы) */
  pendingTradeVolume: number;
  /** Уровень сейчас в книге с объёмом ≥ порога */
  active: boolean;
  /**
   * Когда объём упал ниже порога (для краткого показа «проели/убрали» в UI).
   * null — ещё активна.
   */
  finishedAtMs: number | null;
  /**
   * Финальный исход сессии (null — ещё в игре / снова в стакане).
   * Пробой цены → eaten даже после removed.
   */
  sessionOutcome: MoexDensitySessionOutcome | null;
}

/** Мин. объём плотности по умолчанию (выкл.). */
export const MOEX_DENSITY_DEFAULT_MIN_VOLUME = 0;

/** Мин. объём лонговой плотности SI (лоты) — автотрекинг на фронте. */
export const MOEX_SI_LONG_DENSITY_MIN_VOLUME = 500;

/** Мин. объём шортовой плотности EU (лоты, resting ask) — автотрекинг на фронте. */
export const MOEX_EU_SHORT_DENSITY_MIN_VOLUME = 500;

/** Сколько держать завершённую плотность в UI после ухода ниже порога, ms. */
export const MOEX_DENSITY_FINISHED_KEEP_MS = 5_000;

/**
 * Bare-тикер без префикса биржи (`MOEX:SI-12.26` → `SI-12.26`).
 */
export function moexDensityBareSymbol(symbol: string | null | undefined): string {
  const bare = String(symbol ?? '')
    .trim()
    .toUpperCase();
  return bare.includes(':') ? bare.slice(bare.lastIndexOf(':') + 1) : bare;
}

/**
 * SI-фьючерс вида `SI-12.26` / `SI-3.27` — локальный трекинг плотностей ≥ 500 (bid и ask).
 */
export function usesMoexSiLongDensityTracking(symbol: string | null | undefined): boolean {
  return /^SI-\d{1,2}\.\d{2}$/.test(moexDensityBareSymbol(symbol));
}

/**
 * EU-фьючерс вида `EU-12.26` / `EU-3.27` — локальный трекинг шорт-плотности ≥ 500 (ask).
 */
export function usesMoexEuShortDensityTracking(symbol: string | null | undefined): boolean {
  return /^EU-\d{1,2}\.\d{2}$/.test(moexDensityBareSymbol(symbol));
}

/**
 * Локальный трекинг плотности в стакане (SI bid/ask или EU ask).
 */
export function usesMoexLocalDensityTracking(symbol: string | null | undefined): boolean {
  return usesMoexSiLongDensityTracking(symbol) || usesMoexEuShortDensityTracking(symbol);
}

/**
 * Эффективный порог плотности: для SI/EU не ниже 500 даже при выкл. в настройках.
 */
export function resolveMoexDensityMinVolume(
  symbol: string | null | undefined,
  settingsMinVolume: number,
): number {
  const settings =
    Number.isFinite(settingsMinVolume) && settingsMinVolume > 0 ? settingsMinVolume : 0;
  if (usesMoexSiLongDensityTracking(symbol)) {
    return Math.max(settings, MOEX_SI_LONG_DENSITY_MIN_VOLUME);
  }
  if (usesMoexEuShortDensityTracking(symbol)) {
    return Math.max(settings, MOEX_EU_SHORT_DENSITY_MIN_VOLUME);
  }
  return settings;
}

/**
 * Нормализует цену для ключа/сравнения.
 */
export function normalizeMoexDensityPriceKey(price: number): number {
  if (!Number.isFinite(price)) return NaN;
  return Math.round(price * 1e8) / 1e8;
}

/**
 * Ключ состояния: цена + сторона.
 */
export function moexDensityLevelStateKey(price: number, side: 'bid' | 'ask'): string {
  return `${normalizeMoexDensityPriceKey(price)}_${side}`;
}

/**
 * Resting-сторона по агрессору: buy бьёт ask, sell — bid.
 */
export function moexDensityRestingSideFromTrade(aggressor: 'buy' | 'sell' | undefined): 'bid' | 'ask' | null {
  if (aggressor === 'buy') return 'ask';
  if (aggressor === 'sell') return 'bid';
  return null;
}

/**
 * % уменьшения относительно initial.
 */
export function resolveMoexDensityPercent(part: number, initialVolume: number): number {
  if (!(Number.isFinite(initialVolume) && initialVolume > 0) || !(Number.isFinite(part) && part > 0)) {
    return 0;
  }
  return (part / initialVolume) * 100;
}

/**
 * Определяет характер изменения плотности по накопленным объёмам.
 */
export function resolveMoexDensityChangeKind(params: {
  /** Текущий объём */
  volume: number;
  /** Проедено сделками */
  eatenByTradesVolume: number;
  /** Снято без сделок */
  removedVolume: number;
  /** Мин. порог плотности */
  minVolume: number;
}): MoexDensityChangeKind {
  const { volume, eatenByTradesVolume, removedVolume, minVolume } = params;
  const gone = !(Number.isFinite(volume) && volume >= minVolume);

  if (gone) {
    if (eatenByTradesVolume >= removedVolume && eatenByTradesVolume > 0) {
      return 'eaten';
    }
    if (removedVolume > 0) {
      return 'removed';
    }
    return 'removed';
  }

  if (eatenByTradesVolume <= 0 && removedVolume <= 0) {
    return 'active';
  }
  if (eatenByTradesVolume >= removedVolume) {
    return 'eating';
  }
  return 'removed';
}

/**
 * Собирает уровни стакана с объёмом ≥ minVolume (снимок без трекинга).
 * При minVolume ≤ 0 возвращает пустой список (детекция выкл.).
 */
function resolveDensitySidesFilter(
  sides: readonly ('bid' | 'ask')[] | undefined,
): Set<'bid' | 'ask'> | null {
  if (!sides || sides.length === 0) return null;
  const allowed = new Set<'bid' | 'ask'>();
  for (const side of sides) {
    if (side === 'bid' || side === 'ask') allowed.add(side);
  }
  return allowed.size > 0 ? allowed : null;
}

export function detectMoexDensityLevels(
  levels: readonly MoexDensityOrderbookLevel[],
  options: MoexDensityDetectionOptions = {},
): MoexDensityLevel[] {
  const minVolume = options.minVolume ?? MOEX_DENSITY_DEFAULT_MIN_VOLUME;
  if (!(Number.isFinite(minVolume) && minVolume > 0)) {
    return [];
  }
  const sidesFilter = resolveDensitySidesFilter(options.sides);

  const out: MoexDensityLevel[] = [];
  for (const level of levels) {
    if (level.side !== 'bid' && level.side !== 'ask') continue;
    if (sidesFilter && !sidesFilter.has(level.side)) continue;
    if (!Number.isFinite(level.price) || level.price <= 0) continue;
    if (!Number.isFinite(level.volume) || level.volume < minVolume) continue;
    const volume = level.volume;
    out.push({
      price: normalizeMoexDensityPriceKey(level.price),
      side: level.side,
      volume,
      initialVolume: volume,
      eatenByTradesVolume: 0,
      removedVolume: 0,
      eatenPercent: 0,
      removedPercent: 0,
      changeKind: 'active',
    });
  }

  return out.sort((a, b) => b.volume - a.volume || a.price - b.price);
}

/**
 * Трекер плотностей: фиксирует initial, атрибутирует просадку сделками vs снятием.
 * Похоже на айсберг, но плотность видима целиком (без refill).
 */
export class MoexDensityTracker {
  private readonly _levels = new Map<string, MoexDensityLevelState>();
  private _minVolume = MOEX_DENSITY_DEFAULT_MIN_VOLUME;
  private _sessionKeep = false;
  private _sidesFilter: Set<'bid' | 'ask'> | null = null;

  constructor(options: MoexDensityDetectionOptions = {}) {
    this.setOptions(options);
  }

  /**
   * Обновляет порог детекции, стороны и режим сессии.
   */
  setOptions(options: MoexDensityDetectionOptions): void {
    const minVolume = options.minVolume ?? MOEX_DENSITY_DEFAULT_MIN_VOLUME;
    this._minVolume = Number.isFinite(minVolume) && minVolume > 0 ? minVolume : 0;
    if (options.sessionKeep !== undefined) {
      this._sessionKeep = options.sessionKeep === true;
    }
    if (options.sides !== undefined) {
      this._sidesFilter = resolveDensitySidesFilter(options.sides);
    }
    if (this._minVolume <= 0) {
      this._levels.clear();
    }
  }

  /**
   * Полный сброс.
   */
  reset(): void {
    this._levels.clear();
  }

  /**
   * Учитывает сделки: относит к resting-стороне и копит pending до снимка стакана.
   * Если просадку уже записали как «сняли», а сделки пришли чуть позже — переклассифицируем.
   * Сделка ниже активной bid-плотности / выше ask — уровень пробит («проели»).
   */
  onTrades(trades: readonly MoexDensityTrade[]): void {
    if (this._minVolume <= 0) return;

    for (const trade of trades) {
      if (!Number.isFinite(trade.price) || !Number.isFinite(trade.volume) || trade.volume <= 0) {
        continue;
      }
      const resting = moexDensityRestingSideFromTrade(trade.side);
      if (resting) {
        const key = moexDensityLevelStateKey(trade.price, resting);
        const state = this._levels.get(key);
        if (state) {
          let leftover = trade.volume;
          if (state.removedVolume > 0) {
            const reclass = Math.min(leftover, state.removedVolume);
            state.removedVolume -= reclass;
            state.eatenByTradesVolume += reclass;
            leftover -= reclass;
          }
          if (leftover > 0) {
            state.pendingTradeVolume += leftover;
          }
        }
      }

      this._closeLevelsTradedThrough(trade);
    }
  }

  /**
   * Закрывает плотности, через которые уже прошла цена (принт глубже уровня).
   * Работает и после «убрали» из стакана — пока уровень в сессии и ещё не eaten.
   */
  private _closeLevelsTradedThrough(trade: MoexDensityTrade): void {
    const tradeTime = Number.isFinite(trade.time) && trade.time > 0 ? trade.time : Date.now();
    for (const state of this._levels.values()) {
      if (state.sessionOutcome === 'eaten') continue;
      // Любая сделка ниже bid / выше ask — проели (не ждём сторону агрессора).
      const pierced =
        (state.side === 'bid' && trade.price < state.price) ||
        (state.side === 'ask' && trade.price > state.price);
      if (!pierced) continue;
      this._markEatenByPierce(state, tradeTime);
    }
  }

  /**
   * Помечает уровень проеденным пробоем цены (ниже bid / выше ask).
   */
  private _markEatenByPierce(state: MoexDensityLevelState, nowMs: number): void {
    const remain = Math.max(0, state.initialVolume - state.eatenByTradesVolume);
    const fromBook = Math.max(0, state.lastVolume);
    state.eatenByTradesVolume += Math.max(remain, fromBook);
    // Снятие со стакана без пробоя больше не доминирует — это именно проели.
    if (state.removedVolume > 0) {
      state.eatenByTradesVolume += state.removedVolume;
      state.removedVolume = 0;
    }
    state.pendingTradeVolume = 0;
    state.lastVolume = 0;
    state.active = false;
    state.sessionOutcome = 'eaten';
    state.finishedAtMs = nowMs;
  }

  /**
   * Обновляет стакан: заводит новые плотности, атрибутирует просадки, снимает мёртвые.
   */
  onOrderbook(levels: readonly MoexDensityOrderbookLevel[], nowMs: number = Date.now()): void {
    if (this._minVolume <= 0) {
      this._levels.clear();
      return;
    }

    const seen = new Set<string>();
    const volumeByKey = new Map<string, number>();

    for (const level of levels) {
      if (level.side !== 'bid' && level.side !== 'ask') continue;
      if (this._sidesFilter && !this._sidesFilter.has(level.side)) continue;
      if (!Number.isFinite(level.price) || level.price <= 0) continue;
      if (!Number.isFinite(level.volume) || level.volume <= 0) continue;
      const key = moexDensityLevelStateKey(level.price, level.side);
      volumeByKey.set(key, (volumeByKey.get(key) ?? 0) + level.volume);
    }

    for (const [key, volume] of volumeByKey) {
      seen.add(key);
      const price = normalizeMoexDensityPriceKey(Number(key.slice(0, key.lastIndexOf('_'))));
      const side: 'bid' | 'ask' = key.endsWith('_ask') ? 'ask' : 'bid';
      const existing = this._levels.get(key);

      if (!existing) {
        if (volume < this._minVolume) continue;
        this._levels.set(key, {
          price,
          side,
          initialVolume: volume,
          lastVolume: volume,
          eatenByTradesVolume: 0,
          removedVolume: 0,
          pendingTradeVolume: 0,
          active: true,
          finishedAtMs: null,
          sessionOutcome: null,
        });
        continue;
      }

      // Уже проели пробоем — не реанимируем из стакана в этой сессии.
      if (existing.sessionOutcome === 'eaten') {
        seen.add(key);
        continue;
      }

      this._applyVolumeUpdate(existing, volume, nowMs);
    }

    for (const [, state] of this._levels) {
      if (state.sessionOutcome === 'eaten') continue;
      if (seen.has(moexDensityLevelStateKey(state.price, state.side))) continue;
      this._applyVolumeUpdate(state, 0, nowMs);
    }
  }

  /**
   * Активные и завершённые плотности для UI.
   * Без sessionKeep — eaten/removed держатся {@link MOEX_DENSITY_FINISHED_KEEP_MS}.
   * С sessionKeep — до reset() / нового дня / закрытия вкладки.
   */
  getCandidates(nowMs: number = Date.now()): MoexDensityLevel[] {
    const out: MoexDensityLevel[] = [];
    const toDelete: string[] = [];

    for (const [key, state] of this._levels) {
      const candidate = this._toCandidate(state);
      const belowThreshold = candidate.volume < this._minVolume;

      if (!belowThreshold) {
        if (state.sessionOutcome !== 'eaten') {
          state.finishedAtMs = null;
        }
        out.push(candidate);
        continue;
      }

      if (state.finishedAtMs == null) {
        state.finishedAtMs = nowMs;
      }

      if (this._sessionKeep) {
        out.push(candidate);
        continue;
      }

      const keepMs = nowMs - state.finishedAtMs;
      if (keepMs <= MOEX_DENSITY_FINISHED_KEEP_MS) {
        out.push(candidate);
      } else {
        toDelete.push(key);
      }
    }

    for (const key of toDelete) {
      this._levels.delete(key);
    }

    return out.sort((a, b) => b.volume - a.volume || a.price - b.price);
  }

  /**
   * Атрибутирует изменение объёма: сначала сделки (pending), остаток — снятие («убрали»).
   */
  private _applyVolumeUpdate(state: MoexDensityLevelState, nextVolume: number, nowMs: number): void {
    if (state.sessionOutcome === 'eaten') return;

    const volume = Math.max(0, nextVolume);

    if (volume > state.initialVolume) {
      state.initialVolume = volume;
    }

    if (volume > state.lastVolume) {
      // Долили / вернули объём — сброс pending, рост не считаем «отрицательным проеданием».
      state.pendingTradeVolume = 0;
      state.lastVolume = volume;
      state.active = volume >= this._minVolume;
      if (state.active) {
        state.finishedAtMs = null;
        // Вернулась в стакан после «убрали» — снова в игре до пробоя.
        if (state.sessionOutcome === 'removed') {
          state.sessionOutcome = null;
        }
      }
      return;
    }

    const drop = state.lastVolume - volume;
    if (drop > 0) {
      const eaten = Math.min(drop, Math.max(0, state.pendingTradeVolume));
      const removed = drop - eaten;
      state.eatenByTradesVolume += eaten;
      state.removedVolume += removed;
      state.pendingTradeVolume = Math.max(0, state.pendingTradeVolume - eaten);
    }

    state.lastVolume = volume;
    state.active = volume >= this._minVolume;
    if (state.active) {
      state.finishedAtMs = null;
      return;
    }

    if (state.finishedAtMs == null) {
      state.finishedAtMs = nowMs;
    }
    if (state.sessionOutcome == null) {
      const kind = resolveMoexDensityChangeKind({
        volume: state.lastVolume,
        eatenByTradesVolume: state.eatenByTradesVolume,
        removedVolume: state.removedVolume,
        minVolume: this._minVolume,
      });
      state.sessionOutcome = kind === 'eaten' ? 'eaten' : 'removed';
    }
  }

  /**
   * Собирает публичный снимок уровня.
   */
  private _toCandidate(state: MoexDensityLevelState): MoexDensityLevel {
    const eatenPercent = resolveMoexDensityPercent(state.eatenByTradesVolume, state.initialVolume);
    const removedPercent = resolveMoexDensityPercent(state.removedVolume, state.initialVolume);
    let changeKind = resolveMoexDensityChangeKind({
      volume: state.lastVolume,
      eatenByTradesVolume: state.eatenByTradesVolume,
      removedVolume: state.removedVolume,
      minVolume: this._minVolume,
    });
    if (state.sessionOutcome === 'eaten') {
      changeKind = 'eaten';
    } else if (state.sessionOutcome === 'removed' && state.lastVolume < this._minVolume) {
      changeKind = 'removed';
    }
    return {
      price: state.price,
      side: state.side,
      volume: state.lastVolume,
      initialVolume: state.initialVolume,
      eatenByTradesVolume: state.eatenByTradesVolume,
      removedVolume: state.removedVolume,
      eatenPercent,
      removedPercent,
      changeKind,
    };
  }
}
