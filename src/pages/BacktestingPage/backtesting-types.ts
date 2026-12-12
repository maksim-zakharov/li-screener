// @ts-nocheck
import type { HistoryObject } from 'alor-api';
import type { FundingHistoryItem } from '@/api/pump-api';

/** Направление спред-позиции */
export type BacktestSpreadDirection = 'long' | 'short';

/** Режим фильтрации входов: оба направления / только лонг / только шорт */
export type BacktestTradeDirectionMode = 'both' | 'long' | 'short';

/** Сторона заявки по инструменту */
export type BacktestOrderSide = 'buy' | 'sell';

/** Причина заявки */
export type BacktestOrderReason = 'entry' | 'average' | 'exit' | 'period_end' | 'day_end';

/** Заявка по одному инструменту */
export interface BacktestOrder {
  /** Уникальный id */
  id: string;
  /** Id спред-позиции */
  positionId: string;
  /** Символ инструмента */
  symbol: string;
  /** Сторона */
  side: BacktestOrderSide;
  /** Цена исполнения */
  price: number;
  /** Количество (лоты/единицы) */
  quantity: number;
  /**
   * Контракты из поля ввода (для фандинга *RUBF и подписей).
   * Не путать с `quantity` = amount/price в движке.
   */
  contracts?: number;
  /** Сумма в деньгах */
  amount: number;
  /** Время свечи (unix sec) */
  time: number;
  /** Причина */
  reason: BacktestOrderReason;
  /** Спред-ratio на момент заявки */
  spreadRatio: number;
}

/** Сводка по одному квартальному сегменту */
export interface BacktestQuarterSegmentSummary {
  /** Квартал контракта */
  quarter: string;
  /** Подпись пары */
  pairLabel: string;
  /** PnL сегмента */
  totalPnl: number;
  /** Число позиций */
  positionCount: number;
}

/** Вертикальная метка смены контракта на графике спреда */
export interface BacktestContractChangeMarker {
  /** Время на оси графика (unix sec) */
  time: number;
  /** Подпись нового контракта (квартал) */
  label: string;
}

/** Спред-позиция (арбитраж) */
export interface BacktestPosition {
  /** Уникальный id */
  id: string;
  /** Квартал контракта (режим «все контракты») */
  contractQuarter?: string;
  /** Время экспирации контракта (unix sec), если известно */
  expiryTime?: number;
  /** Направление: long = покупка спреда */
  direction: BacktestSpreadDirection;
  /** Время входа */
  entryTime: number;
  /** Время выхода */
  exitTime: number | null;
  /** Ratio при входе (средневзв.) */
  entryRatio: number;
  /** Ratio при выходе */
  exitRatio: number | null;
  /** Количество усреднений */
  averageCount: number;
  /** PnL позиции (сумма по ногам) */
  pnl: number | null;
  /** PnL по каждой ноге */
  legPnl: Record<string, number>;
  /** Комиссия MOEX по позиции (сумма за вход, усреднения и выход), ₽ */
  moexCommission: number;
  /** Закрыта принудительно на последней свече периода */
  closedAtPeriodEnd: boolean;
  /** Закрыта принудительно к 18:30 МСК (опция «закрываться до 18:30») */
  closedAtDayEnd?: boolean;
  /** Открыта ли позиция */
  isOpen: boolean;
}

/** Выровненный бар для бектеста */
export interface BacktestAlignedBar {
  /** Время свечи (unix sec) */
  time: number;
  /** Спред-ratio close (parity = 1) */
  ratio: number;
  /** Спред-ratio open (parity = 1); если нет — = ratio */
  openRatio?: number;
  /** Спред-ratio high (parity = 1); если нет — = ratio */
  highRatio?: number;
  /** Спред-ratio low (parity = 1); если нет — = ratio */
  lowRatio?: number;
  /** Цены close по ногам */
  legCloses: Record<string, number>;
}

/** Загруженные данные для бектеста */
export interface BacktestLoadedData {
  /** Свечи по каждой ноге */
  legHistories: Record<string, HistoryObject[]>;
  /** История спреда (абсолютный close; на графике Y ≈ close при fair≈parity) */
  spreadHistory: HistoryObject[];
  /** Выровненные бары */
  alignedBars: BacktestAlignedBar[];
  /** История фандинга MOEX *RUBF по ногам */
  legFundingHistories: Record<string, FundingHistoryItem[]>;
  /** Биржевое ГО ISS (₽) на 1 контракт по ногам — для ПС/РЕПО */
  legInitialMargins?: Record<string, number>;
  /** Live-объём 1 лота/контракта MOEX в ₽ (акции TQBR и фьючи) — для маржи equity */
  legVolumes?: Record<string, number>;
  /** Склейка графика: исходный unix бара → время на оси */
  stitchTimeMap?: Record<number, number>;
  /** Склейка графика: время на оси → исходный unix (подписи) */
  originalTimeByChartTime?: Record<number, number>;
  /** Сегменты предэкспирационных дней для раздельных серий графика */
  alignedBarSegments?: BacktestAlignedBar[][];
}

/** Метрики просадки (считаются в Worker) */
export interface BacktestStoredMtmDrawdown {
  /** Макс. просадка, ₽ */
  maxDrawdownRub: number;
  /** Макс. просадка, % от пика */
  maxDrawdownPercent: number;
  /** Макс. время от лоя до хая, sec */
  maxRecoverySec: number;
}

/** Предрасчитанная MTM-эквити (полный расчёт в Worker; UI только рисует) */
export interface BacktestStoredMtmEquity {
  /** Точки: PnL + готовая эквити с депозитом/payout */
  points: Array<{
    /** Unix sec */
    time: number;
    /** Подпись */
    label: string;
    /** Сырой PnL MOEX (для merge сегментов) */
    moexPnl: number;
    /** Сырой PnL Forex; null если Forex выключен */
    forexPnl: number | null;
    /** Эквити MOEX к отрисовке */
    moexEquity: number;
    /** Эквити Forex к отрисовке */
    forexEquity: number | null;
  }>;
  /** Были ли Forex-заявки / серия Forex */
  includeForex: boolean;
  /** Стартовый депозит MOEX, ₽ */
  moexDepositRub: number;
  /** Стартовый депозит Forex, ₽ */
  forexDepositRub: number;
  /** Метрики просадки по суммарной эквити */
  drawdown: BacktestStoredMtmDrawdown;
}

/** Результат бектеста */
export interface BacktestResult {
  /** Заявки */
  orders: BacktestOrder[];
  /** Позиции */
  positions: BacktestPosition[];
  /** Суммарный PnL закрытых позиций */
  totalPnl: number;
  /** Загруженные данные */
  data: BacktestLoadedData;
  /**
   * MTM-эквити + просадка (полный расчёт в Worker; UI только рисует).
   */
  mtmEquity?: BacktestStoredMtmEquity;
  /** Сводка по кварталам (режим «все контракты») */
  segments?: BacktestQuarterSegmentSummary[];
  /** Вертикальные метки смены контрактов на спреде */
  contractChanges?: BacktestContractChangeMarker[];
}

/** Статус параллельной задачи загрузки */
export type BacktestLoadTaskStatus = 'pending' | 'loading' | 'done';

/** Одна задача загрузки (тикер / фандинг) */
export interface BacktestLoadTask {
  /** Id задачи */
  id: string;
  /** Подпись */
  label: string;
  /** Статус */
  status: BacktestLoadTaskStatus;
}

/** Прогресс загрузки */
export interface BacktestLoadProgress {
  /** Текущий шаг */
  current: number;
  /** Всего шагов */
  total: number;
  /** Подпись текущего шага */
  label: string;
  /** Параллельные задачи загрузки */
  tasks?: BacktestLoadTask[];
  /**
   * Явный процент полосы 0–100.
   * Если задан — UI не считает current/total (нужно для прогресса внутри квартала).
   */
  percent?: number;
}
