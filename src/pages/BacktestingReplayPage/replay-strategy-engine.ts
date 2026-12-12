// @ts-nocheck
import type { ReplayTimelineEvent } from './replay-api';
import { replayEventTimeMs } from './replay-map';
import {
  LARGE_FLOW_CONFIRM_MS,
  LARGE_FLOW_DEBOUNCE_MS,
  addToLargeFlowBucket,
  calcLargeFlowStopTp,
  createLargeFlowState,
  finalizeLargeFlowBuckets,
  isLargeFlowConfirmOk,
  largeFlowCandleAt,
  resetLargeFlowState,
  updateLargeFlowCandle,
  updateLargeFlowPendingPath,
  type LargeFlowBucket,
  type LargeFlowState,
} from './replay-strategy-large-flow';
import {
  IMBALANCE_DEBOUNCE_MS,
  IMBALANCE_MAX_RR,
  addToImbalanceBucket,
  armImbalancePending,
  calcImbalanceRr,
  createImbalanceState,
  finalizeImbalanceBuckets,
  listImbalanceZones,
  processImbalanceCandleTransition,
  resetImbalanceState,
  updateImbalanceCandle,
  type ImbalanceBreakoutSignal,
  type ImbalanceBucket,
  type ImbalanceState,
  type ImbalanceZone,
} from './replay-strategy-imbalance';
import {
  TRENDLINE_CONT_BUSY_MS,
  TRENDLINE_CONT_FK_SEC,
  TRENDLINE_CONT_MIN_RR,
  TRENDLINE_CONT_RR2,
  TRENDLINE_CONT_SKIP_HOURS_MSK,
  averageTrendlineContEntry,
  createTrendlineContState,
  recalcTrendlineContTp,
  resetTrendlineContRuntime,
  resetTrendlineContState,
  setTrendlineContCandles,
  takeTrendlineContSignal,
  type TrendlineContLineFilter,
  type TrendlineContSignal,
  type TrendlineContState,
} from './replay-strategy-trendline-cont';
import type { BacktestingTest3Candle } from '../BacktestingTest3Page/backtesting-test3-atrp';
import {
  createSiIceState,
  consumeSiIceLastSqueeze,
  ingestSiIcePrint,
  listSiIceSqueezes,
  listSiIceZones,
  resetSiIceState,
  syncSiIceAppearances,
  syncSiIceTwapBackgrounds,
  tryFillSiIcePending,
  trySiIceEntryZoneBroken,
  trySiIceLogicFlip,
  trySiIceSessionEnd,
  trySiIceTakeProfit,
  type SiIceSqueezeEvent,
  type SiIceState,
  type SiIceTwapBackground,
  type SiIceZone,
} from './replay-strategy-si-ice';
import {
  createTapeIceBounceState,
  resetTapeIceBounceState,
  stepTapeIceBounceTracker,
  tapeIceBounceCanFill,
  tapeIceBounceEntryReason,
  tapeIceBounceHitStop,
  tapeIceBounceIsOpposite,
  tapeIceBouncePendingMatchesIce,
  tapeIceBounceSignalFromIce,
  tapeIceBounceStopFillPrice,
  tapeIceBounceTakerFeePrice,
  TAPE_ICE_BOUNCE_STOP_SLIPPAGE_POINTS,
  type TapeIceBounceState,
} from './replay-strategy-tape-ice-bounce';

/** Сделка с ценой для стратегии. */
export interface ReplayStrategyPrint {
  /** Время, ms */
  time: number;
  /** Цена */
  price: number;
  /** Объём */
  volume: number;
  /** Сторона */
  side: 'buy' | 'sell';
}

/** Идентификатор стратегии в реплее. */
export type ReplayStrategyId =
  | 'off'
  | 'absorb'
  | 'dual'
  | 'largeFlow'
  | 'imbalance'
  | 'imbalanceRr'
  | 'siIce'
  | 'tapeIceBounce'
  | 'trendlineCont'
  | 'trendlineHigh'
  | 'trendlineContRr2'
  | 'trendlineContRr2Skip';

/**
 * Семейство Imbalance (зоны / trail).
 */
export function isImbalanceStrategyId(id: ReplayStrategyId): boolean {
  return id === 'imbalance' || id === 'imbalanceRr';
}

/**
 * Стратегия SI ice / squeeze / зоны.
 */
export function isSiIceStrategyId(id: ReplayStrategyId): boolean {
  return id === 'siIce';
}

/**
 * Стратегия отскока от tape-айсберга ≥10k (CNYRUB).
 */
export function isTapeIceBounceStrategyId(id: ReplayStrategyId): boolean {
  return id === 'tapeIceBounce';
}

/**
 * Стратегия продолжения наклонки (touch-entry): both / high / RR2 / RR2 Skip.
 */
export function isTrendlineContStrategyId(id: ReplayStrategyId): boolean {
  return (
    id === 'trendlineCont' ||
    id === 'trendlineHigh' ||
    id === 'trendlineContRr2' ||
    id === 'trendlineContRr2Skip'
  );
}

/**
 * Фильтр линий для пресета наклонки.
 */
export function trendlineContLineFilterForStrategy(id: ReplayStrategyId): TrendlineContLineFilter {
  if (id === 'trendlineHigh') return 'high';
  return 'both';
}

/**
 * Target RR для пресета наклонки.
 */
export function trendlineContMinRrForStrategy(id: ReplayStrategyId): number {
  if (id === 'trendlineContRr2' || id === 'trendlineContRr2Skip') return TRENDLINE_CONT_RR2;
  return TRENDLINE_CONT_MIN_RR;
}

/**
 * Часы MSK без входа для пресета.
 */
export function trendlineContSkipHoursForStrategy(id: ReplayStrategyId): readonly number[] {
  if (id === 'trendlineContRr2Skip') return TRENDLINE_CONT_SKIP_HOURS_MSK;
  return [];
}

/** Тип каскада. */
export type ReplayStrategyCascadeKind = 'DUMP' | 'RALLY';

/** Нога сделки. */
export type ReplayStrategyLegKind =
  | 'LONG_ABS'
  | 'SHORT_ABS'
  | 'LONG_CONT'
  | 'SHORT_CONT'
  | 'LONG_FLOW'
  | 'SHORT_FLOW'
  | 'LONG_IMB'
  | 'SHORT_IMB'
  | 'LONG_TL'
  | 'SHORT_TL'
  | 'LONG_SI'
  | 'SHORT_SI'
  | 'LONG_TIB'
  | 'SHORT_TIB';

/** Причина выхода. */
export type ReplayStrategyExitReason = 'TP' | 'SL' | 'TIME' | 'FLIP' | 'EOD';

const BAR_MS = 5_000;
const CASCADE_BARS = 6;
const CONFIRM_BARS = 12;
const MIN_FLOW_1K = 8_000;
const OPPOSITE_MAX = 0.35;
/** Мин. ход каскада (v3: жёстче, меньше шума). */
const MIN_MOVE = 0.006;
const DEBOUNCE_MS = 180_000;
/** Мин. перевес объёма поглощения (v3). */
const ABSORB_RATIO = 1.7;
const CONT_RATIO = 1.3;
const HOLD_TOL = 0.002;
const BREAK_TOL = 0.001;
/** Фиксированный TP от входа (v3). */
const TP_FIXED = 0.008;
/** Мин. дистанция TP (legacy cascadeMid / clamp). */
const TP_MIN = 0.003;
/** Макс. дистанция TP (legacy cascadeMid / clamp). */
const TP_MAX = 0.02;
const SL_PAD = 0.002;
/** Макс. стоп от входа (v3: уже, лучше R:R). */
const SL_MAX = 0.006;
/** Мин. R:R = tpDist/slDist для входа. */
const MIN_RR = 1.2;
const MAX_HOLD_MS = 240_000;
/** Через сколько ms перенос стопа в BE+lock. */
const BE_AFTER_MS = 45_000;
/** Запас за входом при переносе в BE. */
const BE_LOCK = 0.001;

/** Пресеты для UI. */
export const REPLAY_STRATEGY_OPTIONS: readonly {
  /** id */
  id: ReplayStrategyId;
  /** Подпись */
  label: string;
  /** Кратко */
  hint: string;
}[] = [
  { id: 'off', label: 'Выкл', hint: 'Стратегия не активна' },
  {
    id: 'absorb',
    label: 'Absorb v3',
    hint: 'Каскад → поглощение 1.7× → TP 8п / SL 6п, BE через 45с',
  },
  {
    id: 'dual',
    label: 'Dual',
    hint: 'Absorb v3 + continuation; те же TP/SL/BE',
  },
  {
    id: 'largeFlow',
    label: 'Large Flow',
    hint: '≥20k/200мс → confirm +3с (газ) → вход на экстремум, стоп от 1с-свечи, RR 2.5',
  },
  {
    id: 'imbalance',
    label: 'Imbalance',
    hint: '≥20k/200мс → зона 5с → close за H/L → тейк круглый 0.05; в позиции: по тренду trail стоп, против — FLIP',
  },
  {
    id: 'imbalanceRr',
    label: 'Imbalance RR≤4',
    hint: 'как Imbalance, но вход только при RR≤4 и без FLIP (только trail); YTD ~42% WR',
  },
  {
    id: 'siIce',
    label: 'SI Ice',
    hint: 'Вход: айс/круглый; выход: пробой зоны / opposite-зона (не 90% хода, не squeeze против)',
  },
  {
    id: 'tapeIceBounce',
    label: 'Tape Ice Bounce',
    hint: 'Айс ≥10k → вход ±1п, стоп ±1п + slip 2п + taker 0.0045%, тейк = opposite ice',
  },
  {
    id: 'trendlineCont',
    label: 'Наклонка',
    hint: 'День+неделя high+low: касание → вход; стоп за прошлым касанием; тейк до RR≥1; без усреднения',
  },
  {
    id: 'trendlineHigh',
    label: 'Наклонка High',
    hint: 'Только фиолетовая week-high (short): касание → short; тейк до RR≥1',
  },
  {
    id: 'trendlineContRr2',
    label: 'Наклонка RR2',
    hint: 'Как «Наклонка», но тейк добирается до RR≥2; без усреднения',
  },
  {
    id: 'trendlineContRr2Skip',
    label: 'Наклонка RR2 Skip',
    hint: 'RR≥2 + не входить 12/14/17 MSK; без усреднения',
  },
];

const STRATEGY_STORAGE_KEY = 'replay-strategy-id-v1';
const STRATEGY_LOTS_STORAGE_KEY = 'replay-strategy-lots-v1';

/**
 * Тикеры без переноса позиции через день (вечерний flatten).
 * SI/GOLD и др. — overnight разрешён.
 */
const NO_OVERNIGHT_CARRY_SYMBOLS = new Set(['CNYRUB_TOM', 'CNY000000TOD']);

/**
 * Можно ли держать позицию overnight для инструмента.
 */
export function replayStrategyAllowsOvernightCarry(symbol: string): boolean {
  const key = symbol.replace(/^MOEX:/i, '').trim().toUpperCase();
  return !NO_OVERNIGHT_CARRY_SYMBOLS.has(key);
}

/**
 * Шаг пункта CNYRUB (0.0005 = 1 пункт).
 * На 100 лотах 1 пункт = 50 ₽.
 */
export const CNYRUB_POINT_SIZE = 0.0005;

/** Рублей за 1 пункт на 100 лотах. */
export const CNYRUB_RUB_PER_POINT_PER_100_LOTS = 50;

/**
 * Масштаб PnL MOEX: minstep / pricestep (₽ за шаг на 1 лот).
 * SI: 1 / 1 ₽; GOLD: 0.1 / 0.1 ₽; CNYRUB: 0.0005 / 0.5 ₽.
 */
export interface ReplayMoexPnlScale {
  /** Минимальный шаг цены (minstep) */
  priceStep: number;
  /** Стоимость одного шага в ₽ на 1 лот (pricestep) */
  stepPrice: number;
}

/** Дефолт — экономика CNYRUB (пока scale с API не загружен). */
export const REPLAY_DEFAULT_PNL_SCALE: ReplayMoexPnlScale = {
  priceStep: CNYRUB_POINT_SIZE,
  stepPrice: CNYRUB_RUB_PER_POINT_PER_100_LOTS / 100,
};

/** Лотность по умолчанию для пересчёта PnL. */
export const REPLAY_STRATEGY_DEFAULT_LOTS = 100;

/** Пресеты лотности в UI. */
export const REPLAY_STRATEGY_LOT_PRESETS: readonly number[] = [10, 100, 200, 500, 1000];

/**
 * Валидный scale или дефолт CNYRUB.
 */
export function resolveReplayPnlScale(scale?: ReplayMoexPnlScale | null): ReplayMoexPnlScale {
  if (
    scale != null &&
    Number.isFinite(scale.priceStep) &&
    scale.priceStep > 0 &&
    Number.isFinite(scale.stepPrice) &&
    scale.stepPrice > 0
  ) {
    return scale;
  }
  return REPLAY_DEFAULT_PNL_SCALE;
}

/**
 * Δ цены → пункты (minstep).
 */
export function replayPriceDiffToPoints(
  priceDiff: number,
  scale?: ReplayMoexPnlScale | null,
): number {
  if (!Number.isFinite(priceDiff)) return 0;
  const { priceStep } = resolveReplayPnlScale(scale);
  return priceDiff / priceStep;
}

/**
 * Δ цены → рубли при заданной лотности и масштабе инструмента.
 */
export function replayPriceDiffToRub(
  priceDiff: number,
  lots: number = REPLAY_STRATEGY_DEFAULT_LOTS,
  scale?: ReplayMoexPnlScale | null,
): number {
  if (!Number.isFinite(priceDiff) || !Number.isFinite(lots) || !(lots > 0)) return 0;
  const { priceStep, stepPrice } = resolveReplayPnlScale(scale);
  return (priceDiff / priceStep) * stepPrice * lots;
}

/**
 * Δ цены → пункты CNYRUB.
 */
export function cnyrubPriceDiffToPoints(priceDiff: number): number {
  return replayPriceDiffToPoints(priceDiff, REPLAY_DEFAULT_PNL_SCALE);
}

/**
 * Пункты → рубли при заданной лотности (CNYRUB).
 */
export function cnyrubPointsToRub(points: number, lots: number = REPLAY_STRATEGY_DEFAULT_LOTS): number {
  if (!Number.isFinite(points) || !Number.isFinite(lots) || !(lots > 0)) return 0;
  return points * CNYRUB_RUB_PER_POINT_PER_100_LOTS * (lots / 100);
}

/**
 * Δ цены → рубли при заданной лотности (CNYRUB).
 */
export function cnyrubPriceDiffToRub(priceDiff: number, lots: number = REPLAY_STRATEGY_DEFAULT_LOTS): number {
  return replayPriceDiffToRub(priceDiff, lots, REPLAY_DEFAULT_PNL_SCALE);
}

/**
 * Читает лотность стратегии из localStorage.
 */
export function loadReplayStrategyLots(): number {
  try {
    const raw = localStorage.getItem(STRATEGY_LOTS_STORAGE_KEY);
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return n;
  } catch {
    /* ignore */
  }
  return REPLAY_STRATEGY_DEFAULT_LOTS;
}

/**
 * Сохраняет лотность стратегии.
 */
export function saveReplayStrategyLots(lots: number): void {
  try {
    localStorage.setItem(STRATEGY_LOTS_STORAGE_KEY, String(lots));
  } catch {
    /* ignore */
  }
}

/**
 * Читает выбранную стратегию из localStorage.
 */
export function loadReplayStrategyId(): ReplayStrategyId {
  try {
    const raw = localStorage.getItem(STRATEGY_STORAGE_KEY);
    if (
      raw === 'off' ||
      raw === 'absorb' ||
      raw === 'dual' ||
      raw === 'largeFlow' ||
      raw === 'imbalance' ||
      raw === 'imbalanceRr' ||
      raw === 'siIce' ||
      raw === 'tapeIceBounce' ||
      raw === 'trendlineCont' ||
      raw === 'trendlineHigh' ||
      raw === 'trendlineContRr2' ||
      raw === 'trendlineContRr2Skip'
    ) {
      return raw;
    }
  } catch {
    /* ignore */
  }
  return 'off';
}

/**
 * Сохраняет выбранную стратегию.
 */
export function saveReplayStrategyId(id: ReplayStrategyId): void {
  try {
    localStorage.setItem(STRATEGY_STORAGE_KEY, id);
  } catch {
    /* ignore */
  }
}

/** Закрытая / открытая сделка стратегии. */
export interface ReplayStrategyTrade {
  /** id */
  id: string;
  /** Сторона позиции */
  side: 'long' | 'short';
  /** Нога */
  kind: ReplayStrategyLegKind;
  /** Вход, ms */
  entryMs: number;
  /** Цена входа */
  entryPrice: number;
  /** Выход, ms */
  exitMs?: number;
  /** Цена выхода */
  exitPrice?: number;
  /** Причина выхода */
  exitReason?: ReplayStrategyExitReason;
  /** PnL в пунктах цены */
  pnl?: number;
  /** Почему вошли (для валидации) */
  entryReason?: string;
  /** Почему вышли (текст) */
  exitNote?: string;
}

/** Открытая позиция. */
export interface ReplayStrategyPosition {
  /** Сторона */
  side: 'long' | 'short';
  /** Нога */
  kind: ReplayStrategyLegKind;
  /** Вход, ms */
  entryMs: number;
  /** Цена входа */
  entryPrice: number;
  /** Стоп */
  stopPrice: number;
  /** Тейк */
  takeProfitPrice: number;
  /** Текст тейка (SI Ice) */
  takeProfitNote?: string;
  /** Дедлайн по времени */
  deadlineMs: number;
  /** Стоп уже перенесён в BE */
  breakevenDone?: boolean;
  /** Почему вошли */
  entryReason?: string;
  /** Id зоны SI Ice (для стопа при проедании зоны) */
  zoneId?: string;
}

/** Снимок для UI. */
export interface ReplayStrategySnapshot {
  /** Режим */
  strategyId: ReplayStrategyId;
  /** Фаза */
  phase: 'idle' | 'confirming' | 'in_position';
  /** Текст фазы */
  phaseLabel: string;
  /** Позиция */
  position: ReplayStrategyPosition | null;
  /** История (новые сверху) */
  closedTrades: ReplayStrategyTrade[];
  /** Реализованный PnL */
  realizedPnl: number;
  /** Нереализованный PnL */
  unrealizedPnl: number;
  /** Суммарный PnL */
  totalPnl: number;
  /** Последняя цена */
  lastPrice: number | null;
  /** Число сделок */
  tradeCount: number;
  /** Winrate 0..100 или null */
  winrate: number | null;
  /** Зоны имбаланса для графика (пусто если не imbalance) */
  imbalanceZones: readonly ImbalanceZone[];
  /** Зоны SI Ice (support/resistance + reason) */
  siIceZones: readonly SiIceZone[];
  /** Squeeze ≥500 для маркеров на графике */
  siIceSqueezes: readonly SiIceSqueezeEvent[];
  /** Хорошие TWAP около 10:00 (фон) */
  siIceTwapBackgrounds: readonly SiIceTwapBackground[];
}

interface StrategyBar {
  /** Начало бакета, ms */
  t: number;
  /** open */
  o: number;
  /** high */
  h: number;
  /** low */
  l: number;
  /** close */
  c: number;
  /** buy vol */
  buyVol: number;
  /** sell vol */
  sellVol: number;
  /** buy ≥1k */
  buy1k: number;
  /** sell ≥1k */
  sell1k: number;
}

interface PendingCascade {
  /** Вид */
  kind: ReplayStrategyCascadeKind;
  /** Время конца каскада (close бара), ms */
  casMs: number;
  /** Low каскада */
  l30: number;
  /** High каскада */
  h30: number;
  /** Накопленный buy в confirm */
  confBuy: number;
  /** Накопленный sell в confirm */
  confSell: number;
  /** Low confirm */
  confLo: number;
  /** High confirm */
  confHi: number;
  /** Last close в confirm */
  entry: number;
  /** Сколько confirm-баров уже учтено */
  confBars: number;
}

/**
 * Собирает сделки с ценой из timeline реплея.
 */
export function collectReplayStrategyPrints(
  events: readonly ReplayTimelineEvent[],
): ReplayStrategyPrint[] {
  const out: ReplayStrategyPrint[] = [];
  for (const event of events) {
    if (event.kind !== 'trade' || !event.trade) continue;
    const time = replayEventTimeMs(event);
    const volume = Number(event.trade.qty);
    const price = Number(event.trade.price);
    if (!(time > 0) || !Number.isFinite(volume) || !(volume > 0)) continue;
    if (!Number.isFinite(price) || !(price > 0)) continue;
    const sideRaw = String(event.trade.side ?? '').toLowerCase();
    const side = sideRaw === 'sell' || sideRaw === 'ask' || sideRaw === 's' ? 'sell' : 'buy';
    out.push({ time, price, volume, side });
  }
  return out;
}

/** Движок стратегий реплея. */
export interface ReplayStrategyEngine {
  /** Сделки дня */
  trades: ReplayStrategyPrint[];
  /** Тикер сессии (для overnight-правил) */
  symbol: string;
  /** Конец торгового дня, ms (UTC); 0 — не задан */
  dayEndMs: number;
  /** Следующий индекс сделки */
  nextIdx: number;
  /** Последний playhead */
  lastPlayheadMs: number;
  /** Режим */
  strategyId: ReplayStrategyId;
  /** Бары 5с */
  bars: StrategyBar[];
  /** Текущий незакрытый бар */
  openBar: StrategyBar | null;
  /** Pending cascade */
  pending: PendingCascade | null;
  /** Последний DUMP ms */
  lastDumpMs: number;
  /** Последний RALLY ms */
  lastRallyMs: number;
  /** Позиция */
  position: ReplayStrategyPosition | null;
  /** Закрытые */
  closed: ReplayStrategyTrade[];
  /** Счётчик id */
  seq: number;
  /** Last price */
  lastPrice: number | null;
  /** Состояние Large Flow */
  largeFlow: LargeFlowState;
  /** Состояние Imbalance */
  imbalance: ImbalanceState;
  /** Состояние наклонки RR≥1 */
  trendlineCont: TrendlineContState;
  /** Состояние SI Ice */
  siIce: SiIceState;
  /** Состояние Tape Ice Bounce */
  tapeIceBounce: TapeIceBounceState;
}

/**
 * Пустой снимок.
 */
export function emptyReplayStrategySnapshot(strategyId: ReplayStrategyId = 'off'): ReplayStrategySnapshot {
  return {
    strategyId,
    phase: 'idle',
    phaseLabel: defaultPhaseLabel(strategyId),
    position: null,
    closedTrades: [],
    realizedPnl: 0,
    unrealizedPnl: 0,
    totalPnl: 0,
    lastPrice: null,
    tradeCount: 0,
    winrate: null,
    imbalanceZones: [],
    siIceZones: [],
    siIceSqueezes: [],
    siIceTwapBackgrounds: [],
  };
}

/**
 * Подпись фазы по умолчанию.
 */
function defaultPhaseLabel(strategyId: ReplayStrategyId): string {
  if (strategyId === 'off') return 'Выключено';
  if (strategyId === 'largeFlow') return 'Ожидание крупного объёма';
  if (isImbalanceStrategyId(strategyId)) return 'Ожидание имбаланса';
  if (isSiIceStrategyId(strategyId)) return 'SI Ice: ожидание зон / squeeze';
  if (isTapeIceBounceStrategyId(strategyId)) return 'Ожидание tape-айсберга ≥10k';
  if (isTrendlineContStrategyId(strategyId)) return 'Ожидание касания наклонки';
  return 'Ожидание каскада';
}

/**
 * Создаёт движок по сделкам дня.
 */
export function createReplayStrategyEngine(
  trades: readonly ReplayStrategyPrint[],
  strategyId: ReplayStrategyId = 'off',
  symbol: string = '',
  dayEndMs: number = 0,
): ReplayStrategyEngine {
  return {
    trades: [...trades].sort((a, b) => a.time - b.time),
    symbol: symbol.replace(/^MOEX:/i, '').trim(),
    dayEndMs: Number.isFinite(dayEndMs) && dayEndMs > 0 ? dayEndMs : 0,
    nextIdx: 0,
    lastPlayheadMs: Number.NEGATIVE_INFINITY,
    strategyId,
    bars: [],
    openBar: null,
    pending: null,
    lastDumpMs: Number.NEGATIVE_INFINITY,
    lastRallyMs: Number.NEGATIVE_INFINITY,
    position: null,
    closed: [],
    seq: 0,
    lastPrice: null,
    largeFlow: createLargeFlowState(),
    imbalance: createImbalanceState(),
    trendlineCont: createTrendlineContState(),
    siIce: createSiIceState(),
    tapeIceBounce: createTapeIceBounceState(),
  };
}

/**
 * Сброс состояния (seek назад / смена дня).
 * Свечи наклонки сохраняются — сбрасывается только курсор сигналов.
 */
export function resetReplayStrategyEngine(engine: ReplayStrategyEngine): void {
  engine.nextIdx = 0;
  engine.lastPlayheadMs = Number.NEGATIVE_INFINITY;
  engine.bars = [];
  engine.openBar = null;
  engine.pending = null;
  engine.lastDumpMs = Number.NEGATIVE_INFINITY;
  engine.lastRallyMs = Number.NEGATIVE_INFINITY;
  engine.position = null;
  engine.closed = [];
  engine.seq = 0;
  engine.lastPrice = null;
  resetLargeFlowState(engine.largeFlow);
  resetImbalanceState(engine.imbalance);
  resetTrendlineContRuntime(engine.trendlineCont);
  resetSiIceState(engine.siIce);
  resetTapeIceBounceState(engine.tapeIceBounce);
}

/**
 * Задаёт 15m/5m для стратегии наклонки и пересчитывает сигналы дня.
 */
export function configureReplayTrendlineCont(
  engine: ReplayStrategyEngine,
  m15: readonly BacktestingTest3Candle[],
  m5: readonly BacktestingTest3Candle[],
  dayStartSec: number,
  dayEndSec: number,
  lineFilter: TrendlineContLineFilter = trendlineContLineFilterForStrategy(engine.strategyId),
  minRr: number = trendlineContMinRrForStrategy(engine.strategyId),
  skipHoursMsk: readonly number[] = trendlineContSkipHoursForStrategy(engine.strategyId),
  point?: number,
  roundStep?: number,
): void {
  setTrendlineContCandles(
    engine.trendlineCont,
    m15,
    m5,
    dayStartSec,
    dayEndSec,
    lineFilter,
    minRr,
    skipHoursMsk,
    point,
    roundStep,
  );
}

/**
 * Полный сброс контекста наклонки (смена дня / выключение).
 */
export function clearReplayTrendlineCont(engine: ReplayStrategyEngine): void {
  resetTrendlineContState(engine.trendlineCont);
}

/**
 * Меняет стратегию и пересчитывает с начала до текущего playhead.
 */
export function setReplayStrategyId(
  engine: ReplayStrategyEngine,
  strategyId: ReplayStrategyId,
  playheadMs: number,
): ReplayStrategySnapshot {
  const keepPlayhead = playheadMs;
  engine.strategyId = strategyId;
  resetReplayStrategyEngine(engine);
  engine.strategyId = strategyId;
  return advanceReplayStrategyEngine(engine, keepPlayhead);
}

/** Внешний контекст для SI Ice (айсы с orderbook + TWAP). */
export interface ReplayStrategyAdvanceContext {
  /** Уровни ice V2 на playhead */
  iceLevels?: readonly {
    side: 'bid' | 'ask';
    price: number;
    volume: number;
    appearedAtMs: number;
  }[];
  /** TWAP/алгосы до playhead (фон около 10:00) */
  twapPatterns?: readonly {
    side: 'buy' | 'sell';
    startTime: number;
    lastTime: number;
    volume: number;
    intervalMs: number;
    count: number;
    active?: boolean;
  }[];
}

/**
 * Прогоняет движок до playhead и возвращает снимок для UI.
 */
export function advanceReplayStrategyEngine(
  engine: ReplayStrategyEngine,
  playheadMs: number,
  context?: ReplayStrategyAdvanceContext,
): ReplayStrategySnapshot {
  if (!(playheadMs > 0) || engine.strategyId === 'off' || engine.trades.length === 0) {
    if (playheadMs < engine.lastPlayheadMs) {
      resetReplayStrategyEngine(engine);
    }
    engine.lastPlayheadMs = playheadMs;
    return buildSnapshot(engine);
  }

  if (playheadMs < engine.lastPlayheadMs) {
    const id = engine.strategyId;
    resetReplayStrategyEngine(engine);
    engine.strategyId = id;
  }

  if (isSiIceStrategyId(engine.strategyId)) {
    if (context?.iceLevels) {
      syncSiIceAppearances(engine.siIce, context.iceLevels, playheadMs);
    }
    if (context?.twapPatterns) {
      syncSiIceTwapBackgrounds(engine.siIce, context.twapPatterns, playheadMs);
    }
  }

  while (engine.nextIdx < engine.trades.length) {
    const trade = engine.trades[engine.nextIdx]!;
    if (trade.time > playheadMs) break;
    if (engine.strategyId === 'largeFlow') {
      ingestLargeFlowTrade(engine, trade);
    } else if (isImbalanceStrategyId(engine.strategyId)) {
      ingestImbalanceTrade(engine, trade);
    } else if (isSiIceStrategyId(engine.strategyId)) {
      ingestSiIceTrade(engine, trade);
    } else if (isTapeIceBounceStrategyId(engine.strategyId)) {
      ingestTapeIceBounceTrade(engine, trade);
    } else if (isTrendlineContStrategyId(engine.strategyId)) {
      ingestTrendlineContTrade(engine, trade);
    } else {
      ingestTrade(engine, trade);
    }
    engine.nextIdx += 1;
  }

  // Закрываем open-бар логически на playhead (для MTM), но сигналы — только на закрытых барах.
  if (engine.strategyId === 'largeFlow') {
    finalizeLargeFlowOnPlayhead(engine, playheadMs);
  } else if (isImbalanceStrategyId(engine.strategyId)) {
    finalizeImbalanceOnPlayhead(engine, playheadMs);
  } else if (isSiIceStrategyId(engine.strategyId)) {
    finalizeSiIceOnPlayhead(engine, playheadMs);
  } else if (isTapeIceBounceStrategyId(engine.strategyId)) {
    updateOpenPositionMtm(engine, playheadMs);
  } else if (isTrendlineContStrategyId(engine.strategyId)) {
    finalizeTrendlineContOnPlayhead(engine, playheadMs);
  } else {
    updateOpenPositionMtm(engine, playheadMs);
  }
  maybeFlattenNoOvernight(engine, playheadMs);
  engine.lastPlayheadMs = playheadMs;
  return buildSnapshot(engine);
}

/**
 * Маркеры входа/выхода для графика (время sec + цена).
 */
export function buildReplayStrategyChartMarkers(
  snapshot: ReplayStrategySnapshot,
): readonly {
  /** id сделки */
  tradeId: string;
  /** unix sec */
  time: number;
  /** точное время, ms */
  timeMs: number;
  /** цена */
  price: number;
  /** atPrice — стрелка на точной цене */
  position: 'aboveBar' | 'belowBar' | 'atPrice';
  /** буква */
  letter: 'L' | 'S' | 'X';
  /** вход / выход */
  kind: 'entry' | 'exit';
  /** сторона */
  side: 'long' | 'short';
  /** Текст причины (валидация) */
  reason?: string;
  /** PnL в пунктах (только выход) */
  pnl?: number;
}[] {
  const out: {
    tradeId: string;
    time: number;
    timeMs: number;
    price: number;
    position: 'aboveBar' | 'belowBar' | 'atPrice';
    letter: 'L' | 'S' | 'X';
    kind: 'entry' | 'exit';
    side: 'long' | 'short';
    reason?: string;
    pnl?: number;
  }[] = [];

  const pushTrade = (trade: ReplayStrategyTrade) => {
    out.push({
      tradeId: trade.id,
      time: Math.floor(trade.entryMs / 1000),
      timeMs: trade.entryMs,
      price: trade.entryPrice,
      position: 'atPrice',
      letter: trade.side === 'long' ? 'L' : 'S',
      kind: 'entry',
      side: trade.side,
      reason: trade.entryReason,
    });
    if (trade.exitMs != null && trade.exitPrice != null) {
      out.push({
        tradeId: trade.id,
        time: Math.floor(trade.exitMs / 1000),
        timeMs: trade.exitMs,
        price: trade.exitPrice,
        position: 'atPrice',
        letter: 'X',
        kind: 'exit',
        side: trade.side,
        reason: trade.exitNote ?? trade.exitReason,
        pnl: trade.pnl,
      });
    }
  };

  for (let i = snapshot.closedTrades.length - 1; i >= 0; i -= 1) {
    pushTrade(snapshot.closedTrades[i]!);
  }
  if (snapshot.position) {
    pushTrade({
      id: 'open',
      side: snapshot.position.side,
      kind: snapshot.position.kind,
      entryMs: snapshot.position.entryMs,
      entryPrice: snapshot.position.entryPrice,
      entryReason: snapshot.position.entryReason,
    });
  }
  return out;
}

/**
 * SI Ice: зоны + лимитки + тейк / логический стоп.
 */
function ingestSiIceTrade(engine: ReplayStrategyEngine, trade: ReplayStrategyPrint): void {
  engine.lastPrice = trade.price;
  ingestSiIcePrint(engine.siIce, trade.time, trade.price, trade.volume, trade.side);
  // Squeeze против позиции не закрывает — только зона / отскок от айсов (и тейк / EOD).
  consumeSiIceLastSqueeze(engine.siIce);

  const pos = engine.position;
  if (pos && (pos.kind === 'LONG_SI' || pos.kind === 'SHORT_SI')) {
    const tpHit = trySiIceTakeProfit(
      pos.side,
      pos.takeProfitPrice,
      trade.time,
      trade.price,
      pos.takeProfitNote,
    );
    if (tpHit) {
      closePosition(engine, trade.time, tpHit.exitPrice, tpHit.reason, tpHit.note);
      return;
    }
    // Стоп только по close свечи за зоной (фитиль/касание хая — не стоп).
    const zoneBroken = trySiIceEntryZoneBroken(
      engine.siIce,
      pos.zoneId,
      pos.side,
      pos.entryMs,
      trade.time,
      trade.price,
    );
    if (zoneBroken) {
      closePosition(engine, trade.time, zoneBroken.exitPrice, zoneBroken.reason, zoneBroken.note);
      return;
    }
    const flip = trySiIceLogicFlip(engine.siIce, pos.side, pos.entryMs, trade.time, trade.price);
    if (flip) {
      closePosition(engine, trade.time, flip.exitPrice, flip.reason, flip.note);
      return;
    }
    const eod = trySiIceSessionEnd(trade.time, trade.price);
    if (eod) {
      closePosition(engine, trade.time, eod.exitPrice, eod.reason, eod.note);
      return;
    }
    return;
  }

  if (engine.position) return;

  const open = tryFillSiIcePending(engine.siIce, trade.time, trade.price);
  if (!open) return;
  engine.position = {
    side: open.side,
    kind: open.side === 'long' ? 'LONG_SI' : 'SHORT_SI',
    entryMs: open.entryMs,
    entryPrice: open.entryPrice,
    stopPrice: open.stopPrice,
    takeProfitPrice: open.takeProfitPrice,
    takeProfitNote: open.takeProfitNote,
    deadlineMs: Number.POSITIVE_INFINITY,
    entryReason: open.reason,
    zoneId: open.zoneId,
  };
}

/**
 * SI Ice на playhead (MTM / продление зон без новых принтов).
 */
function finalizeSiIceOnPlayhead(engine: ReplayStrategyEngine, playheadMs: number): void {
  if (engine.lastPrice != null) {
    ingestSiIcePrint(engine.siIce, playheadMs, engine.lastPrice, 0, 'buy');
    const pos = engine.position;
    if (pos && (pos.kind === 'LONG_SI' || pos.kind === 'SHORT_SI')) {
      const zoneBroken = trySiIceEntryZoneBroken(
        engine.siIce,
        pos.zoneId,
        pos.side,
        pos.entryMs,
        playheadMs,
        engine.lastPrice,
      );
      if (zoneBroken) {
        closePosition(
          engine,
          playheadMs,
          zoneBroken.exitPrice,
          zoneBroken.reason,
          zoneBroken.note,
        );
      } else {
        const flip = trySiIceLogicFlip(
          engine.siIce,
          pos.side,
          pos.entryMs,
          playheadMs,
          engine.lastPrice,
        );
        if (flip) {
          closePosition(engine, playheadMs, flip.exitPrice, flip.reason, flip.note);
        } else {
          const eod = trySiIceSessionEnd(playheadMs, engine.lastPrice);
          if (eod) {
            closePosition(engine, playheadMs, eod.exitPrice, eod.reason, eod.note);
          }
        }
      }
    }
  }
  updateOpenPositionMtm(engine, playheadMs);
}

/**
 * Large Flow: бакеты → газ-confirm → вход / выход.
 */
function ingestLargeFlowTrade(engine: ReplayStrategyEngine, trade: ReplayStrategyPrint): void {
  const price = trade.price;
  if (!(price > 0) || !(trade.volume > 0)) return;
  engine.lastPrice = price;
  const lf = engine.largeFlow;

  updateLargeFlowCandle(lf, trade.time, price);

  if (engine.position) {
    tryCloseLargeFlowPosition(engine, trade.time, price);
  }

  if (lf.pending) {
    updateLargeFlowPendingPath(lf.pending, price);
    if (trade.time >= lf.pending.confirmUntilMs) {
      tryOpenLargeFlowFromPending(engine, trade.time);
    }
  }

  addToLargeFlowBucket(lf, trade.time, price, trade.volume, trade.side);
  const ready = finalizeLargeFlowBuckets(lf, trade.time);
  for (const bucket of ready) {
    maybeArmLargeFlowConfirm(engine, bucket);
  }
}

/**
 * Ставит pending confirm после крупного бакета (если нет позиции / другого pending).
 */
function maybeArmLargeFlowConfirm(engine: ReplayStrategyEngine, bucket: LargeFlowBucket): void {
  const lf = engine.largeFlow;
  if (engine.position || lf.pending) return;
  if (bucket.endMs < lf.busyUntilMs) return;
  if (bucket.endMs - lf.lastEntryMs < LARGE_FLOW_DEBOUNCE_MS) return;

  const candle = largeFlowCandleAt(lf, bucket.endMs);
  if (!candle) return;

  const entryExt = bucket.side === 'buy' ? bucket.maxPrice : bucket.minPrice;
  lf.pending = {
    side: bucket.side,
    entryExt,
    hitEndMs: bucket.endMs,
    confirmUntilMs: bucket.endMs + LARGE_FLOW_CONFIRM_MS,
    candleLow: candle.l,
    candleHigh: candle.h,
    qty: bucket.qty,
    mfePts: 0,
    maePts: 0,
    lastPrice: entryExt,
  };
}

/**
 * После окна confirm — вход на экстремуме или отмена.
 */
function tryOpenLargeFlowFromPending(engine: ReplayStrategyEngine, timeMs: number): void {
  const lf = engine.largeFlow;
  const pending = lf.pending;
  if (!pending) return;
  lf.pending = null;

  if (engine.position) return;
  if (timeMs < lf.busyUntilMs) return;
  if (!isLargeFlowConfirmOk(pending)) return;

  const levels = calcLargeFlowStopTp(
    pending.side,
    pending.entryExt,
    pending.candleLow,
    pending.candleHigh,
  );
  if (!levels) return;

  const side = pending.side === 'buy' ? 'long' : 'short';
  const kind: ReplayStrategyLegKind = pending.side === 'buy' ? 'LONG_FLOW' : 'SHORT_FLOW';
  const entryMs = Math.max(timeMs, pending.confirmUntilMs);
  engine.position = {
    side,
    kind,
    entryMs,
    entryPrice: pending.entryExt,
    stopPrice: levels.stop,
    takeProfitPrice: levels.tp,
    deadlineMs: Number.POSITIVE_INFINITY,
    breakevenDone: true,
  };
  lf.lastEntryMs = entryMs;
}

/**
 * Выход Large Flow только по TP/SL (без TIME).
 */
function tryCloseLargeFlowPosition(
  engine: ReplayStrategyEngine,
  timeMs: number,
  price: number,
): void {
  const pos = engine.position;
  if (!pos) return;
  if (pos.side === 'long') {
    if (price <= pos.stopPrice) {
      closePosition(engine, timeMs, pos.stopPrice, 'SL');
      engine.largeFlow.busyUntilMs = timeMs;
      return;
    }
    if (price >= pos.takeProfitPrice) {
      closePosition(engine, timeMs, pos.takeProfitPrice, 'TP');
      engine.largeFlow.busyUntilMs = timeMs;
    }
    return;
  }
  if (price >= pos.stopPrice) {
    closePosition(engine, timeMs, pos.stopPrice, 'SL');
    engine.largeFlow.busyUntilMs = timeMs;
    return;
  }
  if (price <= pos.takeProfitPrice) {
    closePosition(engine, timeMs, pos.takeProfitPrice, 'TP');
    engine.largeFlow.busyUntilMs = timeMs;
  }
}

/**
 * На playhead: добить confirm / финализировать бакеты без новых сделок.
 */
function finalizeLargeFlowOnPlayhead(engine: ReplayStrategyEngine, playheadMs: number): void {
  const lf = engine.largeFlow;
  const ready = finalizeLargeFlowBuckets(lf, playheadMs);
  for (const bucket of ready) {
    maybeArmLargeFlowConfirm(engine, bucket);
  }
  if (lf.pending && playheadMs >= lf.pending.confirmUntilMs) {
    if (engine.lastPrice != null) {
      updateLargeFlowPendingPath(lf.pending, engine.lastPrice);
    }
    tryOpenLargeFlowFromPending(engine, playheadMs);
  }
  updateOpenPositionMtm(engine, playheadMs);
}

/**
 * Tape Ice Bounce: айс ≥10k → pending ±1п → стоп ±1п (+slip 2п + taker) / тейк opposite ice.
 */
function ingestTapeIceBounceTrade(engine: ReplayStrategyEngine, trade: ReplayStrategyPrint): void {
  const price = trade.price;
  if (!(price > 0) || !(trade.volume > 0)) return;
  engine.lastPrice = price;
  const st = engine.tapeIceBounce;
  const { appeared, finished } = stepTapeIceBounceTracker(
    st,
    trade.time,
    price,
    trade.volume,
    trade.side,
  );

  if (engine.position) {
    const pos = engine.position;
    if (tapeIceBounceHitStop(pos.side, pos.stopPrice, price)) {
      closeTapeIceBounceStop(engine, trade.time, pos.side, pos.stopPrice, 'стоп за айсбергом');
    } else {
      for (const ice of appeared) {
        if (tapeIceBounceIsOpposite(pos.side, ice.side)) {
          closePosition(
            engine,
            trade.time,
            price,
            'TP',
            `противоп. айс ${ice.side} ${Math.round(ice.volume).toLocaleString('ru-RU')} @ ${ice.price.toFixed(4)}`,
          );
          break;
        }
      }
    }
  }

  if (st.pending && finished.length > 0) {
    for (const ice of finished) {
      if (tapeIceBouncePendingMatchesIce(st.pending, ice)) {
        st.pending = null;
        break;
      }
    }
  }

  if (!engine.position && st.pending && tapeIceBounceCanFill(st.pending, price)) {
    const pending = st.pending;
    st.pending = null;
    engine.position = {
      side: pending.side,
      kind: pending.side === 'long' ? 'LONG_TIB' : 'SHORT_TIB',
      entryMs: trade.time,
      entryPrice: pending.entryPrice,
      stopPrice: pending.stopPrice,
      takeProfitPrice: Number.NaN,
      takeProfitNote: 'противоп. айс',
      deadlineMs: Number.POSITIVE_INFINITY,
      breakevenDone: true,
      entryReason: tapeIceBounceEntryReason(pending),
    };
    if (tapeIceBounceHitStop(engine.position.side, engine.position.stopPrice, price)) {
      closeTapeIceBounceStop(
        engine,
        trade.time,
        engine.position.side,
        engine.position.stopPrice,
        'стоп на входе',
      );
    }
  }

  if (!engine.position && !st.pending && appeared.length > 0) {
    const ice = appeared[0]!;
    const pending = tapeIceBounceSignalFromIce(ice);
    st.pending = pending;
    if (tapeIceBounceCanFill(pending, price)) {
      st.pending = null;
      engine.position = {
        side: pending.side,
        kind: pending.side === 'long' ? 'LONG_TIB' : 'SHORT_TIB',
        entryMs: trade.time,
        entryPrice: pending.entryPrice,
        stopPrice: pending.stopPrice,
        takeProfitPrice: Number.NaN,
        takeProfitNote: 'противоп. айс',
        deadlineMs: Number.POSITIVE_INFINITY,
        breakevenDone: true,
        entryReason: tapeIceBounceEntryReason(pending),
      };
      if (tapeIceBounceHitStop(engine.position.side, engine.position.stopPrice, price)) {
        closeTapeIceBounceStop(
          engine,
          trade.time,
          engine.position.side,
          engine.position.stopPrice,
          'стоп на входе',
        );
      }
    }
  }
}

/**
 * Стоп Tape Ice Bounce: fill = stop ± slip 2п, pnl минус taker 0.0045%.
 */
function closeTapeIceBounceStop(
  engine: ReplayStrategyEngine,
  exitMs: number,
  side: 'long' | 'short',
  stopPrice: number,
  note: string,
): void {
  const fill = tapeIceBounceStopFillPrice(side, stopPrice);
  const feePrice = tapeIceBounceTakerFeePrice(fill);
  closePosition(
    engine,
    exitMs,
    fill,
    'SL',
    `${note} · slip ${TAPE_ICE_BOUNCE_STOP_SLIPPAGE_POINTS}п · taker`,
    feePrice,
  );
}

/**
 * Imbalance: бакеты → expanding zone → breakout → вход / trail / flip / выход.
 */
function ingestImbalanceTrade(engine: ReplayStrategyEngine, trade: ReplayStrategyPrint): void {
  const price = trade.price;
  if (!(price > 0) || !(trade.volume > 0)) return;
  engine.lastPrice = price;
  const imb = engine.imbalance;

  updateImbalanceCandle(imb, trade.time, price);

  const ready = finalizeImbalanceBuckets(imb, trade.time);
  for (const bucket of ready) {
    maybeArmImbalance(engine, bucket);
  }
  applyImbalanceSignal(engine, processImbalanceCandleTransition(imb, trade.time));

  if (engine.position) {
    tryCloseImbalancePosition(engine, trade.time, price);
  }

  addToImbalanceBucket(imb, trade.time, price, trade.volume, trade.side);
}

/**
 * Ставит pending-зону после крупного бакета.
 * В позиции тоже армим — для trail / flip по новому имбалансу.
 */
function maybeArmImbalance(engine: ReplayStrategyEngine, bucket: ImbalanceBucket): void {
  const imb = engine.imbalance;
  if (imb.pending) return;
  if (bucket.endMs < imb.busyUntilMs) return;
  // debounce только для нового входа с плоскости
  if (!engine.position && bucket.endMs - imb.lastEntryMs < IMBALANCE_DEBOUNCE_MS) return;
  armImbalancePending(imb, bucket);
}

/**
 * Breakout: открытие / trail стопа по тренду / (Imbalance) FLIP против.
 * Imbalance RR≤4: без FLIP, вход только при reward/risk ≤ IMBALANCE_MAX_RR.
 */
function applyImbalanceSignal(
  engine: ReplayStrategyEngine,
  signal: ImbalanceBreakoutSignal | null,
): void {
  if (!signal) return;
  const imb = engine.imbalance;
  const rrMode = engine.strategyId === 'imbalanceRr';

  if (engine.position) {
    const pos = engine.position;
    const sameDir =
      (pos.side === 'long' && signal.side === 'buy') ||
      (pos.side === 'short' && signal.side === 'sell');
    if (sameDir) {
      if (pos.side === 'long' && signal.stop > pos.stopPrice) {
        pos.stopPrice = signal.stop;
      } else if (pos.side === 'short' && signal.stop < pos.stopPrice) {
        pos.stopPrice = signal.stop;
      }
      return;
    }
    // RR-пресет: против тренда игнорируем (без FLIP)
    if (rrMode) return;
    // классический Imbalance — закрытие и разворот на том же сигнале
    closePosition(engine, signal.entryMs, signal.entry, 'FLIP');
  } else if (signal.entryMs < imb.busyUntilMs) {
    return;
  }

  if (engine.position) return;

  if (rrMode) {
    const rr = calcImbalanceRr(signal.side, signal.entry, signal.stop, signal.tp);
    if (rr == null || rr > IMBALANCE_MAX_RR) return;
  }

  const side = signal.side === 'buy' ? 'long' : 'short';
  const kind: ReplayStrategyLegKind = signal.side === 'buy' ? 'LONG_IMB' : 'SHORT_IMB';
  engine.position = {
    side,
    kind,
    entryMs: signal.entryMs,
    entryPrice: signal.entry,
    stopPrice: signal.stop,
    takeProfitPrice: signal.tp,
    deadlineMs: Number.POSITIVE_INFINITY,
    breakevenDone: true,
  };
  imb.lastEntryMs = signal.entryMs;
}

/**
 * Выход Imbalance по TP/SL.
 */
function tryCloseImbalancePosition(
  engine: ReplayStrategyEngine,
  timeMs: number,
  price: number,
): void {
  const pos = engine.position;
  if (!pos) return;
  if (pos.side === 'long') {
    if (price <= pos.stopPrice) {
      closePosition(engine, timeMs, pos.stopPrice, 'SL');
      engine.imbalance.busyUntilMs = timeMs;
      return;
    }
    if (price >= pos.takeProfitPrice) {
      closePosition(engine, timeMs, pos.takeProfitPrice, 'TP');
      engine.imbalance.busyUntilMs = timeMs;
    }
    return;
  }
  if (price >= pos.stopPrice) {
    closePosition(engine, timeMs, pos.stopPrice, 'SL');
    engine.imbalance.busyUntilMs = timeMs;
    return;
  }
  if (price <= pos.takeProfitPrice) {
    closePosition(engine, timeMs, pos.takeProfitPrice, 'TP');
    engine.imbalance.busyUntilMs = timeMs;
  }
}

/**
 * На playhead: бакеты + PA-переходы свечей.
 */
function finalizeImbalanceOnPlayhead(engine: ReplayStrategyEngine, playheadMs: number): void {
  const imb = engine.imbalance;
  const ready = finalizeImbalanceBuckets(imb, playheadMs);
  for (const bucket of ready) {
    maybeArmImbalance(engine, bucket);
  }
  applyImbalanceSignal(engine, processImbalanceCandleTransition(imb, playheadMs));
  updateOpenPositionMtm(engine, playheadMs);
}

/**
 * Наклонка RR≥1: выход по принтам + вход по предрасчитанному касанию линии.
 */
function ingestTrendlineContTrade(engine: ReplayStrategyEngine, trade: ReplayStrategyPrint): void {
  const price = trade.price;
  if (!(price > 0)) return;
  engine.lastPrice = price;
  if (engine.position) {
    tryCloseTrendlineContPosition(engine, trade.time, price);
  }
  maybeOpenTrendlineCont(engine, trade.time);
}

/**
 * Открывает / усредняет по касаниям внутридневной наклонки.
 */
function maybeOpenTrendlineCont(engine: ReplayStrategyEngine, timeMs: number): void {
  const taken = takeTrendlineContSignal(engine.trendlineCont, timeMs, {
    hasPosition: Boolean(engine.position),
    positionSide: engine.position?.side,
  });
  if (!taken) return;
  if (taken.kind === 'open') {
    openTrendlineContPosition(engine, taken.signal);
    return;
  }
  if (taken.kind === 'average' && engine.position) {
    averageTrendlineContPosition(engine, taken.signal);
  }
}

/**
 * Первый вход по касанию наклонки.
 */
function openTrendlineContPosition(engine: ReplayStrategyEngine, signal: TrendlineContSignal): void {
  const side = signal.side === 'buy' ? 'long' : 'short';
  const kind: ReplayStrategyLegKind = signal.side === 'buy' ? 'LONG_TL' : 'SHORT_TL';
  engine.position = {
    side,
    kind,
    entryMs: signal.entryMs,
    entryPrice: signal.entry,
    stopPrice: signal.stop,
    takeProfitPrice: signal.tp,
    deadlineMs: Number.POSITIVE_INFINITY,
    breakevenDone: true,
  };
  engine.trendlineCont.openLineId = signal.lineId;
  engine.trendlineCont.openAdds = 1;
  engine.trendlineCont.suppressTpUntilMs = Number.NEGATIVE_INFINITY;
}

/**
 * Усреднение на следующем касании той же наклонки + перенос стопа/тейка.
 */
function averageTrendlineContPosition(
  engine: ReplayStrategyEngine,
  signal: TrendlineContSignal,
): void {
  const pos = engine.position;
  const tl = engine.trendlineCont;
  if (!pos) return;
  const avg = averageTrendlineContEntry(pos.entryPrice, tl.openAdds, signal.entry);
  /** Тейк заново с RR≥minRr — не сбрасывать на ближайший круглый (иначе сразу TP). */
  const tp = recalcTrendlineContTp(
    signal.side,
    avg,
    tl.point,
    tl.roundStep,
    signal.stop,
    tl.minRr,
  );
  if (tp == null) return;
  pos.entryPrice = avg;
  pos.stopPrice = signal.stop;
  pos.takeProfitPrice = tp;
  tl.openAdds += 1;
  /** Не закрывать по TP на том же 5m баре, где сузили тейк. */
  tl.suppressTpUntilMs = signal.entryMs + TRENDLINE_CONT_FK_SEC * 1000;
}

/**
 * Выход наклонки по TP/SL.
 */
function tryCloseTrendlineContPosition(
  engine: ReplayStrategyEngine,
  timeMs: number,
  price: number,
): void {
  const pos = engine.position;
  if (!pos) return;
  const suppressTp = timeMs < engine.trendlineCont.suppressTpUntilMs;
  if (pos.side === 'long') {
    if (price <= pos.stopPrice) {
      closePosition(engine, timeMs, pos.stopPrice, 'SL');
      onTrendlineContClosed(engine, timeMs);
      return;
    }
    if (!suppressTp && price >= pos.takeProfitPrice) {
      closePosition(engine, timeMs, pos.takeProfitPrice, 'TP');
      onTrendlineContClosed(engine, timeMs);
    }
    return;
  }
  if (price >= pos.stopPrice) {
    closePosition(engine, timeMs, pos.stopPrice, 'SL');
    onTrendlineContClosed(engine, timeMs);
    return;
  }
  if (!suppressTp && price <= pos.takeProfitPrice) {
    closePosition(engine, timeMs, pos.takeProfitPrice, 'TP');
    onTrendlineContClosed(engine, timeMs);
  }
}

/**
 * Сброс усреднения после выхода.
 */
function onTrendlineContClosed(engine: ReplayStrategyEngine, timeMs: number): void {
  engine.trendlineCont.busyUntilMs = timeMs + TRENDLINE_CONT_BUSY_MS;
  engine.trendlineCont.openLineId = null;
  engine.trendlineCont.openAdds = 0;
  engine.trendlineCont.suppressTpUntilMs = Number.NEGATIVE_INFINITY;
}

/**
 * На playhead без новой сделки: добираем сигналы по времени + MTM.
 */
function finalizeTrendlineContOnPlayhead(
  engine: ReplayStrategyEngine,
  playheadMs: number,
): void {
  maybeOpenTrendlineCont(engine, playheadMs);
  updateOpenPositionMtm(engine, playheadMs);
}

/**
 * CNYRUB_TOM / CNY000000TOD: закрыть по концу дня, без overnight.
 */
function maybeFlattenNoOvernight(
  engine: ReplayStrategyEngine,
  playheadMs: number,
): void {
  if (!engine.position) return;
  if (replayStrategyAllowsOvernightCarry(engine.symbol)) return;
  const dayEndMs =
    engine.dayEndMs > 0
      ? engine.dayEndMs
      : engine.trendlineCont.dayEndSec > 0
        ? engine.trendlineCont.dayEndSec * 1000
        : 0;
  if (!(dayEndMs > 0) || playheadMs < dayEndMs) return;
  const px = engine.lastPrice ?? engine.position.entryPrice;
  closePosition(engine, Math.min(playheadMs, dayEndMs), px, 'EOD');
  if (isTrendlineContStrategyId(engine.strategyId)) {
    onTrendlineContClosed(engine, playheadMs);
  }
}

/**
 * Добавляет сделку в бары и обрабатывает закрытие бакета.
 */
function ingestTrade(engine: ReplayStrategyEngine, trade: ReplayStrategyPrint): void {
  const price = trade.price;
  if (!(price > 0)) return;
  engine.lastPrice = price;

  const bucket = Math.floor(trade.time / BAR_MS) * BAR_MS;
  let bar = engine.openBar;
  if (!bar || bar.t !== bucket) {
    if (bar) {
      engine.bars.push(bar);
      onBarClosed(engine, bar);
    }
    bar = {
      t: bucket,
      o: price,
      h: price,
      l: price,
      c: price,
      buyVol: 0,
      sellVol: 0,
      buy1k: 0,
      sell1k: 0,
    };
    engine.openBar = bar;
  }

  bar.h = Math.max(bar.h, price);
  bar.l = Math.min(bar.l, price);
  bar.c = price;
  if (trade.side === 'buy') {
    bar.buyVol += trade.volume;
    if (trade.volume >= 1000) bar.buy1k += trade.volume;
  } else {
    bar.sellVol += trade.volume;
    if (trade.volume >= 1000) bar.sell1k += trade.volume;
  }

  if (engine.position) {
    tryClosePositionOnTrade(engine, trade.time, price, bar);
  }
}

/**
 * Обработка закрытого 5с-бара: каскад / confirm / выходы по H/L.
 */
function onBarClosed(engine: ReplayStrategyEngine, bar: StrategyBar): void {
  if (engine.position) {
    tryClosePositionOnBar(engine, bar);
  }

  if (engine.pending) {
    advanceConfirm(engine, bar);
    return;
  }

  if (engine.position) return;

  const cascade = detectCascade(engine);
  if (!cascade) return;

  const lastMs = cascade.kind === 'DUMP' ? engine.lastDumpMs : engine.lastRallyMs;
  if (bar.t - lastMs < DEBOUNCE_MS) return;

  if (cascade.kind === 'DUMP') engine.lastDumpMs = bar.t;
  else engine.lastRallyMs = bar.t;

  engine.pending = {
    kind: cascade.kind,
    casMs: bar.t,
    l30: cascade.l30,
    h30: cascade.h30,
    confBuy: 0,
    confSell: 0,
    confLo: Number.POSITIVE_INFINITY,
    confHi: Number.NEGATIVE_INFINITY,
    entry: bar.c,
    confBars: 0,
  };
}

/**
 * Детект DUMP/RALLY по последним CASCADE_BARS закрытым барам.
 */
function detectCascade(
  engine: ReplayStrategyEngine,
): { kind: ReplayStrategyCascadeKind; l30: number; h30: number } | null {
  const bars = engine.bars;
  if (bars.length < CASCADE_BARS) return null;
  const slice = bars.slice(-CASCADE_BARS);
  let sell1k = 0;
  let buy1k = 0;
  let l30 = Number.POSITIVE_INFINITY;
  let h30 = Number.NEGATIVE_INFINITY;
  for (const b of slice) {
    sell1k += b.sell1k;
    buy1k += b.buy1k;
    l30 = Math.min(l30, b.l);
    h30 = Math.max(h30, b.h);
  }
  const o30 = slice[0]!.o;
  const c30 = slice[slice.length - 1]!.c;
  if (sell1k >= MIN_FLOW_1K && buy1k < sell1k * OPPOSITE_MAX && c30 - o30 <= -MIN_MOVE) {
    return { kind: 'DUMP', l30, h30 };
  }
  if (buy1k >= MIN_FLOW_1K && sell1k < buy1k * OPPOSITE_MAX && c30 - o30 >= MIN_MOVE) {
    return { kind: 'RALLY', l30, h30 };
  }
  return null;
}

/**
 * Копит confirm-окно и открывает позицию по правилам.
 */
function advanceConfirm(engine: ReplayStrategyEngine, bar: StrategyBar): void {
  const pending = engine.pending;
  if (!pending) return;

  // Confirm стартует со следующего бара после каскада
  if (bar.t <= pending.casMs) return;

  pending.confBuy += bar.buyVol;
  pending.confSell += bar.sellVol;
  pending.confLo = Math.min(pending.confLo, bar.l);
  pending.confHi = Math.max(pending.confHi, bar.h);
  pending.entry = bar.c;
  pending.confBars += 1;

  if (pending.confBars < CONFIRM_BARS) return;

  const side = resolveEntry(engine.strategyId, pending);
  engine.pending = null;
  if (!side || engine.position) return;

  const entryMs = bar.t + BAR_MS - 1;
  const entry = pending.entry;
  const stop =
    side.side === 'long'
      ? Math.max(pending.l30 - SL_PAD, entry - SL_MAX)
      : Math.min(pending.h30 + SL_PAD, entry + SL_MAX);
  const tp = calcFixedTakeProfit(side.side, entry);
  const slDist = Math.abs(entry - stop);
  const tpDist = Math.abs(tp - entry);
  if (!(slDist > 0) || tpDist / slDist < MIN_RR) return;

  engine.position = {
    side: side.side,
    kind: side.kind,
    entryMs,
    entryPrice: entry,
    stopPrice: stop,
    takeProfitPrice: tp,
    deadlineMs: entryMs + MAX_HOLD_MS,
    breakevenDone: false,
  };
}

/**
 * TP cascadeMid (legacy, для тестов/сравнения): середина каскада с clamp.
 */
export function calcCascadeMidTakeProfit(
  side: 'long' | 'short',
  entry: number,
  cascadeLow: number,
  cascadeHigh: number,
): number {
  const mid = (cascadeLow + cascadeHigh) / 2;
  const rawDist = Math.abs(mid - entry);
  const dist = Math.max(TP_MIN, Math.min(TP_MAX, rawDist));
  return side === 'long' ? entry + dist : entry - dist;
}

/**
 * TP v3: фиксированная дистанция от входа.
 */
export function calcFixedTakeProfit(side: 'long' | 'short', entry: number): number {
  return side === 'long' ? entry + TP_FIXED : entry - TP_FIXED;
}

/**
 * После BE_AFTER_MS, если цена в плюсе — стоп на entry±BE_LOCK.
 */
function maybeMoveStopToBreakeven(
  engine: ReplayStrategyEngine,
  timeMs: number,
  price: number,
): void {
  const pos = engine.position;
  if (!pos || pos.breakevenDone) return;
  if (timeMs - pos.entryMs < BE_AFTER_MS) return;
  if (pos.side === 'long') {
    const be = pos.entryPrice + BE_LOCK;
    if (price >= be && be > pos.stopPrice) {
      pos.stopPrice = be;
      pos.breakevenDone = true;
    }
  } else {
    const be = pos.entryPrice - BE_LOCK;
    if (price <= be && be < pos.stopPrice) {
      pos.stopPrice = be;
      pos.breakevenDone = true;
    }
  }
}

/**
 * Решает вход по absorb / dual.
 */
function resolveEntry(
  strategyId: ReplayStrategyId,
  pending: PendingCascade,
): { side: 'long' | 'short'; kind: ReplayStrategyLegKind } | null {
  const { kind, confBuy, confSell, confLo, confHi, l30, h30 } = pending;
  if (kind === 'DUMP') {
    if (confBuy >= confSell * ABSORB_RATIO && confLo >= l30 - HOLD_TOL) {
      return { side: 'long', kind: 'LONG_ABS' };
    }
    if (
      strategyId === 'dual' &&
      confSell >= confBuy * CONT_RATIO &&
      confLo < l30 - BREAK_TOL
    ) {
      return { side: 'short', kind: 'SHORT_CONT' };
    }
    return null;
  }
  if (confSell >= confBuy * ABSORB_RATIO && confHi <= h30 + HOLD_TOL) {
    return { side: 'short', kind: 'SHORT_ABS' };
  }
  if (
    strategyId === 'dual' &&
    confBuy >= confSell * CONT_RATIO &&
    confHi > h30 + BREAK_TOL
  ) {
    return { side: 'long', kind: 'LONG_CONT' };
  }
  return null;
}

/**
 * Выход по high/low бара.
 */
function tryClosePositionOnBar(engine: ReplayStrategyEngine, bar: StrategyBar): void {
  const pos = engine.position;
  if (!pos) return;
  const t = bar.t + BAR_MS - 1;
  maybeMoveStopToBreakeven(engine, t, bar.c);

  if (pos.side === 'long') {
    const hitTp = bar.h >= pos.takeProfitPrice;
    const hitSl = bar.l <= pos.stopPrice;
    if (hitTp && hitSl) {
      // консервативно: сначала SL
      closePosition(engine, t, pos.stopPrice, 'SL');
      return;
    }
    if (hitSl) {
      closePosition(engine, t, pos.stopPrice, 'SL');
      return;
    }
    if (hitTp) {
      closePosition(engine, t, pos.takeProfitPrice, 'TP');
      return;
    }
  } else {
    const hitTp = bar.l <= pos.takeProfitPrice;
    const hitSl = bar.h >= pos.stopPrice;
    if (hitTp && hitSl) {
      closePosition(engine, t, pos.stopPrice, 'SL');
      return;
    }
    if (hitSl) {
      closePosition(engine, t, pos.stopPrice, 'SL');
      return;
    }
    if (hitTp) {
      closePosition(engine, t, pos.takeProfitPrice, 'TP');
      return;
    }
  }

  if (t >= pos.deadlineMs) {
    closePosition(engine, t, bar.c, 'TIME');
  }
}

/**
 * Доп. проверка выхода на сделке (быстрее бара).
 */
function tryClosePositionOnTrade(
  engine: ReplayStrategyEngine,
  timeMs: number,
  price: number,
  bar: StrategyBar,
): void {
  const pos = engine.position;
  if (!pos) return;
  maybeMoveStopToBreakeven(engine, timeMs, price);
  if (pos.side === 'long') {
    if (price <= pos.stopPrice) {
      closePosition(engine, timeMs, pos.stopPrice, 'SL');
      return;
    }
    if (price >= pos.takeProfitPrice) {
      closePosition(engine, timeMs, pos.takeProfitPrice, 'TP');
      return;
    }
  } else {
    if (price >= pos.stopPrice) {
      closePosition(engine, timeMs, pos.stopPrice, 'SL');
      return;
    }
    if (price <= pos.takeProfitPrice) {
      closePosition(engine, timeMs, pos.takeProfitPrice, 'TP');
      return;
    }
  }
  if (timeMs >= pos.deadlineMs) {
    closePosition(engine, timeMs, bar.c, 'TIME');
  }
}

/**
 * MTM / time-stop на playhead без новой сделки.
 */
function updateOpenPositionMtm(engine: ReplayStrategyEngine, playheadMs: number): void {
  const pos = engine.position;
  if (!pos) return;
  if (playheadMs >= pos.deadlineMs && engine.lastPrice != null) {
    closePosition(engine, playheadMs, engine.lastPrice, 'TIME');
  }
}

/**
 * Закрывает позицию.
 */
function closePosition(
  engine: ReplayStrategyEngine,
  exitMs: number,
  exitPrice: number,
  reason: ReplayStrategyExitReason,
  exitNote?: string,
  /** Комиссия в единицах цены (вычитается из pnl) */
  feePrice: number = 0,
): void {
  const pos = engine.position;
  if (!pos) return;
  const raw =
    pos.side === 'long' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice;
  const fee = Number.isFinite(feePrice) && feePrice > 0 ? feePrice : 0;
  const pnl = raw - fee;
  engine.seq += 1;
  engine.closed.push({
    id: `t-${engine.seq}`,
    side: pos.side,
    kind: pos.kind,
    entryMs: pos.entryMs,
    entryPrice: pos.entryPrice,
    exitMs,
    exitPrice,
    exitReason: reason,
    pnl,
    entryReason: pos.entryReason,
    exitNote,
  });
  engine.position = null;
}

/**
 * Собирает снимок UI.
 */
function buildSnapshot(engine: ReplayStrategyEngine): ReplayStrategySnapshot {
  let realized = 0;
  let wins = 0;
  for (const t of engine.closed) {
    realized += t.pnl ?? 0;
    if ((t.pnl ?? 0) > 0) wins += 1;
  }
  let unrealized = 0;
  if (engine.position && engine.lastPrice != null) {
    unrealized =
      engine.position.side === 'long'
        ? engine.lastPrice - engine.position.entryPrice
        : engine.position.entryPrice - engine.lastPrice;
  }

  let phase: ReplayStrategySnapshot['phase'] = 'idle';
  let phaseLabel = defaultPhaseLabel(engine.strategyId);
  if (engine.position) {
    phase = 'in_position';
    phaseLabel =
      engine.position.side === 'long'
        ? `В лонге @ ${engine.position.entryPrice.toFixed(4)}`
        : `В шорте @ ${engine.position.entryPrice.toFixed(4)}`;
  } else if (engine.strategyId === 'largeFlow' && engine.largeFlow.pending) {
    phase = 'confirming';
    const p = engine.largeFlow.pending;
    phaseLabel = `Confirm газ ${p.side === 'buy' ? 'L' : 'S'} ×${Math.round(p.qty)} (MAE ${p.maePts.toFixed(1)}п)`;
  } else if (isImbalanceStrategyId(engine.strategyId) && engine.imbalance.pending) {
    phase = 'confirming';
    const p = engine.imbalance.pending;
    const rangePts = ((p.zoneHigh - p.zoneLow) / CNYRUB_POINT_SIZE).toFixed(1);
    phaseLabel = `Имбаланс ${p.hitSide} ×${Math.round(p.hitQty)} · зона ${rangePts}п · бар ${p.barsAfterImpulse}`;
  } else if (isSiIceStrategyId(engine.strategyId)) {
    const pendingN = engine.siIce.pendings.length;
    const zonesN = engine.siIce.zones.length;
    const twap = engine.siIce.twapBackgrounds[0];
    const twapNote = twap
      ? ` · TWAP ${twap.side === 'sell' ? 'S' : 'L'} ${Math.round(twap.lotsPerMin)}/мин`
      : '';
    if (pendingN > 0) {
      phase = 'confirming';
      phaseLabel = `SI Ice: ${pendingN} лимитк. · зон ${zonesN}${twapNote}`;
    } else {
      phaseLabel = `SI Ice: зон ${zonesN} · ожидание${twapNote}`;
    }
  } else if (isTapeIceBounceStrategyId(engine.strategyId) && engine.tapeIceBounce.pending) {
    phase = 'confirming';
    const p = engine.tapeIceBounce.pending;
    const iceLabel = p.iceSide === 'bid' ? 'лонговый' : 'шортовый';
    phaseLabel = `Лимит ${p.side === 'long' ? 'L' : 'S'} @ ${p.entryPrice.toFixed(4)} · ${iceLabel} айс ${Math.round(p.iceVolume).toLocaleString('ru-RU')}`;
  } else if (isTrendlineContStrategyId(engine.strategyId)) {
    const tl = engine.trendlineCont;
    if (!tl.ready) {
      phaseLabel = 'Загрузка дневных и недельных наклонок…';
    } else {
      const left = tl.signals.length - tl.nextSignalIdx;
      phaseLabel =
        left > 0
          ? `Недельная наклонка · ещё ${left} касаний`
          : `Недельная наклонка · касаний за день: ${tl.signals.length}`;
    }
  } else if (engine.pending) {
    phase = 'confirming';
    phaseLabel = `Подтверждение ${engine.pending.kind} (${engine.pending.confBars}/${CONFIRM_BARS})`;
  }

  const tradeCount = engine.closed.length;
  return {
    strategyId: engine.strategyId,
    phase,
    phaseLabel,
    position: engine.position,
    closedTrades: [...engine.closed].reverse(),
    realizedPnl: realized,
    unrealizedPnl: unrealized,
    totalPnl: realized + unrealized,
    lastPrice: engine.lastPrice,
    tradeCount,
    winrate: tradeCount > 0 ? (100 * wins) / tradeCount : null,
    imbalanceZones: isImbalanceStrategyId(engine.strategyId)
      ? listImbalanceZones(engine.imbalance)
      : [],
    siIceZones: isSiIceStrategyId(engine.strategyId) ? listSiIceZones(engine.siIce) : [],
    siIceSqueezes: isSiIceStrategyId(engine.strategyId) ? listSiIceSqueezes(engine.siIce) : [],
    siIceTwapBackgrounds: isSiIceStrategyId(engine.strategyId)
      ? engine.siIce.twapBackgrounds.map((t) => ({ ...t }))
      : [],
  };
}
