// @ts-nocheck
import type { ReplayTimelineEvent } from './replay-api';
import { replayEventTimeMs } from './replay-map';

/** Непрерывный участок с данными на таймлайне. */
export interface ReplayCoverageSegment {
  /** Начало, ms */
  fromMs: number;
  /** Конец, ms */
  toMs: number;
}

/**
 * Границы календарного дня YYYY-MM-DD в локальной TZ: [00:00, следующий 00:00).
 */
export function dayBoundsLocal(day: string): { fromMs: number; toMs: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const dayNum = Number(match[3]);
  const fromMs = new Date(year, month - 1, dayNum, 0, 0, 0, 0).getTime();
  const toMs = new Date(year, month - 1, dayNum + 1, 0, 0, 0, 0).getTime();
  if (!(toMs > fromMs)) return null;
  return { fromMs, toMs };
}

/**
 * Парсит YYYY-MM-DD в локальную Date (полночь).
 */
export function parseReplayDayString(day: string): Date | undefined {
  const bounds = dayBoundsLocal(day);
  if (!bounds) return undefined;
  return new Date(bounds.fromMs);
}

/**
 * Форматирует локальную Date в YYYY-MM-DD.
 */
export function formatReplayDayString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const dayNum = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${dayNum}`;
}

/**
 * Валидный ISO из API (отсекает zero-time Go `0001-01-01…`).
 */
export function isValidReplayTimeIso(iso?: string): boolean {
  if (!iso || typeof iso !== 'string') return false;
  if (iso.startsWith('0001-')) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0;
}

/**
 * Окно загрузки: min/max из availability (UTC), иначе календарный локальный день.
 * Паддинг слева — чтобы initialOrderbook ≤ from нашёлся рядом.
 */
export function resolveReplayLoadWindow(params: {
  /** YYYY-MM-DD */
  day: string;
  /** ISO min из availability */
  minTime?: string;
  /** ISO max из availability */
  maxTime?: string;
  /** Паддинг до min, мс */
  padBeforeMs?: number;
}): { fromMs: number; toMs: number; timelineFromMs: number; timelineToMs: number } | null {
  const cal = dayBoundsLocal(params.day);
  const minMs = isValidReplayTimeIso(params.minTime) ? Date.parse(params.minTime as string) : NaN;
  const maxMs = isValidReplayTimeIso(params.maxTime) ? Date.parse(params.maxTime as string) : NaN;
  const hasMeta = Number.isFinite(minMs) && Number.isFinite(maxMs) && maxMs >= minMs;
  if (!hasMeta && !cal) return null;

  const timelineFromMs = hasMeta ? (minMs as number) : (cal as { fromMs: number }).fromMs;
  const timelineToMs = hasMeta ? (maxMs as number) + 1000 : (cal as { toMs: number }).toMs;
  const pad = params.padBeforeMs ?? 60_000;
  const fromMs = Math.max(0, timelineFromMs - pad);
  const toMs = timelineToMs;
  if (!(toMs > fromMs)) return null;
  return { fromMs, toMs, timelineFromMs, timelineToMs };
}

/**
 * Склеивает события в сегменты покрытия (дыры > mergeGapMs разрывают сегмент).
 */
export function buildReplayCoverageSegments(
  events: readonly ReplayTimelineEvent[],
  mergeGapMs: number = 60_000,
): ReplayCoverageSegment[] {
  const times = events
    .map((event) => replayEventTimeMs(event))
    .filter((ms) => Number.isFinite(ms) && ms > 0)
    .sort((a, b) => a - b);
  if (times.length === 0) return [];

  const segments: ReplayCoverageSegment[] = [];
  let fromMs = times[0];
  let toMs = times[0];
  for (let i = 1; i < times.length; i += 1) {
    const t = times[i];
    if (t - toMs <= mergeGapMs) {
      toMs = t;
      continue;
    }
    segments.push({ fromMs, toMs });
    fromMs = t;
    toMs = t;
  }
  segments.push({ fromMs, toMs });
  return segments;
}

/**
 * Ближайшее время с данными к playhead (для snap при клике в дыру).
 */
export function snapToCoverage(
  ms: number,
  segments: readonly ReplayCoverageSegment[],
): number {
  if (!segments.length || !Number.isFinite(ms)) return ms;
  for (const seg of segments) {
    if (ms >= seg.fromMs && ms <= seg.toMs) return ms;
  }
  let best = segments[0].fromMs;
  let bestDist = Math.abs(ms - best);
  for (const seg of segments) {
    const candidates = [seg.fromMs, seg.toMs];
    for (const c of candidates) {
      const dist = Math.abs(ms - c);
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
  }
  return best;
}

/**
 * Есть ли покрытие в точке ms (с допуском).
 */
export function isMsInCoverage(
  ms: number,
  segments: readonly ReplayCoverageSegment[],
  slackMs: number = 0,
): boolean {
  if (!Number.isFinite(ms) || !segments.length) return false;
  for (const seg of segments) {
    if (ms >= seg.fromMs - slackMs && ms <= seg.toMs + slackMs) return true;
  }
  return false;
}

/**
 * Незагруженные интервалы внутри [dayFromMs, dayToMs] относительно coverage.
 */
export function findUnloadedGaps(
  dayFromMs: number,
  dayToMs: number,
  loaded: readonly ReplayCoverageSegment[],
): ReplayCoverageSegment[] {
  if (!(dayToMs > dayFromMs)) return [];
  const sorted = [...loaded]
    .filter((seg) => seg.toMs > seg.fromMs)
    .sort((a, b) => a.fromMs - b.fromMs);
  const gaps: ReplayCoverageSegment[] = [];
  let cursor = dayFromMs;
  for (const seg of sorted) {
    const from = Math.max(seg.fromMs, dayFromMs);
    const to = Math.min(seg.toMs, dayToMs);
    if (!(to > from)) continue;
    if (from > cursor) {
      gaps.push({ fromMs: cursor, toMs: from });
    }
    cursor = Math.max(cursor, to);
  }
  if (cursor < dayToMs) {
    gaps.push({ fromMs: cursor, toMs: dayToMs });
  }
  return gaps;
}

/**
 * Склеивает загруженные диапазоны (перекрытия / касания).
 */
export function mergeLoadedRanges(
  ranges: readonly ReplayCoverageSegment[],
  next: ReplayCoverageSegment,
): ReplayCoverageSegment[] {
  if (!(next.toMs > next.fromMs)) return ranges.map((seg) => ({ ...seg }));
  const all = [...ranges, next]
    .filter((seg) => seg.toMs > seg.fromMs)
    .sort((a, b) => a.fromMs - b.fromMs);
  if (!all.length) return [];
  const out: ReplayCoverageSegment[] = [{ fromMs: all[0].fromMs, toMs: all[0].toMs }];
  for (let i = 1; i < all.length; i += 1) {
    const cur = all[i];
    const last = out[out.length - 1];
    if (cur.fromMs <= last.toMs) {
      last.toMs = Math.max(last.toMs, cur.toMs);
    } else {
      out.push({ fromMs: cur.fromMs, toMs: cur.toMs });
    }
  }
  return out;
}

/**
 * Вырезает hole из loaded-диапазонов (чтобы gap finder снова догрузил стаканы).
 */
export function subtractLoadedRange(
  ranges: readonly ReplayCoverageSegment[],
  hole: ReplayCoverageSegment,
): ReplayCoverageSegment[] {
  if (!(hole.toMs > hole.fromMs) || !ranges.length) {
    return ranges.map((seg) => ({ ...seg }));
  }
  const out: ReplayCoverageSegment[] = [];
  for (const seg of ranges) {
    if (!(seg.toMs > seg.fromMs)) continue;
    if (hole.toMs <= seg.fromMs || hole.fromMs >= seg.toMs) {
      out.push({ fromMs: seg.fromMs, toMs: seg.toMs });
      continue;
    }
    if (hole.fromMs > seg.fromMs) {
      out.push({ fromMs: seg.fromMs, toMs: Math.min(seg.toMs, hole.fromMs) });
    }
    if (hole.toMs < seg.toMs) {
      out.push({ fromMs: Math.max(seg.fromMs, hole.toMs), toMs: seg.toMs });
    }
  }
  return out.filter((seg) => seg.toMs > seg.fromMs);
}

/**
 * Обрезает окно до maxWindowMs (ASC от from).
 */
function clampLoadWindow(
  window: ReplayCoverageSegment,
  maxWindowMs: number,
): ReplayCoverageSegment {
  if (!(maxWindowMs > 0) || window.toMs - window.fromMs <= maxWindowMs) {
    return { ...window };
  }
  return { fromMs: window.fromMs, toMs: window.fromMs + maxWindowMs };
}

/**
 * Выбирает следующий gap для догрузки: приоритет вокруг priorityMs, иначе самый левый.
 * Окно вокруг клика режется до gap (pad слева для seed-стакана) и до maxWindowMs.
 */
export function pickNextLoadWindow(params: {
  /** Дыры */
  gaps: readonly ReplayCoverageSegment[];
  /** Приоритетная точка (клик), ms */
  priorityMs: number | null;
  /** Паддинг до priorityMs */
  padBeforeMs?: number;
  /** Макс. длина чанка загрузки */
  maxWindowMs?: number;
}): ReplayCoverageSegment | null {
  const { gaps, priorityMs } = params;
  if (!gaps.length) return null;
  const pad = params.padBeforeMs ?? 60_000;
  const maxWindowMs = params.maxWindowMs ?? 10 * 60 * 1000;

  if (priorityMs == null || !Number.isFinite(priorityMs)) {
    return clampLoadWindow({ ...gaps[0] }, maxWindowMs);
  }

  const containing = gaps.find((gap) => priorityMs >= gap.fromMs && priorityMs <= gap.toMs);
  if (containing) {
    const fromMs = Math.max(containing.fromMs, priorityMs - pad);
    return clampLoadWindow({ fromMs, toMs: containing.toMs }, maxWindowMs);
  }

  let best = gaps[0];
  let bestDist = Math.min(
    Math.abs(priorityMs - best.fromMs),
    Math.abs(priorityMs - best.toMs),
  );
  for (let i = 1; i < gaps.length; i += 1) {
    const gap = gaps[i];
    const dist = Math.min(Math.abs(priorityMs - gap.fromMs), Math.abs(priorityMs - gap.toMs));
    if (dist < bestDist) {
      best = gap;
      bestDist = dist;
    }
  }
  return clampLoadWindow({ ...best }, maxWindowMs);
}

/**
 * Прогресс ASC-загрузки окна при abort.
 *
 * Важно: trades и orderbooks грузятся параллельно и trades обычно быстрее.
 * Нельзя помечать диапазон по max(любому событию) — иначе «загружено до 14:30»
 * по сделкам, а стаканы так и не догрузятся (дырка навсегда).
 * Берём min(последняя сделка, последний стакан) в окне.
 */
export function partialLoadedExtent(
  window: ReplayCoverageSegment,
  events: readonly ReplayTimelineEvent[],
): ReplayCoverageSegment | null {
  let lastTradeMs = Number.NEGATIVE_INFINITY;
  let lastOrderbookMs = Number.NEGATIVE_INFINITY;
  for (const event of events) {
    const ms = Date.parse(event.t);
    if (!Number.isFinite(ms)) continue;
    if (ms < window.fromMs || ms > window.toMs) continue;
    const isTrade = event.kind === 'trade' || Boolean(event.trade);
    const isOb = event.kind === 'orderbook' || Boolean(event.orderbook);
    if (isTrade && ms > lastTradeMs) lastTradeMs = ms;
    if (isOb && ms > lastOrderbookMs) lastOrderbookMs = ms;
  }
  if (!(lastTradeMs >= window.fromMs) || !(lastOrderbookMs >= window.fromMs)) {
    return null;
  }
  const maxMs = Math.min(lastTradeMs, lastOrderbookMs);
  return { fromMs: window.fromMs, toMs: Math.min(window.toMs, maxMs + 1) };
}
