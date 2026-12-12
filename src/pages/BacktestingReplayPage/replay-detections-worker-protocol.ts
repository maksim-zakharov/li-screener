// @ts-nocheck
import type { MoexDetectionTickerSettings } from '../ScalpingMoex/moex-detection-settings';
import type { ReplayTimelineEvent } from './replay-api';
import type {
  ReplayDetectionsComputePhase,
  ReplayDetectionsResult,
} from './replay-detections';

/** Запрос на прогон детекций. */
export interface ReplayDetectionsWorkerRunRequest {
  /** Тип */
  type: 'run';
  /** Id задачи */
  id: string;
  /** События дня */
  events: ReplayTimelineEvent[];
  /** Настройки тикера */
  settings: MoexDetectionTickerSettings;
}

/** Отмена задачи. */
export interface ReplayDetectionsWorkerCancelRequest {
  /** Тип */
  type: 'cancel';
  /** Id задачи */
  id: string;
}

/** Запрос в worker. */
export type ReplayDetectionsWorkerRequest =
  | ReplayDetectionsWorkerRunRequest
  | ReplayDetectionsWorkerCancelRequest;

/** Промежуточный результат фазы. */
export interface ReplayDetectionsWorkerPartialResponse {
  /** Тип */
  type: 'partial';
  /** Id задачи */
  id: string;
  /** Частичный результат */
  result: ReplayDetectionsResult;
  /** Фаза расчёта */
  phase: ReplayDetectionsComputePhase;
}

/** Финальный результат. */
export interface ReplayDetectionsWorkerResultResponse {
  /** Тип */
  type: 'result';
  /** Id задачи */
  id: string;
  /** Полный результат */
  result: ReplayDetectionsResult;
}

/** Ошибка worker. */
export interface ReplayDetectionsWorkerErrorResponse {
  /** Тип */
  type: 'error';
  /** Id задачи */
  id: string;
  /** Текст */
  message: string;
}

/** Ответ worker. */
export type ReplayDetectionsWorkerResponse =
  | ReplayDetectionsWorkerPartialResponse
  | ReplayDetectionsWorkerResultResponse
  | ReplayDetectionsWorkerErrorResponse;
