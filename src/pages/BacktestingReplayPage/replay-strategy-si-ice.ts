// @ts-nocheck
/**
 * Стратегия SI (ice / squeeze / зоны) для реплея — см. docs/si-trading-strategy.md.
 *
 * Зоны поддержки/сопротивления + лимитки ±10п.
 * Выход: пробой зоны / opposite-зона (тейк у края, если уже есть; иначе FLIP).
 * Без тейка по % хода. Bias: resistance → short; long с Bid.
 */

/** Пункт SI (minstep = 1). */
export const SI_ICE_POINT = 1;
/** Мин. объём айсa / крупной сделки, лоты. */
export const SI_ICE_MIN_VOLUME = 500;
/** Окно агрегации крупной сделки, ms. */
export const SI_ICE_AGGREGATE_MS = 250;
/** Ширина зоны, пункты. */
export const SI_ICE_ZONE_WIDTH_PTS = 20;
/** Отступ лимитки от края зоны, пункты. */
export const SI_ICE_LIMIT_OFFSET_PTS = 10;
/**
 * Шаг округления краёв зоны (цены from→to / low–high).
 * Не путать с круглыми уровнями {@link SI_ICE_ROUND_STEP}.
 */
export const SI_ICE_ZONE_PRICE_STEP = 10;
/** Шаг круглых уровней. */
export const SI_ICE_ROUND_STEP = 250;
/** Пробой «против» pending-лимитки → отмена, пункты. */
export const SI_ICE_CANCEL_BREAK_PTS = 40;
/**
 * Тейк у противоположной зоны: short — верх поддержки (+offset);
 * long — низ resistance (−offset). Без зоны — тейка по цене нет (ждём формирование).
 * ~90% хода не используем.
 */
export const SI_ICE_TP_OPP_ZONE_OFFSET_PTS = 12;
/** Сессия MSK: старт, минуты от полуночи (09:30). */
export const SI_ICE_SESSION_START_MINUTES_MSK = 9 * 60 + 30;
/** Сессия MSK: конец, минуты от полуночи (19:00, не включая). */
export const SI_ICE_SESSION_END_MINUTES_MSK = 19 * 60;
/** Ориентир TWAP-фона около 10:00 MSK, минуты от полуночи. */
export const SI_ICE_TWAP_OPEN_MINUTES_MSK = 10 * 60;
/** Свеча для инвалидации зоны (ТФ графика стратегии), сек. */
export const SI_ICE_ZONE_CANDLE_SEC = 15;
/** Окно поиска swing до squeeze, ms. */
export const SI_ICE_SWING_LOOKBACK_MS = 120_000;
/**
 * Сколько айс «жив» для eat/protect после появления (не путать со swing lookback).
 * Проедание Bid часто через несколько минут после появления — 2 мин мало.
 */
export const SI_ICE_APPEARANCE_TTL_MS = 30 * 60 * 1000;
/**
 * Squeeze один — не вход: нужен круглый ≤ этого расстояния (п.) и/или айс рядом.
 */
export const SI_ICE_NEAR_ROUND_PTS = 40;
/** Айс «рядом» с squeeze / отскоком, пункты. */
export const SI_ICE_NEAR_ICE_PTS = 40;
/**
 * Мин. откат от хая у Ask, чтобы считать отскок (не проедание) → bias short.
 */
export const SI_ICE_ASK_BOUNCE_PULLBACK_PTS = 10;
/**
 * Мин. отскок от лоя у Bid, чтобы считать защиту (не проедание) → support / bias long.
 */
export const SI_ICE_BID_BOUNCE_PULLBACK_PTS = 10;
/** Пауза между входами, ms. */
export const SI_ICE_DEBOUNCE_MS = 15_000;
/** Мин. скорость «хорошего» TWAP, лотов/мин. */
export const SI_ICE_TWAP_MIN_LOTS_PER_MIN = 200;
/** Мин. длительность TWAP, ms. */
export const SI_ICE_TWAP_MIN_DURATION_MS = 60_000;
/** Окно старта TWAP вокруг 10:00 MSK, минуты (±). */
export const SI_ICE_TWAP_OPEN_WINDOW_MIN = 30;

/** Сторона зоны. */
export type SiIceZoneKind = 'support' | 'resistance';

/**
 * Локальный bias: после resistance актуален short;
 * long снова только при покупателях (Bid) на поддержке.
 */
export type SiIceBias = 'long' | 'short';

/** Хороший TWAP-фон (около 10:00). */
export interface SiIceTwapBackground {
  /** Сторона алгоса */
  side: 'buy' | 'sell';
  /** Старт, ms */
  startTime: number;
  /** Конец (last), ms */
  lastTime: number;
  /** Клип, лоты */
  volume: number;
  /** Интервал клипов, ms */
  intervalMs: number;
  /** Число клипов */
  count: number;
  /** Лотов в минуту */
  lotsPerMin: number;
  /** Длительность, ms */
  durationMs: number;
  /** Ещё активен на playhead */
  active: boolean;
  /** Ключ дедупа */
  key: string;
}

/** Исход зоны (для цвета бокса). */
export type SiIceZoneOutcome = 'open' | 'long' | 'short' | 'broken';

/** Откуда зона. */
export type SiIceZoneSource =
  | 'ask-eat'
  | 'ask-protect'
  | 'bid-eat'
  | 'bid-protect'
  | 'squeeze'
  | 'other';

/** Зона поддержки / сопротивления. */
export interface SiIceZone {
  /** Id */
  id: string;
  /** support | resistance */
  kind: SiIceZoneKind;
  /** High */
  high: number;
  /** Low */
  low: number;
  /** Появление, ms */
  formedMs: number;
  /** Конец отрисовки, ms (обновляется) */
  endMs: number;
  /** Текст для клика / валидации */
  reason: string;
  /** Цена лимитки входа */
  entryPrice: number;
  /** Сторона входа от зоны */
  entrySide: 'long' | 'short';
  /** Старт ралли/спуска для тейка (если известен) */
  swingRefPrice: number | null;
  /**
   * open — зона жива (лимитка/вход не закрывают её);
   * long/short — устаревшие метки входа (новые fills оставляют open);
   * broken — зону проели (свеча закрылась против края).
   */
  outcome: SiIceZoneOutcome;
  /** Источник сетапа */
  source: SiIceZoneSource;
  /**
   * Лимитка снята из‑за ухода против зоны — на ретесте перевыставляем.
   */
  limitNeedsRearm: boolean;
  /**
   * false: ждём закрытие свечи за зоной (выход), только потом ставим лимитку на ретест.
   * true: выход подтверждён — лимитка уже ставилась / можно rearm.
   */
  limitArmed: boolean;
}

/** Текущая / последняя 15с-свеча для инвалидации зон. */
export interface SiIceZoneCandle {
  /** Open-time свечи, ms */
  startMs: number;
  /** Open */
  open: number;
  /** High */
  high: number;
  /** Low */
  low: number;
  /** Close */
  close: number;
}

/** Бакет крупной сделки. */
export interface SiIceSizeBucket {
  /** Старт, ms */
  startMs: number;
  /** Сторона агрессора */
  side: 'buy' | 'sell';
  /** Объём */
  qty: number;
  /** Мин. цена */
  minPrice: number;
  /** Макс. цена */
  maxPrice: number;
  /** Число принтов */
  count: number;
  /** Конец, ms */
  endMs: number;
}

/** Айс ≥500, зафиксированный при появлении. */
export interface SiIceAppearance {
  /** Ключ side|price|appeared */
  key: string;
  /** Сторона */
  side: 'bid' | 'ask';
  /** Цена */
  price: number;
  /** Объём на появление */
  volume: number;
  /** Появление, ms */
  appearedAtMs: number;
}

/** Pending-лимитка. */
export interface SiIcePendingLimit {
  /** Id зоны */
  zoneId: string;
  /** long | short */
  side: 'long' | 'short';
  /** Цена */
  price: number;
  /** Создана, ms */
  createdMs: number;
  /** Тейк (если известен) */
  takeProfitPrice: number | null;
  /** Текст тейка для тултипа выхода */
  takeProfitNote: string | null;
  /** Причина входа */
  reason: string;
}

/** Точка пути цены для swing. */
interface SiIcePricePoint {
  /** ms */
  timeMs: number;
  /** цена */
  price: number;
}

/**
 * Закрытый squeeze-бакет (≥500): зона/вход при confirm; против позиции — не выход.
 */
export interface SiIceSqueezeEvent {
  /** Сторона агрессора */
  side: 'buy' | 'sell';
  /** Конец бакета, ms */
  endMs: number;
  /** Мин. цена */
  minPrice: number;
  /** Макс. цена */
  maxPrice: number;
  /** Объём */
  qty: number;
  /** Число принтов */
  count: number;
  /** Открыли зону (есть круглый / айс) */
  openedZone: boolean;
  /** Текст подтверждения (если openedZone) */
  confirmNote: string | null;
}

/** Состояние SI-стратегии. */
export interface SiIceState {
  /** Бакеты size */
  buckets: Map<string, SiIceSizeBucket>;
  /** Обработанные бакеты */
  firedBuckets: Set<string>;
  /** Айсы */
  ices: Map<string, SiIceAppearance>;
  /** Зоны */
  zones: SiIceZone[];
  /** Активные лимитки */
  pendings: SiIcePendingLimit[];
  /** Последние цены (для swing) */
  path: SiIcePricePoint[];
  /** Последний вход, ms */
  lastEntryMs: number;
  /** Счётчик id */
  seq: number;
  /** Хорошие TWAP около 10:00 (фон) */
  twapBackgrounds: SiIceTwapBackground[];
  /**
   * Последний squeeze (consume в engine; против позиции не закрывает).
   * Зону открывает только при confirm.
   */
  lastSqueeze: SiIceSqueezeEvent | null;
  /** История squeeze ≥500 для маркеров на графике */
  squeezes: SiIceSqueezeEvent[];
  /**
   * Актуальное направление: resistance → short; support+Bid → long.
   * null — ещё не зафиксировали.
   */
  bias: SiIceBias | null;
  /** Текущая 15с-свеча (инвалидация зон по close) */
  zoneCandle: SiIceZoneCandle | null;
}

/**
 * Пустое состояние.
 */
export function createSiIceState(): SiIceState {
  return {
    buckets: new Map(),
    firedBuckets: new Set(),
    ices: new Map(),
    zones: [],
    pendings: [],
    path: [],
    lastEntryMs: Number.NEGATIVE_INFINITY,
    seq: 0,
    twapBackgrounds: [],
    lastSqueeze: null,
    squeezes: [],
    bias: null,
    zoneCandle: null,
  };
}

/**
 * Сброс.
 */
export function resetSiIceState(state: SiIceState): void {
  state.buckets.clear();
  state.firedBuckets.clear();
  state.ices.clear();
  state.zones = [];
  state.pendings = [];
  state.path = [];
  state.lastEntryMs = Number.NEGATIVE_INFINITY;
  state.seq = 0;
  state.twapBackgrounds = [];
  state.lastSqueeze = null;
  state.squeezes = [];
  state.bias = null;
  state.zoneCandle = null;
}

/**
 * Час MSK из utc ms.
 */
export function siIceHourMsk(timeMs: number): number {
  return new Date(timeMs + 3 * 3_600_000).getUTCHours();
}

/**
 * Минуты от полуночи MSK.
 */
export function siIceMinutesMsk(timeMs: number): number {
  const d = new Date(timeMs + 3 * 3_600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/**
 * Торговая сессия по правилам стратегии (09:30–19:00 MSK).
 */
export function isSiIceSessionMs(timeMs: number): boolean {
  const mins = siIceMinutesMsk(timeMs);
  return mins >= SI_ICE_SESSION_START_MINUTES_MSK && mins < SI_ICE_SESSION_END_MINUTES_MSK;
}

/**
 * Старт TWAP около 10:00 MSK (± окно) — не путать со стартом торговли 09:30.
 */
export function isSiIceTwapNearOpenMs(startTimeMs: number): boolean {
  const mins = siIceMinutesMsk(startTimeMs);
  return Math.abs(mins - SI_ICE_TWAP_OPEN_MINUTES_MSK) <= SI_ICE_TWAP_OPEN_WINDOW_MIN;
}

/**
 * Лотов в минуту по клипу и интервалу.
 */
export function calcSiIceTwapLotsPerMin(volume: number, intervalMs: number): number {
  if (!(volume > 0) || !(intervalMs > 0)) return 0;
  return volume * (60_000 / intervalMs);
}

/**
 * «Хороший» TWAP: около 10:00, ≥200 лот/мин, длится ≥1 мин.
 */
export function isSiIceGoodTwap(pattern: {
  startTime: number;
  lastTime: number;
  volume: number;
  intervalMs: number;
  count: number;
}): boolean {
  if (!isSiIceTwapNearOpenMs(pattern.startTime)) return false;
  const durationMs = Math.max(0, pattern.lastTime - pattern.startTime);
  if (durationMs < SI_ICE_TWAP_MIN_DURATION_MS) return false;
  const lotsPerMin = calcSiIceTwapLotsPerMin(pattern.volume, pattern.intervalMs);
  return lotsPerMin >= SI_ICE_TWAP_MIN_LOTS_PER_MIN;
}

/**
 * Синхронизация TWAP-фона из детекций реплея.
 */
export function syncSiIceTwapBackgrounds(
  state: SiIceState,
  patterns: readonly {
    side: 'buy' | 'sell';
    startTime: number;
    lastTime: number;
    volume: number;
    intervalMs: number;
    count: number;
    active?: boolean;
  }[],
  playheadMs: number,
): void {
  const next: SiIceTwapBackground[] = [];
  const seen = new Set<string>();
  for (const p of patterns) {
    if (!(p.startTime > 0) || p.startTime > playheadMs) continue;
    if (!isSiIceGoodTwap(p)) continue;
    const key = `${p.side}|${p.startTime}|${p.volume}|${p.intervalMs}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const durationMs = Math.max(0, Math.min(p.lastTime, playheadMs) - p.startTime);
    const lotsPerMin = calcSiIceTwapLotsPerMin(p.volume, p.intervalMs);
    next.push({
      side: p.side,
      startTime: p.startTime,
      lastTime: p.lastTime,
      volume: p.volume,
      intervalMs: p.intervalMs,
      count: p.count,
      lotsPerMin,
      durationMs,
      active: p.active === true && p.lastTime >= playheadMs - 30_000,
      key,
    });
  }
  state.twapBackgrounds = next;
}

/**
 * Активный/последний TWAP-фон в сторону side (buy→long, sell→short).
 */
export function findSiIceTwapBackground(
  state: SiIceState,
  entrySide: 'long' | 'short',
): SiIceTwapBackground | null {
  const want = entrySide === 'long' ? 'buy' : 'sell';
  const list = state.twapBackgrounds.filter((t) => t.side === want);
  if (list.length === 0) return null;
  return list.reduce((a, b) => (a.startTime >= b.startTime ? a : b));
}

/**
 * Часы MSK для строки reason (HH:mm:ss).
 */
export function formatSiIceReasonClock(timeMs: number): string {
  if (!(timeMs > 0) || !Number.isFinite(timeMs)) return '--:--:--';
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(timeMs));
}

/**
 * Основания reason по таймингу (не нумерованный список).
 *
 * @example
 * formatSiIceReasonParts(t0, ['SELL SQUEEZE …', 'круглый 83000'])
 * // "10:00:00  SELL SQUEEZE …\n10:00:00  круглый 83000"
 */
export function formatSiIceReasonParts(timeMs: number, parts: readonly string[]): string {
  const clock = formatSiIceReasonClock(timeMs);
  const cleaned = parts.map((part) => part.trim()).filter((part) => part.length > 0);
  if (cleaned.length === 0) return '';
  return cleaned.map((part) => `${clock}  ${part}`).join('\n');
}

/**
 * Дописывает событие в конец reason с таймингом MSK.
 */
export function appendSiIceReasonPart(reason: string, part: string, timeMs: number): string {
  const addition = part.trim();
  if (!addition) return reason;
  const line = `${formatSiIceReasonClock(timeMs)}  ${addition}`;
  const base = reason.trim();
  return base.length === 0 ? line : `${base}\n${line}`;
}

/**
 * Текст фона для reason.
 */
export function formatSiIceTwapBackgroundNote(twap: SiIceTwapBackground): string {
  const dir = twap.side === 'sell' ? 'short' : 'long';
  return `фон TWAP ${dir} ~10:00: ${Math.round(twap.lotsPerMin)} лот/мин · ${(twap.durationMs / 1000).toFixed(0)}с · клип ${Math.round(twap.volume)}`;
}

/**
 * Дописывает TWAP-фон к reason, если есть совпадение по стороне.
 */
function appendTwapNote(
  state: SiIceState,
  entrySide: 'long' | 'short',
  reason: string,
  timeMs: number,
): string {
  const twap = findSiIceTwapBackground(state, entrySide);
  if (!twap) return reason;
  return appendSiIceReasonPart(reason, formatSiIceTwapBackgroundNote(twap), timeMs);
}

/**
 * Ближайший круглый ≤ price (для Ask-защиты сверху).
 */
export function siIceFloorRound(price: number, step: number = SI_ICE_ROUND_STEP): number {
  if (!(step > 0) || !Number.isFinite(price)) return price;
  return Math.floor(price / step) * step;
}

/**
 * Ближайший круглый ≥ price.
 */
export function siIceCeilRound(price: number, step: number = SI_ICE_ROUND_STEP): number {
  if (!(step > 0) || !Number.isFinite(price)) return price;
  return Math.ceil(price / step) * step;
}

/**
 * Нижний край зоны поддержки: вниз к шагу {@link SI_ICE_ZONE_PRICE_STEP} (83321 → 83320).
 */
export function siIceFloorZonePrice(price: number): number {
  return siIceFloorRound(price, SI_ICE_ZONE_PRICE_STEP);
}

/**
 * Верхний край зоны сопротивления: вверх к шагу {@link SI_ICE_ZONE_PRICE_STEP}.
 */
export function siIceCeilZonePrice(price: number): number {
  return siIceCeilRound(price, SI_ICE_ZONE_PRICE_STEP);
}

/**
 * Ближайший круглый (шаг 250) к цене.
 */
export function siIceNearestRound(price: number): number {
  const floor = siIceFloorRound(price);
  const ceil = siIceCeilRound(price);
  return Math.abs(price - floor) <= Math.abs(price - ceil) ? floor : ceil;
}

/**
 * Круглый рядом с ценой (≤ {@link SI_ICE_NEAR_ROUND_PTS}), иначе null.
 */
export function siIceNearRoundLevel(
  price: number,
  maxDistPts: number = SI_ICE_NEAR_ROUND_PTS,
): number | null {
  if (!Number.isFinite(price) || !(maxDistPts >= 0)) return null;
  const round = siIceNearestRound(price);
  return Math.abs(price - round) <= maxDistPts * SI_ICE_POINT ? round : null;
}

/**
 * Недавний айс нужной стороны рядом с ценой (отскок / защита).
 */
export function findSiIceNearbyBounceIce(
  state: SiIceState,
  params: {
    /** Момент squeeze */
    timeMs: number;
    /** Якорь цены (хай S / лой L) */
    price: number;
    /** Ask для short-сетапа, Bid для long */
    side: 'bid' | 'ask';
    /** Lookback появления айсa */
    lookbackMs?: number;
    /** Макс. расстояние, п. */
    maxDistPts?: number;
  },
): SiIceAppearance | null {
  const lookbackMs = params.lookbackMs ?? SI_ICE_SWING_LOOKBACK_MS;
  const maxDist = (params.maxDistPts ?? SI_ICE_NEAR_ICE_PTS) * SI_ICE_POINT;
  let best: SiIceAppearance | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const ice of state.ices.values()) {
    if (ice.side !== params.side) continue;
    if (ice.appearedAtMs > params.timeMs) continue;
    if (params.timeMs - ice.appearedAtMs > lookbackMs) continue;
    const dist = Math.abs(ice.price - params.price);
    if (dist > maxDist) continue;
    if (dist < bestDist) {
      best = ice;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Подтверждение входа по squeeze: круглый и/или айс рядом.
 * Без этого squeeze — только маркер/история, не открытие зоны.
 */
export function siIceSqueezeOpenConfirm(
  state: SiIceState,
  bucket: SiIceSizeBucket,
): { ok: true; note: string } | { ok: false } {
  const anchor = bucket.side === 'sell' ? bucket.maxPrice : bucket.minPrice;
  const round = siIceNearRoundLevel(anchor);
  const iceSide = bucket.side === 'sell' ? 'ask' : 'bid';
  const ice = findSiIceNearbyBounceIce(state, {
    timeMs: bucket.endMs,
    price: anchor,
    side: iceSide,
  });
  if (!round && !ice) return { ok: false };
  const parts: string[] = [];
  if (round != null) parts.push(`круглый ${round}`);
  if (ice != null) {
    parts.push(
      `айс ${ice.side === 'ask' ? 'A' : 'B'} ${Math.round(ice.volume)} @ ${ice.price}`,
    );
  }
  return { ok: true, note: parts.join(' + ') };
}

/**
 * Забирает lastSqueeze (один раз) — для adverse exit в engine.
 */
export function consumeSiIceLastSqueeze(state: SiIceState): SiIceSqueezeEvent | null {
  const event = state.lastSqueeze;
  state.lastSqueeze = null;
  return event;
}

/**
 * Squeeze против позиции — **не** основание для выхода.
 * Выход только: пробой зоны входа или отскок от айсов (ask-protect / Bid на поддержке).
 * Функция оставлена для тестов/совместимости, всегда null.
 */
export function trySiIceAdverseSqueeze(
  _positionSide: 'long' | 'short',
  _squeeze: SiIceSqueezeEvent,
  _price: number,
): { exitMs: number; exitPrice: number; reason: 'FLIP'; note: string } | null {
  return null;
}

/** Результат расчёта тейка с текстом для reason/тултипа. */
export interface SiIceTpPlan {
  /** Цена тейка */
  price: number;
  /** Почему такой тейк */
  note: string;
}

/**
 * Ближайшая open-поддержка ниже entry (по high — самая верхняя из нижних).
 */
export function findSiIceSupportBelow(
  zones: readonly SiIceZone[],
  entryPrice: number,
): SiIceZone | null {
  let best: SiIceZone | null = null;
  for (const zone of zones) {
    if (zone.outcome !== 'open' || zone.kind !== 'support') continue;
    if (!(zone.high < entryPrice - 1e-9)) continue;
    if (!best || zone.high > best.high) best = zone;
  }
  return best;
}

/**
 * Ближайшее open-сопротивление выше entry (по low — самое нижнее из верхних).
 */
export function findSiIceResistanceAbove(
  zones: readonly SiIceZone[],
  entryPrice: number,
): SiIceZone | null {
  let best: SiIceZone | null = null;
  for (const zone of zones) {
    if (zone.outcome !== 'open' || zone.kind !== 'resistance') continue;
    if (!(zone.low > entryPrice + 1e-9)) continue;
    if (!best || zone.low < best.low) best = zone;
  }
  return best;
}

/**
 * Тейк short только у уже существующей поддержки ниже (верх + offset).
 * Нет зоны → null (выход позже при формировании противоположной зоны / FLIP).
 */
export function calcSiIceShortTp(
  entry: number,
  _zoneHigh?: number,
  _swingLow?: number | null,
  supportBelow: SiIceZone | null = null,
): SiIceTpPlan | null {
  if (supportBelow != null && supportBelow.high < entry) {
    const price = supportBelow.high + SI_ICE_TP_OPP_ZONE_OFFSET_PTS * SI_ICE_POINT;
    return {
      price,
      note: `Тейк @ ${price} (противоположная зона: верх поддержки ${supportBelow.high} +${SI_ICE_TP_OPP_ZONE_OFFSET_PTS}п)`,
    };
  }
  return null;
}

/**
 * Тейк long только у уже существующего resistance выше (низ − offset).
 * Нет зоны → null (ждём ask-protect / resistance).
 */
export function calcSiIceLongTp(
  entry: number,
  _zoneLow?: number,
  _swingHigh?: number | null,
  resistanceAbove: SiIceZone | null = null,
): SiIceTpPlan | null {
  if (resistanceAbove != null && resistanceAbove.low > entry) {
    const price = resistanceAbove.low - SI_ICE_TP_OPP_ZONE_OFFSET_PTS * SI_ICE_POINT;
    return {
      price,
      note: `Тейк @ ${price} (противоположная зона: низ сопротивления ${resistanceAbove.low} −${SI_ICE_TP_OPP_ZONE_OFFSET_PTS}п)`,
    };
  }
  return null;
}

/**
 * Останавливающий Bid у зоны поддержки (покупатели).
 */
export function siIceZoneHasStoppingBid(
  state: SiIceState,
  zone: SiIceZone,
  timeMs: number,
): boolean {
  const mid = (zone.low + zone.high) / 2;
  const ice = findSiIceNearbyBounceIce(state, {
    timeMs,
    price: mid,
    side: 'bid',
    maxDistPts: SI_ICE_NEAR_ICE_PTS + SI_ICE_ZONE_WIDTH_PTS,
  });
  if (ice) return true;
  // Также: Bid внутри/у края зоны по цене
  for (const appearance of state.ices.values()) {
    if (appearance.side !== 'bid') continue;
    if (appearance.appearedAtMs > timeMs) continue;
    if (timeMs - appearance.appearedAtMs > SI_ICE_SWING_LOOKBACK_MS) continue;
    if (
      appearance.price >= zone.low - SI_ICE_NEAR_ICE_PTS * SI_ICE_POINT &&
      appearance.price <= zone.high + SI_ICE_NEAR_ICE_PTS * SI_ICE_POINT
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Long разрешён: bias не short, либо на поддержке есть останавливающий Bid.
 */
export function siIceAllowLongEntry(
  state: SiIceState,
  zone: SiIceZone,
  timeMs: number,
): boolean {
  if (siIceZoneHasStoppingBid(state, zone, timeMs)) return true;
  return state.bias !== 'short';
}

/**
 * Снимает pending противоположной стороны при смене bias.
 */
function cancelSiIcePendingsBySide(
  state: SiIceState,
  side: 'long' | 'short',
  timeMs: number,
  note: string,
): void {
  const kept: SiIcePendingLimit[] = [];
  for (const pending of state.pendings) {
    if (pending.side !== side) {
      kept.push(pending);
      continue;
    }
    const zone = state.zones.find((z) => z.id === pending.zoneId);
    if (zone && zone.outcome === 'open') {
      zone.limitNeedsRearm = true;
      zone.limitArmed = true;
      zone.reason = appendSiIceReasonPart(zone.reason, note, timeMs);
      zone.endMs = Math.max(zone.endMs, timeMs);
    }
  }
  state.pendings = kept;
}

/**
 * Resistance → bias short; support+Bid → bias long.
 */
function applySiIceBiasFromZone(
  state: SiIceState,
  zone: SiIceZone,
  timeMs: number,
  hasBuyers: boolean,
): void {
  if (zone.kind === 'resistance') {
    if (state.bias !== 'short') {
      state.bias = 'short';
      zone.reason = appendSiIceReasonPart(
        zone.reason,
        'bias → short (появилось сопротивление)',
        timeMs,
      );
      cancelSiIcePendingsBySide(
        state,
        'long',
        timeMs,
        'лимитка long снята: актуален short после resistance',
      );
    }
    return;
  }
  if (zone.kind === 'support' && hasBuyers) {
    if (state.bias !== 'long') {
      state.bias = 'long';
      zone.reason = appendSiIceReasonPart(
        zone.reason,
        'bias → long (останавливающий Bid на поддержке)',
        timeMs,
      );
      cancelSiIcePendingsBySide(
        state,
        'short',
        timeMs,
        'лимитка short снята: актуален long после поддержки с Bid',
      );
    }
  }
}

/**
 * Мин. цена на lookback.
 */
export function siIceSwingLow(path: readonly SiIcePricePoint[], untilMs: number, lookbackMs: number): number | null {
  const from = untilMs - lookbackMs;
  let lo: number | null = null;
  for (const p of path) {
    if (p.timeMs < from || p.timeMs > untilMs) continue;
    lo = lo == null ? p.price : Math.min(lo, p.price);
  }
  return lo;
}

/**
 * Макс. цена на lookback.
 */
export function siIceSwingHigh(path: readonly SiIcePricePoint[], untilMs: number, lookbackMs: number): number | null {
  const from = untilMs - lookbackMs;
  let hi: number | null = null;
  for (const p of path) {
    if (p.timeMs < from || p.timeMs > untilMs) continue;
    hi = hi == null ? p.price : Math.max(hi, p.price);
  }
  return hi;
}

function pushPath(state: SiIceState, timeMs: number, price: number): void {
  state.path.push({ timeMs, price });
  const cutoff = timeMs - SI_ICE_SWING_LOOKBACK_MS * 3;
  while (state.path.length > 0 && state.path[0]!.timeMs < cutoff) {
    state.path.shift();
  }
}

function nextZoneId(state: SiIceState): string {
  state.seq += 1;
  return `si-zone-${state.seq}`;
}

/**
 * Пересечение ценовых диапазонов зон.
 */
export function siIceZonesPriceOverlap(a: SiIceZone, b: SiIceZone): boolean {
  return a.low <= b.high + 1e-9 && b.low <= a.high + 1e-9;
}

/**
 * Один «уровень» зоны (не лестница по касанию краёв).
 * Иначе цепочка 84080∩84060∩…∩83980 схлопывается в одну верхнюю и нижние resistance пропадают.
 */
export function siIceZonesSameLevel(a: SiIceZone, b: SiIceZone, kind: SiIceZoneKind): boolean {
  if (!siIceZonesPriceOverlap(a, b)) return false;
  const maxDelta = SI_ICE_ZONE_WIDTH_PTS * SI_ICE_POINT + 1e-9;
  if (kind === 'resistance') return Math.abs(a.high - b.high) <= maxDelta;
  return Math.abs(a.low - b.low) <= maxDelta;
}

/**
 * Удаляет зону без отрисовки и без reason (перекрытие / дубль).
 */
function dropSiIceZone(state: SiIceState, zoneId: string): void {
  state.zones = state.zones.filter((z) => z.id !== zoneId);
  state.pendings = state.pendings.filter((pending) => pending.zoneId !== zoneId);
}

/**
 * Open-зоны одного типа не накладываются на одном уровне:
 * support — оставляем с минимальным low;
 * resistance — с максимальным high.
 * Support ∩ resistance — оставляем более раннюю. Дубли просто выкидываем (не рисуем).
 */
export function reconcileSiIceOverlappingZones(state: SiIceState, _timeMs: number): void {
  const collapseKind = (kind: SiIceZoneKind): void => {
    const open = state.zones.filter((z) => z.outcome === 'open' && z.kind === kind);
    if (open.length < 2) return;
    const visited = new Set<string>();
    const dropIds: string[] = [];
    for (const seed of open) {
      if (visited.has(seed.id)) continue;
      if (!state.zones.some((z) => z.id === seed.id && z.outcome === 'open')) continue;
      const cluster: SiIceZone[] = [];
      const stack = [seed];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        if (visited.has(cur.id)) continue;
        visited.add(cur.id);
        cluster.push(cur);
        for (const other of open) {
          if (visited.has(other.id)) continue;
          if (dropIds.includes(other.id)) continue;
          if (siIceZonesSameLevel(cur, other, kind)) stack.push(other);
        }
      }
      if (cluster.length < 2) continue;
      const keep =
        kind === 'support'
          ? cluster.reduce((best, z) => (z.low < best.low - 1e-9 ? z : best))
          : cluster.reduce((best, z) => (z.high > best.high + 1e-9 ? z : best));
      for (const z of cluster) {
        if (z.id === keep.id) continue;
        dropIds.push(z.id);
      }
    }
    for (const id of dropIds) dropSiIceZone(state, id);
  };

  collapseKind('support');
  collapseKind('resistance');

  const openSupports = state.zones.filter((z) => z.outcome === 'open' && z.kind === 'support');
  const openResist = state.zones.filter((z) => z.outcome === 'open' && z.kind === 'resistance');
  for (const support of openSupports) {
    if (!state.zones.some((z) => z.id === support.id && z.outcome === 'open')) continue;
    for (const resist of openResist) {
      if (!state.zones.some((z) => z.id === resist.id && z.outcome === 'open')) continue;
      if (!siIceZonesPriceOverlap(support, resist)) continue;
      const drop = support.formedMs >= resist.formedMs ? support : resist;
      dropSiIceZone(state, drop.id);
    }
  }
}

/**
 * Создаёт resistance-зону (лимитку ставим только после закрытия свечи ниже зоны).
 */
export function emitSiIceResistanceZone(
  state: SiIceState,
  params: {
    formedMs: number;
    high: number;
    reason: string;
    swingLow: number | null;
    source?: SiIceZoneSource;
  },
): SiIceZone {
  const high = siIceCeilZonePrice(params.high);
  const low = high - SI_ICE_ZONE_WIDTH_PTS * SI_ICE_POINT;
  const entryPrice = low - SI_ICE_LIMIT_OFFSET_PTS * SI_ICE_POINT;
  const reason = appendTwapNote(state, 'short', params.reason, params.formedMs);
  const zone: SiIceZone = {
    id: nextZoneId(state),
    kind: 'resistance',
    high,
    low,
    formedMs: params.formedMs,
    endMs: params.formedMs,
    reason,
    entryPrice,
    entrySide: 'short',
    swingRefPrice: params.swingLow,
    outcome: 'open',
    source: params.source ?? 'other',
    limitNeedsRearm: false,
    limitArmed: false,
  };
  state.zones.push(zone);
  reconcileSiIceOverlappingZones(state, params.formedMs);
  const kept = state.zones.find((z) => z.id === zone.id);
  if (kept) applySiIceBiasFromZone(state, kept, params.formedMs, false);
  return kept ?? zone;
}

/**
 * Создаёт support-зону (лимитку ставим только после закрытия свечи выше зоны).
 */
export function emitSiIceSupportZone(
  state: SiIceState,
  params: {
    formedMs: number;
    low: number;
    reason: string;
    swingHigh: number | null;
    source?: SiIceZoneSource;
  },
): SiIceZone {
  const low = siIceFloorZonePrice(params.low);
  const high = low + SI_ICE_ZONE_WIDTH_PTS * SI_ICE_POINT;
  const entryPrice = high + SI_ICE_LIMIT_OFFSET_PTS * SI_ICE_POINT;
  const reason = appendTwapNote(state, 'long', params.reason, params.formedMs);
  const zone: SiIceZone = {
    id: nextZoneId(state),
    kind: 'support',
    high,
    low,
    formedMs: params.formedMs,
    endMs: params.formedMs,
    reason,
    entryPrice,
    entrySide: 'long',
    swingRefPrice: params.swingHigh,
    outcome: 'open',
    source: params.source ?? 'other',
    limitNeedsRearm: false,
    limitArmed: false,
  };
  state.zones.push(zone);
  reconcileSiIceOverlappingZones(state, params.formedMs);
  const kept = state.zones.find((z) => z.id === zone.id);
  if (kept) {
    const hasBuyers = siIceZoneHasStoppingBid(state, kept, params.formedMs);
    applySiIceBiasFromZone(state, kept, params.formedMs, hasBuyers);
  }
  return kept ?? zone;
}

/**
 * Ставит первую лимитку после подтверждённого выхода из зоны.
 */
function armSiIceLimitForZone(state: SiIceState, zone: SiIceZone, timeMs: number): void {
  if (zone.outcome !== 'open' || zone.limitArmed) return;
  if (state.pendings.some((pending) => pending.zoneId === zone.id)) return;
  if (zone.entrySide === 'long' && !siIceAllowLongEntry(state, zone, timeMs)) {
    zone.limitArmed = true;
    zone.limitNeedsRearm = true;
    zone.endMs = Math.max(zone.endMs, timeMs);
    zone.reason = appendSiIceReasonPart(
      zone.reason,
      `свеча закрылась выше ${zone.high}, но long не ставим: bias short · нет останавливающего Bid на поддержке`,
      timeMs,
    );
    return;
  }
  zone.limitArmed = true;
  zone.limitNeedsRearm = false;
  zone.endMs = Math.max(zone.endMs, timeMs);
  zone.reason = appendSiIceReasonPart(
    zone.reason,
    zone.kind === 'resistance'
      ? `свеча закрылась ниже ${zone.low} (выход из зоны) → лимитка short @ ${zone.entryPrice}`
      : `свеча закрылась выше ${zone.high} (выход из зоны) → лимитка long @ ${zone.entryPrice}`,
    timeMs,
  );
  replaceSiIcePendingForZone(state, zone, timeMs);
}

/**
 * Снимает pending по зоне и ставит новую лимитку после flip.
 */
function replaceSiIcePendingForZone(
  state: SiIceState,
  zone: SiIceZone,
  timeMs: number,
): void {
  state.pendings = state.pendings.filter((pending) => pending.zoneId !== zone.id);
  const tpPlan =
    zone.entrySide === 'short'
      ? calcSiIceShortTp(
          zone.entryPrice,
          zone.high,
          zone.swingRefPrice,
          findSiIceSupportBelow(state.zones, zone.entryPrice),
        )
      : calcSiIceLongTp(
          zone.entryPrice,
          zone.low,
          zone.swingRefPrice,
          findSiIceResistanceAbove(state.zones, zone.entryPrice),
        );
  state.pendings.push({
    zoneId: zone.id,
    side: zone.entrySide,
    price: zone.entryPrice,
    createdMs: timeMs,
    takeProfitPrice: tpPlan?.price ?? null,
    takeProfitNote: tpPlan?.note ?? null,
    reason: zone.reason,
  });
}

/**
 * Синхронизация айсов (≥500) с realtime ice V2 (для squeeze-confirm и eat-зон).
 */
export function syncSiIceAppearances(
  state: SiIceState,
  levels: readonly {
    side: 'bid' | 'ask';
    price: number;
    volume: number;
    appearedAtMs: number;
  }[],
  playheadMs: number,
): void {
  for (const level of levels) {
    if (!(level.volume >= SI_ICE_MIN_VOLUME)) continue;
    if (!(level.appearedAtMs > 0) || level.appearedAtMs > playheadMs) continue;
    const key = `${level.side}|${level.price}|${level.appearedAtMs}`;
    if (state.ices.has(key)) continue;
    state.ices.set(key, {
      key,
      side: level.side,
      price: level.price,
      volume: level.volume,
      appearedAtMs: level.appearedAtMs,
    });
  }
}

/**
 * Проедание Bid-айсов после подъёма → resistance на swing high.
 */
export function maybeEmitSiIceBidEatZone(state: SiIceState, timeMs: number, price: number): void {
  const recentBids = [...state.ices.values()].filter(
    (i) =>
      i.side === 'bid' &&
      timeMs - i.appearedAtMs <= SI_ICE_APPEARANCE_TTL_MS &&
      i.appearedAtMs <= timeMs &&
      price < i.price - SI_ICE_POINT,
  );
  if (recentBids.length === 0) return;
  const oldest = recentBids.reduce((a, b) => (a.appearedAtMs < b.appearedAtMs ? a : b));
  const key = `bid-eat|${oldest.appearedAtMs}|${oldest.price}`;
  if (state.firedBuckets.has(key)) return;
  const swingHigh = siIceSwingHigh(state.path, timeMs, timeMs - oldest.appearedAtMs + 1_000);
  if (swingHigh == null || !(swingHigh > oldest.price)) return;
  state.firedBuckets.add(key);
  const swingLow = siIceSwingLow(state.path, oldest.appearedAtMs, SI_ICE_SWING_LOOKBACK_MS);
  const zoneHigh = siIceCeilZonePrice(swingHigh);
  const zoneLow = zoneHigh - SI_ICE_ZONE_WIDTH_PTS;
  emitSiIceResistanceZone(state, {
    formedMs: timeMs,
    high: swingHigh,
    swingLow,
    source: 'bid-eat',
    reason: formatSiIceReasonParts(timeMs, [
      `Проедание Bid-айсов (напр. B ${Math.round(oldest.volume)} @ ${oldest.price})`,
      `хай хода ${swingHigh} → зона продавца ${zoneLow}–${zoneHigh}, short −${SI_ICE_LIMIT_OFFSET_PTS}п`,
    ]),
  });
}

/**
 * Проедание Ask после спуска → support на swing low.
 */
export function maybeEmitSiIceAskEatZone(state: SiIceState, timeMs: number, price: number): void {
  const recentAsks = [...state.ices.values()].filter(
    (i) =>
      i.side === 'ask' &&
      timeMs - i.appearedAtMs <= SI_ICE_APPEARANCE_TTL_MS &&
      i.appearedAtMs <= timeMs &&
      price > i.price + SI_ICE_POINT,
  );
  if (recentAsks.length === 0) return;
  const oldest = recentAsks.reduce((a, b) => (a.appearedAtMs < b.appearedAtMs ? a : b));
  const key = `ask-eat|${oldest.appearedAtMs}|${oldest.price}`;
  if (state.firedBuckets.has(key)) return;
  const swingLow = siIceSwingLow(state.path, timeMs, timeMs - oldest.appearedAtMs + 1_000);
  if (swingLow == null || !(swingLow < oldest.price)) return;
  state.firedBuckets.add(key);
  const swingHigh = siIceSwingHigh(state.path, oldest.appearedAtMs, SI_ICE_SWING_LOOKBACK_MS);
  const zoneLow = siIceFloorZonePrice(swingLow);
  const zoneHigh = zoneLow + SI_ICE_ZONE_WIDTH_PTS;
  emitSiIceSupportZone(state, {
    formedMs: timeMs,
    low: swingLow,
    swingHigh,
    source: 'ask-eat',
    reason: formatSiIceReasonParts(timeMs, [
      `Проедание Ask-айсов (напр. A ${Math.round(oldest.volume)} @ ${oldest.price})`,
      `лой хода ${swingLow} → зона поддержки ${zoneLow}–${zoneHigh}, long +${SI_ICE_LIMIT_OFFSET_PTS}п`,
    ]),
  });
}

/**
 * Отскок от Ask (перестали проедать, отталкиваемся) → resistance + bias short.
 * Зеркало ask-eat: хай подошёл к Ask, но не проел, цена ушла вниз.
 */
export function maybeEmitSiIceAskProtectZone(state: SiIceState, timeMs: number, price: number): void {
  const recentAsks = [...state.ices.values()].filter(
    (i) =>
      i.side === 'ask' &&
      timeMs - i.appearedAtMs <= SI_ICE_APPEARANCE_TTL_MS &&
      i.appearedAtMs <= timeMs,
  );
  if (recentAsks.length === 0) return;

  for (const ask of recentAsks) {
    const eatKey = `ask-eat|${ask.appearedAtMs}|${ask.price}`;
    if (state.firedBuckets.has(eatKey)) continue;
    const protectKey = `ask-protect|${ask.appearedAtMs}|${ask.price}`;
    if (state.firedBuckets.has(protectKey)) continue;

    const lookback = Math.min(timeMs - ask.appearedAtMs + 1_000, SI_ICE_APPEARANCE_TTL_MS);
    const pathMax = siIceSwingHigh(state.path, timeMs, lookback);
    if (pathMax == null) continue;
    // Уже проели Ask — это ask-eat, не protect
    if (pathMax >= ask.price + SI_ICE_POINT) continue;
    // Хай должен подойти к Ask (отскок, а не «далеко снизу»)
    if (ask.price - pathMax > SI_ICE_NEAR_ICE_PTS * SI_ICE_POINT) continue;
    // Цена всё ещё под Ask
    if (!(price < ask.price - SI_ICE_POINT)) continue;
    // Откат от хая у Ask — подтверждение отскока
    if (pathMax - price < SI_ICE_ASK_BOUNCE_PULLBACK_PTS * SI_ICE_POINT) continue;

    state.firedBuckets.add(protectKey);
    const swingLow = siIceSwingLow(state.path, timeMs, lookback);
    // Зона от хая хода (не от цены Ask — Ask только подтверждение отскока)
    const high = pathMax;
    const zoneHigh = siIceCeilZonePrice(high);
    const zoneLow = zoneHigh - SI_ICE_ZONE_WIDTH_PTS;
    emitSiIceResistanceZone(state, {
      formedMs: timeMs,
      high,
      swingLow,
      source: 'ask-protect',
      reason: formatSiIceReasonParts(timeMs, [
        `Отскок от Ask (перестали проедать): A ${Math.round(ask.volume)} @ ${ask.price}`,
        `хай хода ${pathMax} → зона продавца ${zoneLow}–${zoneHigh}, short −${SI_ICE_LIMIT_OFFSET_PTS}п · bias → short`,
      ]),
    });
    return;
  }
}

/**
 * Отскок от Bid (не проели, оттолкнулись вверх) → support.
 * Зеркало ask-protect.
 */
export function maybeEmitSiIceBidProtectZone(state: SiIceState, timeMs: number, price: number): void {
  const recentBids = [...state.ices.values()].filter(
    (i) =>
      i.side === 'bid' &&
      timeMs - i.appearedAtMs <= SI_ICE_APPEARANCE_TTL_MS &&
      i.appearedAtMs <= timeMs,
  );
  if (recentBids.length === 0) return;

  for (const bid of recentBids) {
    const eatKey = `bid-eat|${bid.appearedAtMs}|${bid.price}`;
    if (state.firedBuckets.has(eatKey)) continue;
    const protectKey = `bid-protect|${bid.appearedAtMs}|${bid.price}`;
    if (state.firedBuckets.has(protectKey)) continue;

    const lookback = Math.min(timeMs - bid.appearedAtMs + 1_000, SI_ICE_APPEARANCE_TTL_MS);
    const pathMin = siIceSwingLow(state.path, timeMs, lookback);
    if (pathMin == null) continue;
    // Уже проели Bid — это bid-eat, не protect
    if (pathMin <= bid.price - SI_ICE_POINT) continue;
    // Лой должен подойти к Bid (отскок, а не «далеко сверху»)
    if (pathMin - bid.price > SI_ICE_NEAR_ICE_PTS * SI_ICE_POINT) continue;
    // Цена всё ещё над Bid
    if (!(price > bid.price + SI_ICE_POINT)) continue;
    // Отскок вверх от лоя у Bid
    if (price - pathMin < SI_ICE_BID_BOUNCE_PULLBACK_PTS * SI_ICE_POINT) continue;

    state.firedBuckets.add(protectKey);
    const swingHigh = siIceSwingHigh(state.path, timeMs, lookback);
    const low = pathMin;
    const zoneLow = siIceFloorZonePrice(low);
    const zoneHigh = zoneLow + SI_ICE_ZONE_WIDTH_PTS;
    emitSiIceSupportZone(state, {
      formedMs: timeMs,
      low,
      swingHigh,
      source: 'bid-protect',
      reason: formatSiIceReasonParts(timeMs, [
        `Отскок от Bid (не проели): B ${Math.round(bid.volume)} @ ${bid.price}`,
        `лой хода ${pathMin} → зона поддержки ${zoneLow}–${zoneHigh}, long +${SI_ICE_LIMIT_OFFSET_PTS}п`,
      ]),
    });
    return;
  }
}

/**
 * Добавляет принт в size-бакет.
 */
export function addSiIceSizePrint(
  state: SiIceState,
  timeMs: number,
  price: number,
  volume: number,
  side: 'buy' | 'sell',
): void {
  if (!(volume > 0) || !(price > 0)) return;
  const startMs = Math.floor(timeMs / SI_ICE_AGGREGATE_MS) * SI_ICE_AGGREGATE_MS;
  const key = `${startMs}|${side}`;
  const existing = state.buckets.get(key);
  if (!existing) {
    state.buckets.set(key, {
      startMs,
      side,
      qty: volume,
      minPrice: price,
      maxPrice: price,
      count: 1,
      endMs: timeMs,
    });
    return;
  }
  existing.qty += volume;
  existing.minPrice = Math.min(existing.minPrice, price);
  existing.maxPrice = Math.max(existing.maxPrice, price);
  existing.count += 1;
  existing.endMs = Math.max(existing.endMs, timeMs);
}

/**
 * Закрывает бакеты до playhead.
 * Зону/лимитку — только при подтверждении (круглый и/или айс);
 * любой squeeze ≥500 пишется в lastSqueeze (на график / историю; не выход).
 */
export function finalizeSiIceSizeBuckets(state: SiIceState, playheadMs: number): void {
  for (const [key, bucket] of state.buckets) {
    if (bucket.endMs + SI_ICE_AGGREGATE_MS > playheadMs) continue;
    state.buckets.delete(key);
    if (state.firedBuckets.has(key)) continue;
    if (!(bucket.qty >= SI_ICE_MIN_VOLUME)) continue;
    state.firedBuckets.add(key);
    if (!isSiIceSessionMs(bucket.endMs)) continue;

    const confirm = siIceSqueezeOpenConfirm(state, bucket);
    const pts = Math.round((bucket.maxPrice - bucket.minPrice) / SI_ICE_POINT);
    const squeezeEvent: SiIceSqueezeEvent = {
      side: bucket.side,
      endMs: bucket.endMs,
      minPrice: bucket.minPrice,
      maxPrice: bucket.maxPrice,
      qty: bucket.qty,
      count: bucket.count,
      openedZone: confirm.ok,
      confirmNote: confirm.ok ? confirm.note : null,
    };
    state.lastSqueeze = squeezeEvent;
    state.squeezes.push(squeezeEvent);

    if (!confirm.ok) continue;

    const candle = siIceCandleExtremesAt(state, bucket.endMs);

    if (bucket.side === 'sell') {
      // Resistance от хая 15с-свечи, не от maxPrice кластера
      const high = candle?.high ?? bucket.maxPrice;
      const zoneHigh = siIceCeilZonePrice(high);
      const zoneLow = zoneHigh - SI_ICE_ZONE_WIDTH_PTS;
      const swingLow = siIceSwingLow(state.path, bucket.endMs, SI_ICE_SWING_LOOKBACK_MS);
      emitSiIceResistanceZone(state, {
        formedMs: bucket.endMs,
        high,
        swingLow,
        source: 'squeeze',
        reason: formatSiIceReasonParts(bucket.endMs, [
          `SELL SQUEEZE ${bucket.maxPrice} → ${bucket.minPrice} (−${pts} PT), Size ${Math.round(bucket.qty)} · ×${bucket.count}`,
          confirm.note,
          `хай свечи ${high} → зона сопротивления ${zoneLow}–${zoneHigh}, short −${SI_ICE_LIMIT_OFFSET_PTS}п`,
        ]),
      });
    } else {
      // Support от лоя 15с-свечи, не от minPrice кластера
      const low = candle?.low ?? bucket.minPrice;
      const zoneLow = siIceFloorZonePrice(low);
      const zoneHigh = zoneLow + SI_ICE_ZONE_WIDTH_PTS;
      const swingHigh = siIceSwingHigh(state.path, bucket.endMs, SI_ICE_SWING_LOOKBACK_MS);
      emitSiIceSupportZone(state, {
        formedMs: bucket.endMs,
        low,
        swingHigh,
        source: 'squeeze',
        reason: formatSiIceReasonParts(bucket.endMs, [
          `BUY SQUEEZE ${bucket.minPrice} → ${bucket.maxPrice} (+${pts} PT), Size ${Math.round(bucket.qty)} · ×${bucket.count}`,
          confirm.note,
          `лой свечи ${low} → зона поддержки ${zoneLow}–${zoneHigh}, long +${SI_ICE_LIMIT_OFFSET_PTS}п`,
        ]),
      });
    }
  }
}

/** Результат обработки принта / playhead для движка. */
export interface SiIceTradeSignal {
  /** Открыть позицию */
  open?: {
    side: 'long' | 'short';
    entryMs: number;
    entryPrice: number;
    takeProfitPrice: number;
    /** Текст тейка для выхода */
    takeProfitNote: string;
    stopPrice: number;
    reason: string;
    zoneId: string;
  };
  /** Закрыть по тейку / FLIP */
  close?: {
    exitMs: number;
    exitPrice: number;
    reason: 'TP' | 'FLIP' | 'EOD' | 'SL';
    note: string;
  };
  /** Отменённые zoneId */
  cancelledZoneIds: string[];
}

/**
 * Обновляет endMs открытых зон и снимает pending при уходе цены от заявки
 * (≥ {@link SI_ICE_CANCEL_BREAK_PTS} п. от entry — это не «зона», а порог отмены).
 *
 * Зона остаётся `open`; лимитку снова ставим только при ретесте **тела** зоны
 * ({@link maybeRearmSiIceLimits}), не пока цена гуляет в зоне пробоя выше/ниже.
 */
export function updateSiIcePendingsOnPrice(
  state: SiIceState,
  timeMs: number,
  price: number,
): string[] {
  const cancelled: string[] = [];
  for (const zone of state.zones) {
    if (zone.outcome === 'open') {
      zone.endMs = Math.max(zone.endMs, timeMs);
    }
  }

  const still: SiIcePendingLimit[] = [];
  for (const pending of state.pendings) {
    const breakPts = SI_ICE_CANCEL_BREAK_PTS * SI_ICE_POINT;
    const away =
      pending.side === 'short'
        ? price < pending.price - breakPts
        : price > pending.price + breakPts;
    if (away) {
      cancelled.push(pending.zoneId);
      const zone = state.zones.find((z) => z.id === pending.zoneId);
      if (zone && zone.outcome === 'open') {
        zone.limitNeedsRearm = true;
        const threshold =
          pending.side === 'short' ? pending.price - breakPts : pending.price + breakPts;
        zone.reason = appendSiIceReasonPart(
          zone.reason,
          `лимитка снята: цена ушла от заявки @ ${price} (порог ${threshold})`,
          timeMs,
        );
        zone.endMs = Math.max(zone.endMs, timeMs);
      }
      continue;
    }
    still.push(pending);
  }
  state.pendings = still;
  return cancelled;
}

/**
 * Ретест тела open-зоны после снятия лимитки → снова ±10п.
 * Long: цена снова в/у поддержки (≤ high), не «ретест» на +40п в зоне пробоя.
 * Short: зеркально (≥ low).
 */
export function maybeRearmSiIceLimits(
  state: SiIceState,
  timeMs: number,
  price: number,
): void {
  if (!Number.isFinite(price) || !(price > 0)) return;
  for (const zone of state.zones) {
    if (zone.outcome !== 'open' || !zone.limitNeedsRearm) continue;
    if (state.pendings.some((pending) => pending.zoneId === zone.id)) {
      zone.limitNeedsRearm = false;
      continue;
    }
    const inZoneBody =
      zone.entrySide === 'long'
        ? price <= zone.high + SI_ICE_POINT && price >= zone.low - SI_ICE_POINT
        : price >= zone.low - SI_ICE_POINT && price <= zone.high + SI_ICE_POINT;
    if (!inZoneBody) continue;
    if (zone.entrySide === 'long' && !siIceAllowLongEntry(state, zone, timeMs)) {
      zone.endMs = Math.max(zone.endMs, timeMs);
      zone.reason = appendSiIceReasonPart(
        zone.reason,
        `ретест ${zone.low}–${zone.high}, но long не ставим: bias short · нет Bid`,
        timeMs,
      );
      continue;
    }
    zone.limitNeedsRearm = false;
    zone.endMs = Math.max(zone.endMs, timeMs);
    zone.reason = appendSiIceReasonPart(
      zone.reason,
      `ретест зоны ${zone.low}–${zone.high} → лимитка снова ${zone.entrySide} @ ${zone.entryPrice}`,
      timeMs,
    );
    replaceSiIcePendingForZone(state, zone, timeMs);
  }
}

/**
 * Проверяет fill лимитки по принту (только в сессии 09:30–19:00 MSK).
 */
export function tryFillSiIcePending(
  state: SiIceState,
  timeMs: number,
  price: number,
): SiIceTradeSignal['open'] | null {
  if (!isSiIceSessionMs(timeMs)) return null;
  if (timeMs - state.lastEntryMs < SI_ICE_DEBOUNCE_MS) return null;

  for (let i = 0; i < state.pendings.length; i += 1) {
    const pending = state.pendings[i]!;
    const hit =
      pending.side === 'short' ? price >= pending.price - 1e-9 : price <= pending.price + 1e-9;
    if (!hit) continue;

    const zone = state.zones.find((z) => z.id === pending.zoneId);
    if (pending.side === 'long' && zone && !siIceAllowLongEntry(state, zone, timeMs)) {
      // Не входим в long против short-bias без Bid — лимитку снимаем
      state.pendings.splice(i, 1);
      if (zone.outcome === 'open') {
        zone.limitNeedsRearm = true;
        zone.reason = appendSiIceReasonPart(
          zone.reason,
          `fill long отклонён: bias short · нет останавливающего Bid`,
          timeMs,
        );
        zone.endMs = Math.max(zone.endMs, timeMs);
      }
      continue;
    }

    state.pendings.splice(i, 1);
    if (zone && zone.outcome === 'open') {
      /** Fill ≠ конец зоны — продлеваем, пока не проедят. */
      zone.endMs = Math.max(zone.endMs, timeMs);
      zone.limitNeedsRearm = false;
      zone.reason = appendSiIceReasonPart(
        zone.reason,
        `лимитка ${pending.side} взята @ ${pending.price}`,
        timeMs,
      );
    }
    state.lastEntryMs = timeMs;
    const tpPlan =
      pending.takeProfitPrice != null && Number.isFinite(pending.takeProfitPrice)
        ? {
            price: pending.takeProfitPrice,
            note:
              pending.takeProfitNote ??
              `Тейк @ ${pending.takeProfitPrice}`,
          }
        : pending.side === 'short'
          ? calcSiIceShortTp(
              pending.price,
              zone?.high ?? pending.price,
              zone?.swingRefPrice ?? null,
              findSiIceSupportBelow(state.zones, pending.price),
            )
          : calcSiIceLongTp(
              pending.price,
              zone?.low ?? pending.price,
              zone?.swingRefPrice ?? null,
              findSiIceResistanceAbove(state.zones, pending.price),
            );
    /** Логический стоп = противоположный край зоны (для MTM/отображения, ордер не ставим). */
    const stop =
      zone != null
        ? pending.side === 'short'
          ? zone.high + SI_ICE_LIMIT_OFFSET_PTS
          : zone.low - SI_ICE_LIMIT_OFFSET_PTS
        : pending.side === 'short'
          ? pending.price + SI_ICE_ZONE_WIDTH_PTS
          : pending.price - SI_ICE_ZONE_WIDTH_PTS;
    return {
      side: pending.side,
      entryMs: timeMs,
      entryPrice: pending.price,
      // Нет противоположной зоны — без ценового тейка (ждём формирование зоны → FLIP)
      takeProfitPrice: tpPlan?.price ?? Number.POSITIVE_INFINITY,
      takeProfitNote:
        tpPlan?.note ?? 'Выход: ждём противоположную зону (не % хода)',
      stopPrice: stop,
      reason: pending.reason,
      zoneId: pending.zoneId,
    };
  }
  return null;
}

/**
 * Тейк по цене (только если задан конечный уровень у противоположной зоны).
 */
export function trySiIceTakeProfit(
  side: 'long' | 'short',
  takeProfitPrice: number,
  timeMs: number,
  price: number,
  note?: string,
): SiIceTradeSignal['close'] | null {
  if (!Number.isFinite(takeProfitPrice)) return null;
  const hit = side === 'short' ? price <= takeProfitPrice + 1e-9 : price >= takeProfitPrice - 1e-9;
  if (!hit) return null;
  return {
    exitMs: timeMs,
    exitPrice: takeProfitPrice,
    reason: 'TP',
    note: note ?? `Тейк @ ${takeProfitPrice}`,
  };
}

/**
 * Ценовой стоп по касанию — **не** используем.
 * Стоп только когда свеча **закрылась** за зоной ({@link trySiIceEntryZoneBroken}).
 * Оставлено для совместимости тестов/отображения stopPrice — всегда null.
 */
export function trySiIceStopLoss(
  _side: 'long' | 'short',
  _stopPrice: number,
  _timeMs: number,
  _price: number,
): SiIceTradeSignal['close'] | null {
  return null;
}

/**
 * Логический стоп: зону входа проели (свеча закрылась за границей).
 */
export function trySiIceEntryZoneBroken(
  state: SiIceState,
  zoneId: string | undefined,
  positionSide: 'long' | 'short',
  entryMs: number,
  timeMs: number,
  price: number,
): SiIceTradeSignal['close'] | null {
  if (!zoneId) return null;
  const zone = state.zones.find((z) => z.id === zoneId);
  if (!zone || zone.outcome !== 'broken') return null;
  if (zone.endMs < entryMs) return null;
  const expectKind: SiIceZoneKind = positionSide === 'short' ? 'resistance' : 'support';
  if (zone.kind !== expectKind) return null;
  return {
    exitMs: timeMs,
    exitPrice: price,
    reason: 'SL',
    note: `Стоп: зону входа проели (${zone.low}–${zone.high})`,
  };
}

/**
 * Логический выход: отскок от айсов после входа.
 * Long → ask-protect (отскок от Ask); short → поддержка с останавливающим Bid.
 * Squeeze / голый ask-eat / resistance без protect — не выход.
 */
export function trySiIceLogicFlip(
  state: SiIceState,
  positionSide: 'long' | 'short',
  entryMs: number,
  timeMs: number,
  price: number,
): SiIceTradeSignal['close'] | null {
  if (positionSide === 'long') {
    const found = state.zones.find(
      (z) =>
        z.kind === 'resistance' &&
        z.source === 'ask-protect' &&
        z.formedMs >= entryMs &&
        z.formedMs <= timeMs,
    );
    if (!found) return null;
    return {
      exitMs: timeMs,
      exitPrice: price,
      reason: 'FLIP',
      note: `Выход: отскок от Ask (long-сценарий закрыт)\n${found.reason}`,
    };
  }

  const found = state.zones.find(
    (z) =>
      z.kind === 'support' &&
      z.formedMs >= entryMs &&
      z.formedMs <= timeMs &&
      siIceZoneHasStoppingBid(state, z, timeMs),
  );
  if (!found) return null;
  return {
    exitMs: timeMs,
    exitPrice: price,
    reason: 'FLIP',
    note: `Выход: отскок от Bid / поддержка с покупателями\n${found.reason}`,
  };
}

/**
 * Конец сессии → выход.
 */
export function trySiIceSessionEnd(
  timeMs: number,
  price: number,
): SiIceTradeSignal['close'] | null {
  if (isSiIceSessionMs(timeMs)) return null;
  return {
    exitMs: timeMs,
    exitPrice: price,
    reason: 'EOD',
    note: 'Конец сессии (~19:00 MSK) — выход',
  };
}

/**
 * Open-time 15с-свечи, ms.
 */
export function siIceZoneCandleStartMs(timeMs: number): number {
  const step = SI_ICE_ZONE_CANDLE_SEC * 1000;
  return Math.floor(timeMs / step) * step;
}

/**
 * Low/high 15с-свечи, в которую попал timeMs (из zoneCandle или path).
 * Для squeeze-зон: support от лоя свечи, resistance от хая — не от границ кластера.
 */
export function siIceCandleExtremesAt(
  state: SiIceState,
  timeMs: number,
): { low: number; high: number } | null {
  if (!(timeMs > 0)) return null;
  const startMs = siIceZoneCandleStartMs(timeMs);
  const endMs = startMs + SI_ICE_ZONE_CANDLE_SEC * 1000;
  const current = state.zoneCandle;
  if (current && current.startMs === startMs) {
    return { low: current.low, high: current.high };
  }
  let low: number | null = null;
  let high: number | null = null;
  for (const point of state.path) {
    if (point.timeMs < startMs || point.timeMs >= endMs) continue;
    low = low == null ? point.price : Math.min(low, point.price);
    high = high == null ? point.price : Math.max(high, point.price);
  }
  if (low == null || high == null) return null;
  return { low, high };
}

/**
 * Первая 15с-свеча, которая целиком после появления зоны (не свеча формирования).
 */
export function siIceFirstArmCandleStartMs(formedMs: number): number {
  return siIceZoneCandleStartMs(formedMs) + SI_ICE_ZONE_CANDLE_SEC * 1000;
}

/**
 * Выход из зоны закрытием свечи (open ещё в зоне / на краю, close за ней).
 * Одного проедания айса / нахождения цены снаружи недостаточно.
 */
export function siIceCandleExitsZone(
  zone: Pick<SiIceZone, 'kind' | 'low' | 'high'>,
  candle: Pick<SiIceZoneCandle, 'open' | 'close'>,
): boolean {
  if (zone.kind === 'resistance') {
    return candle.open >= zone.low - 1e-9 && candle.close < zone.low - 1e-9;
  }
  return candle.open <= zone.high + 1e-9 && candle.close > zone.high + 1e-9;
}

/**
 * Закрытие 15с-свечи:
 * 1) полный выход закрытием (после свечи формирования) → arm лимитки;
 * 2) проедание против зоны → broken + стоп позиции.
 */
export function invalidateSiIceZonesOnCandleClose(
  state: SiIceState,
  candle: SiIceZoneCandle,
): void {
  const candleEndMs = candle.startMs + SI_ICE_ZONE_CANDLE_SEC * 1000;
  for (const zone of state.zones) {
    if (zone.outcome !== 'open') continue;
    if (candleEndMs <= zone.formedMs) continue;

    const canArm =
      !zone.limitArmed && candle.startMs >= siIceFirstArmCandleStartMs(zone.formedMs);

    if (zone.kind === 'resistance') {
      if (canArm && siIceCandleExitsZone(zone, candle)) {
        armSiIceLimitForZone(state, zone, candleEndMs);
        continue;
      }
      if (candle.close > zone.high + 1e-9) {
        zone.outcome = 'broken';
        zone.limitNeedsRearm = false;
        zone.endMs = Math.max(zone.endMs, candleEndMs);
        zone.reason = appendSiIceReasonPart(
          zone.reason,
          `зона неактуальна: свеча закрылась выше ${zone.high} (close ${candle.close})`,
          candleEndMs,
        );
        state.pendings = state.pendings.filter((pending) => pending.zoneId !== zone.id);
      }
      continue;
    }

    if (canArm && siIceCandleExitsZone(zone, candle)) {
      armSiIceLimitForZone(state, zone, candleEndMs);
      continue;
    }
    if (candle.close < zone.low - 1e-9) {
      zone.outcome = 'broken';
      zone.limitNeedsRearm = false;
      zone.endMs = Math.max(zone.endMs, candleEndMs);
      zone.reason = appendSiIceReasonPart(
        zone.reason,
        `зона неактуальна: свеча закрылась ниже ${zone.low} (close ${candle.close})`,
        candleEndMs,
      );
      state.pendings = state.pendings.filter((pending) => pending.zoneId !== zone.id);
    }
  }
}

/**
 * Обновляет 15с-свечу; при смене бакета закрывает предыдущую и инвалидирует зоны.
 */
export function updateSiIceZoneCandle(
  state: SiIceState,
  timeMs: number,
  price: number,
): void {
  if (!(price > 0) || !Number.isFinite(price) || !(timeMs > 0)) return;
  const startMs = siIceZoneCandleStartMs(timeMs);
  const current = state.zoneCandle;
  if (!current || current.startMs !== startMs) {
    if (current) {
      invalidateSiIceZonesOnCandleClose(state, current);
    }
    state.zoneCandle = {
      startMs,
      open: price,
      high: price,
      low: price,
      close: price,
    };
    return;
  }
  current.high = Math.max(current.high, price);
  current.low = Math.min(current.low, price);
  current.close = price;
}

/**
 * Полный шаг по принту (без открытия позиции — это делает engine).
 */
export function ingestSiIcePrint(
  state: SiIceState,
  timeMs: number,
  price: number,
  volume: number,
  side: 'buy' | 'sell',
): void {
  pushPath(state, timeMs, price);
  updateSiIceZoneCandle(state, timeMs, price);
  addSiIceSizePrint(state, timeMs, price, volume, side);
  finalizeSiIceSizeBuckets(state, timeMs);
  maybeEmitSiIceBidEatZone(state, timeMs, price);
  maybeEmitSiIceAskEatZone(state, timeMs, price);
  maybeEmitSiIceAskProtectZone(state, timeMs, price);
  maybeEmitSiIceBidProtectZone(state, timeMs, price);
  updateSiIcePendingsOnPrice(state, timeMs, price);
  maybeRearmSiIceLimits(state, timeMs, price);
}

/**
 * Зоны → боксы графика (+ reason для клика).
 * Open без явного конца тянем до playhead (вправо), иначе бокс схлопывается в точку старта.
 */
export function mapSiIceZonesToBoxes(
  zones: readonly SiIceZone[],
  playheadMs?: number,
): readonly {
  timeFromSec: number;
  timeToSec: number;
  barSec: number;
  high: number;
  low: number;
  outcome: SiIceZoneOutcome;
  reason: string;
  kind: SiIceZoneKind;
  id: string;
}[] {
  const playhead =
    playheadMs != null && Number.isFinite(playheadMs) && playheadMs > 0 ? playheadMs : null;
  return zones.map((z) => {
    const formedMs = z.formedMs;
    let endMs = Math.max(z.endMs, formedMs);
    if (z.outcome === 'open' && playhead != null) {
      endMs = Math.max(endMs, playhead);
    }
    return {
      timeFromSec: Math.floor(formedMs / 1000),
      timeToSec: Math.floor(endMs / 1000),
      barSec: SI_ICE_ZONE_CANDLE_SEC,
      high: z.high,
      low: z.low,
      outcome: z.outcome,
      reason: z.reason,
      kind: z.kind,
      id: z.id,
    };
  });
}

/**
 * Список зон (копия).
 */
export function listSiIceZones(state: SiIceState): readonly SiIceZone[] {
  return state.zones.map((z) => ({ ...z }));
}

/**
 * История squeeze ≥500 (копия) — маркеры L/S на графике.
 */
export function listSiIceSqueezes(state: SiIceState): readonly SiIceSqueezeEvent[] {
  return state.squeezes.map((s) => ({ ...s }));
}
