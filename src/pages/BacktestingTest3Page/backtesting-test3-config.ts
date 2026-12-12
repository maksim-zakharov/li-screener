// @ts-nocheck
import {
  MOEX_CURRENCY_METAL_CONTRACT_QUARTERS,
  moexCurrencyMetalFuture,
} from '@/constants/moex-currency-metal-contracts';

/** Период ATRP / ADR в днях */
export const BACKTESTING_TEST3_ATRP_PERIOD = 7;

/** Период ATR на 15m для нормировки угла тренда */
export const BACKTESTING_TEST3_TREND_ATR_PERIOD = 14;

/** Окно регрессии тренда: последние N календарных дней */
export const BACKTESTING_TEST3_TREND_LOOKBACK_DAYS = 7;

/**
 * Окно swing-пивота (баров слева/справа).
 * k=2 ловит структурный LH 14:15 (CNYRUB 06.07); k=3 его пропускал из‑за 15:00 выше.
 */
export const BACKTESTING_TEST3_SWING_K = 2;

/**
 * Мин. зазор между якорями span-наклонки, sec.
 * 0 — без ограничения: любой LH/HL после экстремума (внутри дня тоже).
 */
export const BACKTESTING_TEST3_WEEK_SPAN_MIN_GAP_SEC = 0;

/** Максимум горизонтальных S/R уровней на графике */
export const BACKTESTING_TEST3_MAX_SR_LEVELS_PER_PERIOD = 6;

/** Максимум горизонтальных S/R уровней (legacy / общий потолок) */
export const BACKTESTING_TEST3_MAX_SR_LEVELS = 12;

/** Допуск кластеризации S/R относительно цены, % */
export const BACKTESTING_TEST3_SR_CLUSTER_PCT = 0.08;

/** Порог «сильного» тренда по |углу|, градусы */
export const BACKTESTING_TEST3_TREND_STRONG_DEG = 25;

/** Порог «слабого» тренда по |углу|, градусы */
export const BACKTESTING_TEST3_TREND_WEAK_DEG = 10;

/** Интервал обновления ATRP / уровней, мс */
export const BACKTESTING_TEST3_REFRESH_MS = 15_000;

/** Тикер графика валюты по умолчанию */
export const BACKTESTING_TEST3_CHART_TICKER = 'CNYRUB_TOM';

/** Спот TOD для графика валюты */
export const BACKTESTING_TEST3_TOD_CHART_TICKER = 'CNY000000TOD';

/** Live-цены, которых нет в ATRP-таблице */
export const BACKTESTING_TEST3_CHART_EXTRA_LIVE_TICKERS = [BACKTESTING_TEST3_TOD_CHART_TICKER] as const;

/** Вариант графика валюты */
export type BacktestingTest3FxChartId = 'TOM' | 'TOD';

/** Вариант графика фьючерса */
export type BacktestingTest3FuturesChartId = 'SI' | 'CNY' | 'CNYRUBF';

/** Кнопка переключения тикера на графике */
export interface BacktestingTest3ChartTickerOption<TId extends string = string> {
  /** Стабильный id выбора */
  id: TId;
  /** Тикер MOEX */
  ticker: string;
  /** Подпись кнопки */
  label: string;
}

/** TOM / TOD на графике валюты */
export const BACKTESTING_TEST3_FX_CHART_OPTIONS: ReadonlyArray<
  BacktestingTest3ChartTickerOption<BacktestingTest3FxChartId>
> = [
  { id: 'TOM', ticker: BACKTESTING_TEST3_CHART_TICKER, label: 'TOM' },
  { id: 'TOD', ticker: BACKTESTING_TEST3_TOD_CHART_TICKER, label: 'TOD' },
];

/** localStorage id графика валюты */
export const BACKTESTING_TEST3_FX_CHART_LS_KEY = 'backtesting-test3-fx-chart';

/** localStorage id графика фьючерса */
export const BACKTESTING_TEST3_FUTURES_CHART_LS_KEY = 'backtesting-test3-futures-chart';

/**
 * Ближайшие SI / CNY и вечный CNYRUBF для графика фьючерса.
 */
export function buildBacktestingTest3FuturesChartOptions(): ReadonlyArray<
  BacktestingTest3ChartTickerOption<BacktestingTest3FuturesChartId>
> {
  const [near] = MOEX_CURRENCY_METAL_CONTRACT_QUARTERS;
  return [
    { id: 'SI', ticker: moexCurrencyMetalFuture('SI', near), label: 'SI' },
    { id: 'CNY', ticker: moexCurrencyMetalFuture('CNY', near), label: 'CNY' },
    { id: 'CNYRUBF', ticker: 'CNYRUBF', label: 'CNYRUBF' },
  ];
}

export const BACKTESTING_TEST3_FUTURES_CHART_OPTIONS = buildBacktestingTest3FuturesChartOptions();

/**
 * Читает сохранённый id графика; при мусоре — fallback.
 */
export function readStoredChartTickerId<TId extends string>(
  key: string,
  allowed: readonly TId[],
  fallback: TId,
): TId {
  if (typeof localStorage === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(key)?.trim();
    if (raw && (allowed as readonly string[]).includes(raw)) {
      return raw as TId;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

/** Сохраняет id графика. */
export function persistChartTickerId(key: string, id: string): void {
  try {
    localStorage.setItem(key, id);
  } catch {
    /* ignore */
  }
}

/**
 * Межбанк на графике через Compare (Twelve Data CNY/RUB).
 * Формат ноги: `TD:CNY-RUB` — как в TradeFi datafeed.
 */
export const BACKTESTING_TEST3_CHART_COMPARE_TICKER = 'TD:CNY-RUB';

/** Тикер второго графика (SI, ближайший квартал) */
export const BACKTESTING_TEST3_SI_CHART_TICKER = moexCurrencyMetalFuture(
  'SI',
  MOEX_CURRENCY_METAL_CONTRACT_QUARTERS[0],
);

/**
 * Overlay «справедливая» на графике SI.
 * Виртуальный тикер: в легенде — «Справедливая», данные — {@link BACKTESTING_TEST3_SI_FAIR_UNDERLYING_TICKER}.
 */
export const BACKTESTING_TEST3_SI_CHART_COMPARE_TICKER = 'FAIR:SI';

/** Overlay «справедливая» на графике CNY / CNYRUBF */
export const BACKTESTING_TEST3_CNY_CHART_COMPARE_TICKER = 'FAIR:CNY';

/** Фактический источник свечей для FAIR:SI */
export const BACKTESTING_TEST3_SI_FAIR_UNDERLYING_TICKER = 'TD:USD-RUB';

/**
 * Базовый делитель OHLC USD/RUB → шкала SI (без carry).
 * 78 / 0.001 = 78000.
 */
export const BACKTESTING_TEST3_SI_CHART_COMPARE_DIVISOR = 0.001;

/** Overlay «справедливая» для выбранного фьючерса. */
export function resolveFuturesChartFairOverlay(id: BacktestingTest3FuturesChartId): {
  compareTicker: string;
  scaleToSpot: number;
} {
  if (id === 'SI') {
    return {
      compareTicker: BACKTESTING_TEST3_SI_CHART_COMPARE_TICKER,
      scaleToSpot: BACKTESTING_TEST3_SI_CHART_COMPARE_DIVISOR,
    };
  }
  return {
    compareTicker: BACKTESTING_TEST3_CNY_CHART_COMPARE_TICKER,
    scaleToSpot: 1,
  };
}

/** Инструмент для ATRP / спредов */
export interface BacktestingTest3Instrument {
  /** Тикер MOEX */
  ticker: string;
  /** Подпись в таблице */
  label: string;
  /** Группа для сопоставления с Twelve Data */
  group: 'usdrub' | 'cnyrub' | 'eurrub';
  /** Нужен масштаб ×0.001 к споту TD */
  scaleToSpot: number;
}

/**
 * Список инструментов Тест3: спот/RUBF + SI/CNY/EU (ближайший контракт).
 */
export function buildBacktestingTest3Instruments(): BacktestingTest3Instrument[] {
  const [near] = MOEX_CURRENCY_METAL_CONTRACT_QUARTERS;
  return [
    { ticker: 'CNYRUB_TOM', label: 'CNYRUB_TOM', group: 'cnyrub', scaleToSpot: 1 },
    {
      ticker: moexCurrencyMetalFuture('SI', near),
      label: `SI ${near}`,
      group: 'usdrub',
      scaleToSpot: 0.001,
    },
    {
      ticker: moexCurrencyMetalFuture('CNY', near),
      label: `CNY ${near}`,
      group: 'cnyrub',
      scaleToSpot: 1,
    },
    {
      ticker: moexCurrencyMetalFuture('EU', near),
      label: `EU ${near}`,
      group: 'eurrub',
      scaleToSpot: 0.001,
    },
    { ticker: 'CNYRUBF', label: 'CNYRUBF', group: 'cnyrub', scaleToSpot: 1 },
    { ticker: 'USDRUBF', label: 'USDRUBF', group: 'usdrub', scaleToSpot: 1 },
    { ticker: 'EURRUBF', label: 'EURRUBF', group: 'eurrub', scaleToSpot: 1 },
  ];
}

export const BACKTESTING_TEST3_INSTRUMENTS = buildBacktestingTest3Instruments();

/** Символы Twelve Data API для межбанка */
export const BACKTESTING_TEST3_TD_SYMBOLS = ['USD/RUB', 'CNY/RUB', 'EUR/RUB'] as const;

/** Маппинг группы инструмента → символ TD */
export const BACKTESTING_TEST3_GROUP_TO_TD: Record<BacktestingTest3Instrument['group'], string> = {
  usdrub: 'USD/RUB',
  cnyrub: 'CNY/RUB',
  eurrub: 'EUR/RUB',
};
