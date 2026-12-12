// @ts-nocheck
import { lastValueFrom } from 'rxjs';
import type { HistoryObject } from 'alor-api';

import type { ResolutionString } from '@/assets/charting_library';
import type { DataService } from '@/api/common/data.service';
import { normalizeChartHistoryPayload } from '@/api/common/chart-history-merge';

import type { ReplayChartTimeframeSec, ReplayTradeCandle } from './replay-trades-candles';

/** Сколько календарных дней истории до начала выбранного дня. */
export const REPLAY_HISTORY_WARMUP_DAYS = 7;

/** Лимит countBack для Alor (неделя 1с иначе раздувает запрос). */
export const REPLAY_HISTORY_MAX_COUNT_BACK = 15_000;

/**
 * TV/Alor resolution для шага свечи реплея.
 */
export function mapReplayChartStepToResolution(stepSec: ReplayChartTimeframeSec): ResolutionString {
  switch (stepSec) {
    case 0.5:
      // У Alor нет 0.5с — warmup для субсекундного ТФ не используем (см. fetch).
      return '1S' as ResolutionString;
    case 1:
      return '1S' as ResolutionString;
    case 5:
      return '5S' as ResolutionString;
    case 15:
      return '15S' as ResolutionString;
    case 60:
      return '1' as ResolutionString;
    case 300:
      return '5' as ResolutionString;
    case 900:
      return '15' as ResolutionString;
    case 3600:
      return '60' as ResolutionString;
    default:
      return '5' as ResolutionString;
  }
}

/**
 * Склеивает реальную историю до dayStartSec и свечи реплея с выбранного дня.
 * На пересечении времени побеждает live (реплей).
 */
export function mergeReplayCandlesWithHistory(
  history: readonly ReplayTradeCandle[],
  live: readonly ReplayTradeCandle[],
  dayStartSec: number,
): ReplayTradeCandle[] {
  const safeDayStart = Number.isFinite(dayStartSec) ? dayStartSec : 0;
  const byTime = new Map<number, ReplayTradeCandle>();

  for (const candle of history) {
    if (!(candle.time > 0) || candle.time >= safeDayStart) continue;
    byTime.set(candle.time, candle);
  }
  for (const candle of live) {
    if (!(candle.time > 0)) continue;
    byTime.set(candle.time, candle);
  }

  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * Нормализует HistoryObject → ReplayTradeCandle (unix sec).
 */
export function mapHistoryObjectToReplayCandle(raw: HistoryObject): ReplayTradeCandle | null {
  const tNum = Number(raw.time);
  const timeSec = !Number.isFinite(tNum) ? 0 : tNum > 1e12 ? Math.floor(tNum / 1000) : Math.floor(tNum);
  const open = Number(raw.open);
  const high = Number(raw.high);
  const low = Number(raw.low);
  const close = Number(raw.close);
  const volume = Number(raw.volume);
  if (!(timeSec > 0) || !(high > 0) || !(low > 0) || !(close > 0) || !(open > 0)) {
    return null;
  }
  return {
    time: timeSec,
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) && volume > 0 ? volume : 0,
  };
}

/**
 * Грузит ~неделю реальных свечей выбранного ТФ до начала дня реплея (не включая день).
 */
export async function fetchReplayHistoryWarmupCandles(params: {
  /** DataService (Alor MOEX) */
  dataService: DataService;
  /** Тикер */
  symbol: string;
  /** Шаг свечи реплея, сек */
  stepSec: ReplayChartTimeframeSec;
  /** Начало выбранного дня (локальная полночь), ms */
  dayFromMs: number;
  /** Abort */
  signal?: AbortSignal;
}): Promise<ReplayTradeCandle[]> {
  const { dataService, symbol, stepSec, dayFromMs, signal } = params;
  const ticker = symbol.trim();
  if (!ticker || !(dayFromMs > 0)) {
    return [];
  }
  if (signal?.aborted) {
    return [];
  }
  // Alor не отдаёт субсекундные свечи — на 0.5с только live-сделки реплея.
  if (stepSec < 1) {
    return [];
  }

  const dayStartSec = Math.floor(dayFromMs / 1000);
  const toSec = dayStartSec;
  const fromSec = dayStartSec - REPLAY_HISTORY_WARMUP_DAYS * 86400;
  if (!(toSec > fromSec)) {
    return [];
  }

  const resolution = mapReplayChartStepToResolution(stepSec);
  const countBack = Math.min(
    REPLAY_HISTORY_MAX_COUNT_BACK,
    Math.ceil((toSec - fromSec) / Math.max(1, stepSec)) + 32,
  );

  const result = await lastValueFrom(
    dataService.getChartData(ticker, resolution, {
      from: fromSec,
      to: toSec,
      firstDataRequest: true,
      countBack,
    }),
  );

  if (signal?.aborted) {
    return [];
  }

  return normalizeChartHistoryPayload(result)
    .map(mapHistoryObjectToReplayCandle)
    .filter((c): c is ReplayTradeCandle => c != null && c.time >= fromSec && c.time < dayStartSec)
    .sort((a, b) => a.time - b.time);
}
