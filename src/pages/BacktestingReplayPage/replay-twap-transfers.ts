// @ts-nocheck
import type { AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import type { MoexDetectionTickerSettings } from '../ScalpingMoex/moex-detection-settings';
import { serverTwapPatternKey } from '../ScalpingMoexTwaps/server-twap-telegram';
import {
  buildTwapTransferMap,
  type TwapTransferPeer,
} from '../ScalpingMoexTwaps/twap-transfers';
import { detectReplayAlgos } from './replay-algos';
import { fetchReplayEventsPages, type ReplayTimelineEvent } from './replay-api';

/**
 * Юань-инструменты, для которых в реплее есть кнопка переливов.
 * CNYRUBF (вечник) в списке UI, но из qscalp-архивов его не грузим.
 */
export const REPLAY_CNY_TRANSFER_SYMBOLS = [
  'CNYRUBF',
  'CNY-12.26',
  'CNYRUB_TOM',
  'CNY000000TOD',
] as const;

/**
 * Соседи для подгрузки сделок из архивов (без вечника CNYRUBF — в qscalp нет).
 */
export const REPLAY_CNY_TRANSFER_PEER_SYMBOLS = [
  'CNY-12.26',
  'CNYRUB_TOM',
  'CNY000000TOD',
] as const;

/** Тикер из группы переливов. */
export type ReplayCnyTransferSymbol = (typeof REPLAY_CNY_TRANSFER_SYMBOLS)[number];

/** Результат подгрузки переливов. */
export interface ReplayTwapTransfersResult {
  /** Ключ TWAP → парный перелив */
  byKey: ReadonlyMap<string, TwapTransferPeer>;
  /** TWAP соседних инструментов */
  peerPatterns: readonly AlorServerTwapPattern[];
  /** Число TWAP текущего тикера с переливом */
  transferCount: number;
}

/**
 * Показывает ли реплей кнопку «Подгрузить переливы» для тикера.
 */
export function isReplayCnyTransferSymbol(symbol: string): boolean {
  const upper = String(symbol).trim().toUpperCase();
  return (REPLAY_CNY_TRANSFER_SYMBOLS as readonly string[]).some(
    (item) => item.toUpperCase() === upper,
  );
}

/**
 * Соседние юань-инструменты для подгрузки (без текущего, без вечника).
 */
export function peerReplayCnyTransferSymbols(symbol: string): string[] {
  const upper = String(symbol).trim().toUpperCase();
  return REPLAY_CNY_TRANSFER_PEER_SYMBOLS.filter((item) => item.toUpperCase() !== upper);
}

/**
 * Ключ паттерна текущего тикера для lookup перелива.
 */
export function replayAlgoTransferKey(
  pattern: Pick<MoexAlgoPattern, 'side' | 'volume' | 'startTime' | 'intervalMs'>,
  symbol: string,
): string {
  return serverTwapPatternKey({
    symbol,
    side: pattern.side,
    volume: pattern.volume,
    startTime: pattern.startTime,
    intervalMs: pattern.intervalMs,
  });
}

/**
 * MoexAlgoPattern → AlorServerTwapPattern с тикером.
 */
export function toReplayTransferTwapPattern(
  pattern: MoexAlgoPattern,
  symbol: string,
): AlorServerTwapPattern {
  return {
    symbol,
    volume: pattern.volume,
    side: pattern.side,
    intervalMs: pattern.intervalMs,
    count: pattern.count,
    startTime: pattern.startTime,
    lastTime: pattern.lastTime,
    active: pattern.active,
  };
}

/**
 * Загружает сделки соседнего тикера за день (только stream=trades).
 */
export async function fetchReplayDayTrades(params: {
  /** Тикер */
  symbol: string;
  /** YYYY-MM-DD */
  day: string;
  /** From ms */
  fromMs: number;
  /** To ms */
  toMs: number;
  /** Abort */
  signal?: AbortSignal;
}): Promise<ReplayTimelineEvent[]> {
  if (!(params.toMs > params.fromMs)) return [];
  const events: ReplayTimelineEvent[] = [];
  await fetchReplayEventsPages({
    symbol: params.symbol,
    day: params.day,
    from: new Date(params.fromMs).toISOString(),
    to: new Date(params.toMs).toISOString(),
    stream: 'trades',
    direction: 'asc',
    signal: params.signal,
    onPage: (page) => {
      if (page.events.length > 0) {
        events.push(...page.events);
      }
    },
  });
  return events;
}

/**
 * Подгружает сделки соседних CNY-инструментов, считает TWAP и карту переливов
 * относительно TWAP текущего тикера.
 */
export async function loadReplayCnyTwapTransfers(params: {
  /** Текущий тикер */
  symbol: string;
  /** YYYY-MM-DD */
  day: string;
  /** From ms */
  fromMs: number;
  /** To ms */
  toMs: number;
  /** Уже посчитанные TWAP текущего тикера */
  currentAlgos: readonly MoexAlgoPattern[];
  /** Настройки детекции по тикеру */
  settingsForSymbol: (
    symbol: string,
  ) => Pick<MoexDetectionTickerSettings, 'algoMinVolume' | 'algoMinDurationSec'>;
  /** Abort */
  signal?: AbortSignal;
}): Promise<ReplayTwapTransfersResult> {
  const peers = peerReplayCnyTransferSymbols(params.symbol);
  const peerPatterns: AlorServerTwapPattern[] = [];

  await Promise.all(
    peers.map(async (peerSymbol) => {
      try {
        const events = await fetchReplayDayTrades({
          symbol: peerSymbol,
          day: params.day,
          fromMs: params.fromMs,
          toMs: params.toMs,
          signal: params.signal,
        });
        if (params.signal?.aborted) {
          throw new DOMException('AbortError', 'AbortError');
        }
        const algos = detectReplayAlgos(events, {
          settings: params.settingsForSymbol(peerSymbol),
        });
        for (const algo of algos) {
          peerPatterns.push(toReplayTransferTwapPattern(algo, peerSymbol));
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        // Нет архива / 500 за день — пропускаем соседа, не валим всю подгрузку.
        console.warn(`Переливы: нет сделок ${peerSymbol} за ${params.day}`, error);
      }
    }),
  );

  if (params.signal?.aborted) {
    throw new DOMException('AbortError', 'AbortError');
  }

  const currentPatterns = params.currentAlgos.map((algo) =>
    toReplayTransferTwapPattern(algo, params.symbol),
  );
  const byKey = buildTwapTransferMap([...currentPatterns, ...peerPatterns]);
  let pairedKeys = 0;
  for (const key of byKey.keys()) {
    if (key.startsWith(`${params.symbol}:`)) pairedKeys += 1;
  }

  return {
    byKey,
    peerPatterns,
    transferCount: pairedKeys,
  };
}
