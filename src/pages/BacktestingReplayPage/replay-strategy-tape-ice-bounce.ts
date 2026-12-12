// @ts-nocheck
/**
 * Стратегия «Tape Ice Bounce» для реплея CNYRUB_TOM:
 * tape-айсберг ≥10k (новый детект MoexTapeIceTracker) → вход ±1п от айсберга,
 * стоп ±1п за айсбергом; при SL fill = stop±2п slip + taker 0.0045%;
 * тейк — появление противоположного айсберга.
 */

import {
  MoexTapeIceTracker,
  MOEX_TAPE_ICE_DEFAULT_MIN_VOLUME,
  moexTapeIcePriceKey,
  type MoexTapeIceLevel,
} from '../ScalpingMoex/detection/moex-tape-ice-detection';

/** Шаг пункта CNYRUB. */
export const TAPE_ICE_BOUNCE_POINT = 0.0005;
/** Мин. объём айсберга, лоты (floor CNYRUB_TOM). */
export const TAPE_ICE_BOUNCE_MIN_VOLUME = MOEX_TAPE_ICE_DEFAULT_MIN_VOLUME;
/** Отступ входа от айсберга, пункты. */
export const TAPE_ICE_BOUNCE_ENTRY_OFFSET = 1;
/** Отступ стопа за айсбергом, пункты. */
export const TAPE_ICE_BOUNCE_STOP_OFFSET = 1;
/** Проскальзывание при выходе по стопу (маркет), пункты. */
export const TAPE_ICE_BOUNCE_STOP_SLIPPAGE_POINTS = 2;
/** Размер лота CNYRUB_TOM (ед. валюты). */
export const TAPE_ICE_BOUNCE_LOT_SIZE = 1000;
/** Тейкер MOEX CETS при стопе (маркет). */
export const TAPE_ICE_BOUNCE_FEE_TAKER_RATE = 0.000045;
/** ₽ за пункт на 1 лот. */
export const TAPE_ICE_BOUNCE_RUB_PER_TICK_PER_LOT = 0.5;

/** Pending лимитка после появления айсберга. */
export interface TapeIceBouncePending {
  /** Сторона позиции */
  side: 'long' | 'short';
  /** Сторона айсберга bid|ask */
  iceSide: 'bid' | 'ask';
  /** Цена айсберга */
  icePrice: number;
  /** Объём на сигнал */
  iceVolume: number;
  /** Цена входа */
  entryPrice: number;
  /** Стоп */
  stopPrice: number;
  /** Время сигнала, ms */
  signalMs: number;
}

/** Состояние стратегии. */
export interface TapeIceBounceState {
  /** Трекер ленты */
  tracker: MoexTapeIceTracker;
  /** Ключи активных айсбергов до прошлого принта */
  prevActiveKeys: Set<string>;
  /** Ожидание касания entry */
  pending: TapeIceBouncePending | null;
}

/**
 * Округление цены к шагу пункта.
 */
export function roundTapeIceBouncePrice(price: number): number {
  return Math.round(price / TAPE_ICE_BOUNCE_POINT) * TAPE_ICE_BOUNCE_POINT;
}

/**
 * Ключ активного айсберга (без volume — high-water не считается новым сигналом).
 */
export function tapeIceBounceLevelKey(level: Pick<MoexTapeIceLevel, 'side' | 'price' | 'appearedAtMs'>): string {
  return `${level.side}|${moexTapeIcePriceKey(level.price)}|${level.appearedAtMs}`;
}

/**
 * Лонговый айс (bid) → long @ ice+1; шортовый (ask) → short @ ice−1.
 */
export function tapeIceBounceSignalFromIce(ice: MoexTapeIceLevel): TapeIceBouncePending {
  if (ice.side === 'bid') {
    return {
      side: 'long',
      iceSide: 'bid',
      icePrice: ice.price,
      iceVolume: ice.volume,
      entryPrice: roundTapeIceBouncePrice(ice.price + TAPE_ICE_BOUNCE_ENTRY_OFFSET * TAPE_ICE_BOUNCE_POINT),
      stopPrice: roundTapeIceBouncePrice(ice.price - TAPE_ICE_BOUNCE_STOP_OFFSET * TAPE_ICE_BOUNCE_POINT),
      signalMs: ice.appearedAtMs,
    };
  }
  return {
    side: 'short',
    iceSide: 'ask',
    icePrice: ice.price,
    iceVolume: ice.volume,
    entryPrice: roundTapeIceBouncePrice(ice.price - TAPE_ICE_BOUNCE_ENTRY_OFFSET * TAPE_ICE_BOUNCE_POINT),
    stopPrice: roundTapeIceBouncePrice(ice.price + TAPE_ICE_BOUNCE_STOP_OFFSET * TAPE_ICE_BOUNCE_POINT),
    signalMs: ice.appearedAtMs,
  };
}

/**
 * Пустое состояние.
 */
export function createTapeIceBounceState(
  minVolume: number = TAPE_ICE_BOUNCE_MIN_VOLUME,
): TapeIceBounceState {
  return {
    tracker: new MoexTapeIceTracker(minVolume),
    prevActiveKeys: new Set(),
    pending: null,
  };
}

/**
 * Сброс дня / seek назад.
 */
export function resetTapeIceBounceState(state: TapeIceBounceState): void {
  state.tracker.reset();
  state.prevActiveKeys.clear();
  state.pending = null;
}

/**
 * Результат шага трекера: новые / завершённые айсберги.
 */
export interface TapeIceBounceStepResult {
  /** Только что появились */
  appeared: MoexTapeIceLevel[];
  /** Проели на этом принте */
  finished: MoexTapeIceLevel[];
  /** Активные после принта */
  active: MoexTapeIceLevel[];
}

/**
 * Прогоняет принт через трекер и возвращает diff активных.
 */
export function stepTapeIceBounceTracker(
  state: TapeIceBounceState,
  timeMs: number,
  price: number,
  volume: number,
  side: 'buy' | 'sell',
): TapeIceBounceStepResult {
  const beforeLevels = state.tracker.getActiveLevels();
  const beforeKeys = new Set(beforeLevels.map(tapeIceBounceLevelKey));
  const beforeByKey = new Map(beforeLevels.map((lv) => [tapeIceBounceLevelKey(lv), lv]));

  state.tracker.onTrade({ time: timeMs, price, volume, side });

  const afterLevels = state.tracker.getActiveLevels();
  const afterKeys = new Set(afterLevels.map(tapeIceBounceLevelKey));

  const appeared = afterLevels.filter((lv) => !beforeKeys.has(tapeIceBounceLevelKey(lv)));
  const finished: MoexTapeIceLevel[] = [];
  for (const key of beforeKeys) {
    if (!afterKeys.has(key)) {
      const prev = beforeByKey.get(key);
      if (prev) finished.push({ ...prev, active: false, finishedAtMs: timeMs });
    }
  }

  state.prevActiveKeys = afterKeys;
  return { appeared, finished, active: afterLevels };
}

/** Допуск на float при касании entry/stop (½ пункта). */
const PRICE_EPS = TAPE_ICE_BOUNCE_POINT / 2;

/**
 * Касание цены входа.
 */
export function tapeIceBounceCanFill(pending: TapeIceBouncePending, price: number): boolean {
  if (pending.side === 'long') return price + PRICE_EPS >= pending.entryPrice;
  return price - PRICE_EPS <= pending.entryPrice;
}

/**
 * Стоп сработал.
 */
export function tapeIceBounceHitStop(
  side: 'long' | 'short',
  stopPrice: number,
  price: number,
): boolean {
  if (side === 'long') return price - PRICE_EPS <= stopPrice;
  return price + PRICE_EPS >= stopPrice;
}

/**
 * Цена исполнения стопа с проскальзыванием +Nп (long хуже вниз, short хуже вверх).
 */
export function tapeIceBounceStopFillPrice(
  side: 'long' | 'short',
  stopPrice: number,
  slippagePoints: number = TAPE_ICE_BOUNCE_STOP_SLIPPAGE_POINTS,
): number {
  const slip = Math.max(0, slippagePoints) * TAPE_ICE_BOUNCE_POINT;
  const raw = side === 'long' ? stopPrice - slip : stopPrice + slip;
  return roundTapeIceBouncePrice(raw);
}

/**
 * Комиссия тейкера в единицах цены (вычитается из pnl).
 * Оборот ₽ = lots × price × LOT_SIZE; fee / (0.5₽/п × lots) → пункты → × POINT.
 */
export function tapeIceBounceTakerFeePrice(
  exitPrice: number,
  lots: number = 1,
): number {
  if (!(exitPrice > 0) || !(lots > 0)) return 0;
  const feeRub =
    TAPE_ICE_BOUNCE_FEE_TAKER_RATE * lots * exitPrice * TAPE_ICE_BOUNCE_LOT_SIZE;
  const feeTicks = feeRub / (TAPE_ICE_BOUNCE_RUB_PER_TICK_PER_LOT * lots);
  return feeTicks * TAPE_ICE_BOUNCE_POINT;
}

/**
 * Противоположный айс для открытой позиции.
 */
export function tapeIceBounceIsOpposite(
  positionSide: 'long' | 'short',
  iceSide: 'bid' | 'ask',
): boolean {
  return (
    (positionSide === 'long' && iceSide === 'ask') ||
    (positionSide === 'short' && iceSide === 'bid')
  );
}

/**
 * Pending относится к этому айсбергу (для отмены при проедании).
 */
export function tapeIceBouncePendingMatchesIce(
  pending: TapeIceBouncePending,
  ice: Pick<MoexTapeIceLevel, 'side' | 'price'>,
): boolean {
  if (pending.iceSide !== ice.side) return false;
  return Math.abs(pending.icePrice - ice.price) < TAPE_ICE_BOUNCE_POINT / 2;
}

/**
 * Текст причины входа.
 */
export function tapeIceBounceEntryReason(pending: TapeIceBouncePending): string {
  const iceLabel = pending.iceSide === 'bid' ? 'лонговый айс' : 'шортовый айс';
  return `${iceLabel} ${Math.round(pending.iceVolume).toLocaleString('ru-RU')} @ ${pending.icePrice.toFixed(4)}`;
}
