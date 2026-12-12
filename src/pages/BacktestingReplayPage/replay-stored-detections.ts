// @ts-nocheck
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import type { ReplayStoredDetection } from './replay-api';
import type {
  ReplayAlgoHit,
  ReplayDetectionsResult,
  ReplayDetectionHit,
  ReplayLargeTradeHit,
} from './replay-detections';
import {
  mapReplayIceV2LevelsToHits,
  mapStoredDetectionsToReplayIceV2Levels,
} from './replay-ice-v2';

/**
 * Парсит ISO/ms время детекции.
 */
function parseStoredMs(raw: string | null | undefined): number | null {
  if (raw == null || raw === '') return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/**
 * Meta TWAP из backfill.
 */
interface AlgoMeta {
  intervalMs?: number;
  count?: number;
  active?: boolean;
  lastTime?: number;
}

/**
 * Meta крупной сделки из backfill.
 */
interface LargeMeta {
  minPrice?: number;
  maxPrice?: number;
  count?: number;
}

function parseMeta<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function normalizeAlgoSide(side: string): 'buy' | 'sell' | null {
  const lower = side.trim().toLowerCase();
  if (lower === 'buy' || lower === 'b') return 'buy';
  if (lower === 'sell' || lower === 's') return 'sell';
  return null;
}

/**
 * CH kind=algo → MoexAlgoPattern.
 */
export function mapStoredDetectionToAlgoPattern(row: ReplayStoredDetection): MoexAlgoPattern | null {
  const side = normalizeAlgoSide(row.side);
  const startTime = parseStoredMs(row.appearedAt);
  if (!side || !(row.volume > 0) || startTime == null) return null;
  const meta = parseMeta<AlgoMeta>(row.meta);
  const lastTime =
    typeof meta?.lastTime === 'number' && meta.lastTime > 0
      ? meta.lastTime
      : (parseStoredMs(row.finishedAt ?? null) ?? startTime);
  return {
    volume: row.volume,
    side,
    intervalMs: Math.max(0, meta?.intervalMs ?? 0),
    count: Math.max(1, meta?.count ?? 1),
    startTime,
    lastTime,
    active: Boolean(meta?.active),
  };
}

/**
 * CH kind=largeTrade → ReplayLargeTradeHit.
 */
export function mapStoredDetectionToLargeTrade(row: ReplayStoredDetection): ReplayLargeTradeHit | null {
  const side = normalizeAlgoSide(row.side);
  const timeMs = parseStoredMs(row.appearedAt);
  if (!side || !(row.volume > 0) || timeMs == null) return null;
  const meta = parseMeta<LargeMeta>(row.meta);
  const minPrice =
    typeof meta?.minPrice === 'number' && meta.minPrice > 0 ? meta.minPrice : row.price;
  const maxPrice =
    typeof meta?.maxPrice === 'number' && meta.maxPrice > 0 ? meta.maxPrice : row.price;
  return {
    kind: 'largeTrade',
    timeMs,
    side,
    qty: row.volume,
    minPrice: minPrice > 0 ? minPrice : row.price,
    maxPrice: maxPrice > 0 ? maxPrice : row.price,
    count: Math.max(1, meta?.count ?? 1),
  };
}

/**
 * Собирает ReplayDetectionsResult из строк CH (ice → iceV2, algo, largeTrade).
 */
export function mapStoredDetectionsToReplayResult(
  rows: readonly ReplayStoredDetection[],
  symbol: string,
): ReplayDetectionsResult {
  const iceRows = rows.filter((row) => row.kind === 'ice');
  const iceHits = mapReplayIceV2LevelsToHits(
    mapStoredDetectionsToReplayIceV2Levels(iceRows, symbol),
  );

  const algos: MoexAlgoPattern[] = [];
  for (const row of rows) {
    if (row.kind !== 'algo') continue;
    const pattern = mapStoredDetectionToAlgoPattern(row);
    if (pattern) algos.push(pattern);
  }

  const largeTrades: ReplayLargeTradeHit[] = [];
  for (const row of rows) {
    if (row.kind !== 'largeTrade') continue;
    const hit = mapStoredDetectionToLargeTrade(row);
    if (hit) largeTrades.push(hit);
  }

  const algoHits: ReplayAlgoHit[] = algos.map((pattern) => ({ kind: 'algo', pattern }));
  const items: ReplayDetectionHit[] = [...iceHits, ...algoHits, ...largeTrades];
  items.sort((a, b) => {
    const ta =
      a.kind === 'algo'
        ? a.pattern.startTime
        : a.kind === 'largeTrade'
          ? a.timeMs
          : a.kind === 'iceV2'
            ? a.appearedAtMs
            : 0;
    const tb =
      b.kind === 'algo'
        ? b.pattern.startTime
        : b.kind === 'largeTrade'
          ? b.timeMs
          : b.kind === 'iceV2'
            ? b.appearedAtMs
            : 0;
    return ta - tb;
  });

  return { items, algos };
}

/**
 * Есть ли в CH хотя бы один kind из списка.
 */
export function storedDetectionsHaveKinds(
  rows: readonly ReplayStoredDetection[],
  kinds: readonly string[],
): boolean {
  const set = new Set(kinds);
  return rows.some((row) => set.has(row.kind));
}
