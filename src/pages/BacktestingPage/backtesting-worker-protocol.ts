// @ts-nocheck
import type { FundingHistoryItem } from '@/api/pump-api';

import type { BacktestRunParams } from './backtesting-engine';
import type { PackedBacktestAlignedBars } from './backtesting-aligned-bars-pack';
import type { BacktestOrder, BacktestPosition, BacktestStoredMtmEquity } from './backtesting-types';

/** Результат движка без тяжёлого data (есть на main) */
export interface BacktestEngineWorkerResult {
  /** Заявки */
  orders: BacktestOrder[];
  /** Позиции */
  positions: BacktestPosition[];
  /** Суммарный PnL */
  totalPnl: number;
  /** MTM-эквити + просадка (считается в Worker) */
  mtmEquity?: BacktestStoredMtmEquity;
}

/** Данные для движка в Worker (packed bars + funding) */
export interface BacktestWorkerRunData {
  /** Упакованные alignedBars (values — Transferable) */
  packedBars: PackedBacktestAlignedBars;
  /** История фандинга MOEX *RUBF по ногам */
  legFundingHistories: Record<string, FundingHistoryItem[]>;
  /** Биржевое ГО ISS (₽) на 1 контракт по ногам */
  legInitialMargins?: Record<string, number>;
  /** Live-объём 1 лота MOEX в ₽ (для маржи акций в MTM-депозите) */
  legVolumes?: Record<string, number>;
}

/** Запрос в worker */
export interface BacktestWorkerRequest {
  /** Тип сообщения */
  type: 'run';
  /** Id запроса (корреляция ответа) */
  id: string;
  /** Данные для движка */
  data: BacktestWorkerRunData;
  /** Параметры движка */
  params: BacktestRunParams;
}

/** Успешный ответ worker */
export interface BacktestWorkerSuccessResponse {
  /** Тип */
  type: 'result';
  /** Id запроса */
  id: string;
  /** Результат без data */
  result: BacktestEngineWorkerResult;
}

/** Ошибка worker */
export interface BacktestWorkerErrorResponse {
  /** Тип */
  type: 'error';
  /** Id запроса */
  id: string;
  /** Текст ошибки */
  message: string;
}

/** Прогресс worker (движок / MTM) */
export interface BacktestWorkerProgressResponse {
  /** Тип */
  type: 'progress';
  /** Id запроса */
  id: string;
  /** Текущий шаг */
  current: number;
  /** Всего шагов */
  total: number;
  /** Подпись фазы */
  label: string;
  /** Процент 0–100 для полосы */
  percent: number;
}

/** Ответ worker */
export type BacktestWorkerResponse =
  | BacktestWorkerSuccessResponse
  | BacktestWorkerErrorResponse
  | BacktestWorkerProgressResponse;
