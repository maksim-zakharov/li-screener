// @ts-nocheck
import {
  BACKTESTING_PAIRS,
  BACKTESTING_PAIR_TEMPLATES,
  BACKTESTING_TIMEFRAMES,
  DEFAULT_BACKTESTING_PAIR_ID,
  DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID,
  normalizeBacktestingPairId,
  type BacktestingRunMode,
  type BacktestingTimeframe,
} from './backtesting-config';
import type { BacktestTradeDirectionMode } from './backtesting-types';
import { BACKTESTING_MOEX_PAYOUT_DEFAULT_PERCENT, normalizeBacktestingMoexPayoutPercent } from './backtesting-payout';
import {
  BACKTESTING_MONTHLY_VOLUME_INCREASE_DEFAULT_PERCENT,
  normalizeBacktestingMonthlyVolumeIncreasePercent,
} from './backtesting-volume-scaling';
import {
  BACKTESTING_PROP_LEVERAGE_DEFAULT,
  normalizeBacktestingPropLeverage,
} from './backtesting-leg-buying-power';

const STORAGE_KEY = 'backtesting-settings';

/** Сохранённые настройки бектестинга */
export interface BacktestingSettings {
  /** Режим: один контракт или все контракты шаблона */
  runMode: BacktestingRunMode;
  /** Id выбранной пары (контракт) или шаблона (все контракты) */
  pairId: string;
  /** Таймфрейм */
  timeframe: BacktestingTimeframe;
  /** Суммы позиций по символам ног (строки для полей ввода) */
  legAmounts: Record<string, string>;
  /** Шаг цены в раздвижке (единицы графика) */
  priceStep: string;
  /** Максимальное количество усреднений */
  maxAveragingCount: string;
  /** Цель закрытия (единицы раздвижки, 100 = ratio 1) */
  spreadTarget: string;
  /** Дата начала периода (YYYY-MM-DD) */
  dateFrom: string;
  /** Дата окончания периода (YYYY-MM-DD) */
  dateTo: string;
  /** Payout MOEX (плата за вознаграждение), % */
  payoutPercent: number;
  /** Плечо пропа: маржа = ПС ÷ плечо (только MOEX-фьючи) */
  propLeverage: number;
  /** Рост объёма каждый месяц, % (0 — без наращивания) */
  monthlyVolumeIncreasePercent: number;
  /** Сеточный режим: выход на один шаг от входа */
  stepwiseExit: boolean;
  /** Мартингейл: объём по уровням шага (×1, ×2, ×4, ×8, …) */
  martingale: boolean;
  /** Реверс: buy↔sell на ногах */
  reverse: boolean;
  /** Разрешённые направления: оба / только лонг / только шорт */
  tradeDirection: BacktestTradeDirectionMode;
  /** Закрывать позиции с 18:30 МСК и не открывать новые до следующего дня */
  closeBefore18Msk: boolean;
  /** Не открывать новые входы до 10:00 МСК */
  startTradeAt10Msk: boolean;
  /**
   * Наклонка вместо горизонтальной цели:
   * линия 1 start→end, линия 2/3 ниже на шаг цены.
   */
  slopeEnabled: boolean;
  /** Верхняя линия в начале торгов контракта (единицы раздвижки) */
  slopeStart: string;
  /** Верхняя линия в конце торгов контракта (единицы раздвижки) */
  slopeEnd: string;
  /**
   * Боллинджер вместо сетки/наклонки:
   * close > upper → short, close < lower → long, выход на middle.
   */
  bollingerEnabled: boolean;
  /** Период SMA Боллинджера */
  bollingerPeriod: string;
  /** Множитель стандартного отклонения */
  bollingerStdDev: string;
  /**
   * Мин. шаг между средней (MA) и входом по полосе, единицы раздвижки.
   * Пусто = без фильтра.
   */
  bollingerMinMiddleDistance: string;
}

const DEFAULT_PAIR_ID = DEFAULT_BACKTESTING_PAIR_ID;
const DEFAULT_TIMEFRAME: BacktestingTimeframe = '5m';

function isValidTimeframe(value: unknown): value is BacktestingTimeframe {
  return BACKTESTING_TIMEFRAMES.some((item) => item.value === value);
}

const DEFAULT_TEMPLATE_ID = DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID;

function isValidRunMode(value: unknown): value is BacktestingRunMode {
  return value === 'contract' || value === 'all-contracts';
}

function isValidTradeDirection(value: unknown): value is BacktestTradeDirectionMode {
  return value === 'both' || value === 'long' || value === 'short';
}

function isValidTemplateId(value: unknown): value is string {
  return typeof value === 'string' && BACKTESTING_PAIR_TEMPLATES.some((template) => template.id === value);
}

function isValidPairId(value: unknown): value is string {
  return typeof value === 'string' && BACKTESTING_PAIRS.some((pair) => pair.id === value);
}

function resolveStoredPairId(runMode: BacktestingRunMode, rawPairId: string, defaults: BacktestingSettings): string {
  if (runMode === 'all-contracts') {
    return isValidTemplateId(rawPairId) ? rawPairId : DEFAULT_TEMPLATE_ID;
  }
  return isValidPairId(rawPairId) ? rawPairId : defaults.pairId;
}

/** Значения по умолчанию */
export function getDefaultBacktestingSettings(): BacktestingSettings {
  return {
    runMode: 'contract',
    pairId: DEFAULT_PAIR_ID,
    timeframe: DEFAULT_TIMEFRAME,
    legAmounts: {},
    priceStep: '',
    maxAveragingCount: '',
    spreadTarget: '100',
    dateFrom: '',
    dateTo: '',
    payoutPercent: BACKTESTING_MOEX_PAYOUT_DEFAULT_PERCENT,
    propLeverage: BACKTESTING_PROP_LEVERAGE_DEFAULT,
    monthlyVolumeIncreasePercent: BACKTESTING_MONTHLY_VOLUME_INCREASE_DEFAULT_PERCENT,
    stepwiseExit: false,
    martingale: false,
    reverse: false,
    tradeDirection: 'both',
    closeBefore18Msk: false,
    startTradeAt10Msk: false,
    slopeEnabled: false,
    slopeStart: '101.94',
    slopeEnd: '100.09',
    bollingerEnabled: false,
    bollingerPeriod: '200',
    bollingerStdDev: '2',
    bollingerMinMiddleDistance: '',
  };
}

function isValidDateString(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Загрузка настроек из localStorage */
export function loadBacktestingSettings(): BacktestingSettings {
  const defaults = getDefaultBacktestingSettings();

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;

    const data = JSON.parse(raw) as Partial<BacktestingSettings>;
    const legAmounts =
      data.legAmounts && typeof data.legAmounts === 'object' && !Array.isArray(data.legAmounts)
        ? Object.fromEntries(Object.entries(data.legAmounts).filter(([key, value]) => typeof key === 'string' && typeof value === 'string'))
        : defaults.legAmounts;

    const runMode = isValidRunMode(data.runMode) ? data.runMode : defaults.runMode;
    const rawPairId = typeof data.pairId === 'string' ? normalizeBacktestingPairId(data.pairId) : defaults.pairId;

    return {
      runMode,
      pairId: resolveStoredPairId(runMode, rawPairId, defaults),
      timeframe: isValidTimeframe(data.timeframe) ? data.timeframe : defaults.timeframe,
      legAmounts,
      priceStep:
        typeof data.priceStep === 'string'
          ? data.priceStep
          : typeof (data as { priceStepPercent?: string }).priceStepPercent === 'string'
            ? (data as { priceStepPercent: string }).priceStepPercent
            : defaults.priceStep,
      maxAveragingCount: typeof data.maxAveragingCount === 'string' ? data.maxAveragingCount : defaults.maxAveragingCount,
      spreadTarget: typeof data.spreadTarget === 'string' ? data.spreadTarget : defaults.spreadTarget,
      dateFrom: isValidDateString(data.dateFrom) ? data.dateFrom : defaults.dateFrom,
      dateTo: isValidDateString(data.dateTo) ? data.dateTo : defaults.dateTo,
      payoutPercent:
        typeof data.payoutPercent === 'number' ? normalizeBacktestingMoexPayoutPercent(data.payoutPercent) : defaults.payoutPercent,
      propLeverage:
        typeof data.propLeverage === 'number' ? normalizeBacktestingPropLeverage(data.propLeverage) : defaults.propLeverage,
      monthlyVolumeIncreasePercent:
        typeof data.monthlyVolumeIncreasePercent === 'number'
          ? normalizeBacktestingMonthlyVolumeIncreasePercent(data.monthlyVolumeIncreasePercent)
          : defaults.monthlyVolumeIncreasePercent,
      stepwiseExit: typeof data.stepwiseExit === 'boolean' ? data.stepwiseExit : defaults.stepwiseExit,
      martingale: typeof data.martingale === 'boolean' ? data.martingale : defaults.martingale,
      reverse: typeof data.reverse === 'boolean' ? data.reverse : defaults.reverse,
      tradeDirection: isValidTradeDirection(data.tradeDirection) ? data.tradeDirection : defaults.tradeDirection,
      closeBefore18Msk: typeof data.closeBefore18Msk === 'boolean' ? data.closeBefore18Msk : defaults.closeBefore18Msk,
      startTradeAt10Msk: typeof data.startTradeAt10Msk === 'boolean' ? data.startTradeAt10Msk : defaults.startTradeAt10Msk,
      slopeEnabled: typeof data.slopeEnabled === 'boolean' ? data.slopeEnabled : defaults.slopeEnabled,
      slopeStart: typeof data.slopeStart === 'string' ? data.slopeStart : defaults.slopeStart,
      slopeEnd: typeof data.slopeEnd === 'string' ? data.slopeEnd : defaults.slopeEnd,
      bollingerEnabled: typeof data.bollingerEnabled === 'boolean' ? data.bollingerEnabled : defaults.bollingerEnabled,
      bollingerPeriod: typeof data.bollingerPeriod === 'string' ? data.bollingerPeriod : defaults.bollingerPeriod,
      bollingerStdDev: typeof data.bollingerStdDev === 'string' ? data.bollingerStdDev : defaults.bollingerStdDev,
      bollingerMinMiddleDistance:
        typeof data.bollingerMinMiddleDistance === 'string'
          ? data.bollingerMinMiddleDistance
          : defaults.bollingerMinMiddleDistance,
    };
  } catch {
    return defaults;
  }
}

/** Сохранение настроек в localStorage */
export function saveBacktestingSettings(settings: BacktestingSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}
