// @ts-nocheck
import {
  MoexTapeIceTracker,
  moexTapeIceMinVolume,
  usesMoexTapeIceDetection,
  type MoexTapeIceLevel,
} from '../ScalpingMoex/detection/moex-tape-ice-detection';
import type { ReplayTimelineEvent } from './replay-api';
import type { ReplayIceV2Level } from './replay-ice-v2';
import { mapReplayTradeToScalping, replayEventTimeMs } from './replay-map';

export { usesMoexTapeIceDetection as usesReplayTapeIce };

/** Сделка ленты для tape-ice реплея. */
export interface ReplayTapeIceTradeFrame {
  /** Время, ms */
  timeMs: number;
  /** Цена */
  price: number;
  /** Объём */
  qty: number;
  /** Сторона агрессора */
  side: 'buy' | 'sell';
}

/** Движок онлайн tape-ice по playhead (CNYRUB_TOM / CNY-*.** / CNYRUBF). */
export interface ReplayTapeIceRealtimeEngine {
  /** Сделки ASC */
  trades: ReplayTapeIceTradeFrame[];
  /** Индекс следующей сделки */
  nextIdx: number;
  /** Последний playhead, ms */
  lastPlayheadMs: number;
  /** Трекер ленты */
  tracker: MoexTapeIceTracker;
  /** Тикер */
  symbol: string;
}

/**
 * Собирает сделки из timeline ASC.
 */
export function collectReplayTapeIceTrades(
  events: readonly ReplayTimelineEvent[],
): ReplayTapeIceTradeFrame[] {
  const out: ReplayTapeIceTradeFrame[] = [];
  for (const event of events) {
    if (!(event.kind === 'trade' || event.trade) || !event.trade) continue;
    const timeMs = replayEventTimeMs(event);
    if (!(timeMs > 0)) continue;
    const mapped = mapReplayTradeToScalping(event.trade, timeMs);
    if (!(mapped.price > 0) || !(mapped.qty > 0)) continue;
    out.push({
      timeMs: mapped.timeMs,
      price: mapped.price,
      qty: mapped.qty,
      side: mapped.side,
    });
  }
  out.sort((a, b) => a.timeMs - b.timeMs);
  return out;
}

/**
 * MoexTapeIceLevel → ReplayIceV2Level (график / панель / стакан).
 */
export function mapMoexTapeIceLevelToReplayIceV2(
  level: MoexTapeIceLevel,
  symbol: string,
): ReplayIceV2Level {
  return {
    symbol,
    side: level.side,
    price: level.price,
    volume: level.volume,
    appearedAtMs: level.appearedAtMs,
    updatedAtMs: level.updatedAtMs,
    active: level.active,
    finishedAtMs: level.finishedAtMs ?? null,
  };
}

/**
 * Создаёт движок tape-ice по загруженным событиям дня.
 * minVolume — порог детекта (floor тикера); UI-фильтр «от N» применяется снаружи по volume.
 */
export function createReplayTapeIceRealtimeEngine(
  events: readonly ReplayTimelineEvent[],
  symbol: string,
  minVolume: number = moexTapeIceMinVolume(symbol),
): ReplayTapeIceRealtimeEngine {
  return {
    trades: collectReplayTapeIceTrades(events),
    nextIdx: 0,
    lastPlayheadMs: Number.NEGATIVE_INFINITY,
    tracker: new MoexTapeIceTracker(minVolume),
    symbol,
  };
}

/**
 * Сбрасывает трекер (seek назад).
 */
export function resetReplayTapeIceRealtimeEngine(engine: ReplayTapeIceRealtimeEngine): void {
  engine.nextIdx = 0;
  engine.lastPlayheadMs = Number.NEGATIVE_INFINITY;
  engine.tracker.reset();
}

/**
 * Прогоняет сделки до playhead.
 * @returns dayLevels на момент playhead.
 */
export function advanceReplayTapeIce(
  engine: ReplayTapeIceRealtimeEngine,
  playheadMs: number,
): ReplayIceV2Level[] {
  if (!(playheadMs > 0)) {
    resetReplayTapeIceRealtimeEngine(engine);
    return [];
  }
  if (playheadMs < engine.lastPlayheadMs) {
    resetReplayTapeIceRealtimeEngine(engine);
  }
  while (engine.nextIdx < engine.trades.length) {
    const trade = engine.trades[engine.nextIdx]!;
    if (trade.timeMs > playheadMs) break;
    engine.tracker.onTrade({
      time: trade.timeMs,
      price: trade.price,
      volume: trade.qty,
      side: trade.side,
    });
    engine.nextIdx += 1;
  }
  engine.lastPlayheadMs = playheadMs;
  return engine.tracker
    .getDayLevels()
    .map((level) => mapMoexTapeIceLevelToReplayIceV2(level, engine.symbol));
}
