// @ts-nocheck
/** Минимальная ширина видимого окна таймлайна (мс). */
export const REPLAY_TIMELINE_MIN_VIEW_MS = 30_000;

/** Макс. коэффициент зума за один тик колеса. */
const ZOOM_STEP = 1.2;

/**
 * Зажимает окно просмотра внутри дня и не уже minSpanMs.
 */
export function clampReplayTimelineView(
  fromMs: number,
  toMs: number,
  dayFromMs: number,
  dayToMs: number,
  minSpanMs: number = REPLAY_TIMELINE_MIN_VIEW_MS,
): { fromMs: number; toMs: number } {
  const daySpan = dayToMs - dayFromMs;
  if (!(daySpan > 0)) {
    return { fromMs: dayFromMs, toMs: dayToMs };
  }
  const minSpan = Math.min(Math.max(minSpanMs, 1), daySpan);
  let span = Math.max(toMs - fromMs, minSpan);
  span = Math.min(span, daySpan);
  let from = fromMs;
  if (!Number.isFinite(from)) from = dayFromMs;
  if (from + span > dayToMs) from = dayToMs - span;
  if (from < dayFromMs) from = dayFromMs;
  return { fromMs: from, toMs: from + span };
}

/**
 * Зум окна вокруг якоря (время под курсором).
 * factor &lt; 1 — приблизить, &gt; 1 — отдалить.
 */
export function zoomReplayTimelineView(params: {
  /** Текущее начало окна */
  viewFromMs: number;
  /** Текущий конец окна */
  viewToMs: number;
  /** Начало дня */
  dayFromMs: number;
  /** Конец дня */
  dayToMs: number;
  /** Якорь зума (мс) */
  anchorMs: number;
  /** Множитель ширины окна */
  factor: number;
  /** Мин. ширина окна */
  minSpanMs?: number;
}): { fromMs: number; toMs: number } {
  const { viewFromMs, viewToMs, dayFromMs, dayToMs, anchorMs, factor } = params;
  const minSpanMs = params.minSpanMs ?? REPLAY_TIMELINE_MIN_VIEW_MS;
  const span = viewToMs - viewFromMs;
  if (!(span > 0) || !(factor > 0)) {
    return clampReplayTimelineView(viewFromMs, viewToMs, dayFromMs, dayToMs, minSpanMs);
  }
  const safeFactor = Math.min(Math.max(factor, 1 / (ZOOM_STEP * ZOOM_STEP)), ZOOM_STEP * ZOOM_STEP);
  const nextSpan = span * safeFactor;
  const ratio =
    span > 0 ? Math.min(1, Math.max(0, (anchorMs - viewFromMs) / span)) : 0.5;
  const nextFrom = anchorMs - nextSpan * ratio;
  return clampReplayTimelineView(nextFrom, nextFrom + nextSpan, dayFromMs, dayToMs, minSpanMs);
}

/**
 * Сдвиг окна на deltaMs (положительный — вправо по времени).
 */
export function panReplayTimelineView(
  viewFromMs: number,
  viewToMs: number,
  dayFromMs: number,
  dayToMs: number,
  deltaMs: number,
  minSpanMs: number = REPLAY_TIMELINE_MIN_VIEW_MS,
): { fromMs: number; toMs: number } {
  return clampReplayTimelineView(
    viewFromMs + deltaMs,
    viewToMs + deltaMs,
    dayFromMs,
    dayToMs,
    minSpanMs,
  );
}

/**
 * Сдвигает окно так, чтобы playhead был внутри с запасом (доля от ширины).
 */
export function followReplayTimelinePlayhead(
  viewFromMs: number,
  viewToMs: number,
  dayFromMs: number,
  dayToMs: number,
  playheadMs: number,
  marginRatio: number = 0.12,
  minSpanMs: number = REPLAY_TIMELINE_MIN_VIEW_MS,
): { fromMs: number; toMs: number } {
  const span = viewToMs - viewFromMs;
  if (!(span > 0) || !Number.isFinite(playheadMs)) {
    return clampReplayTimelineView(viewFromMs, viewToMs, dayFromMs, dayToMs, minSpanMs);
  }
  const margin = span * Math.min(Math.max(marginRatio, 0), 0.45);
  if (playheadMs >= viewFromMs + margin && playheadMs <= viewToMs - margin) {
    return { fromMs: viewFromMs, toMs: viewToMs };
  }
  let nextFrom = viewFromMs;
  if (playheadMs < viewFromMs + margin) {
    nextFrom = playheadMs - margin;
  } else if (playheadMs > viewToMs - margin) {
    nextFrom = playheadMs + margin - span;
  }
  return clampReplayTimelineView(nextFrom, nextFrom + span, dayFromMs, dayToMs, minSpanMs);
}

/**
 * factor зума по направлению колеса (deltaY &gt; 0 — отдалить).
 */
export function replayTimelineZoomFactorFromWheel(deltaY: number): number {
  if (!(deltaY !== 0)) return 1;
  return deltaY > 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
}

/** Шаг отсечек на шкале реплея. */
export const REPLAY_TIMELINE_MARK_STEP_MS = 30 * 60 * 1000;

/** Отсечка на шкале (локальное время). */
export interface ReplayTimelineMark {
  /** Unix ms */
  ms: number;
  /** Подпись HH:mm */
  label: string;
  /** Показывать текст (при широком окне — только :00). */
  showLabel: boolean;
}

/**
 * Округляет вниз до :00 или :30 локального времени.
 */
export function floorToLocalHalfHourMs(ms: number): number {
  const d = new Date(ms);
  d.setSeconds(0, 0);
  d.setMilliseconds(0);
  d.setMinutes(d.getMinutes() < 30 ? 0 : 30);
  return d.getTime();
}

/**
 * Ближайшая получасная отсечка ≥ ms (локальное время).
 */
export function ceilToLocalHalfHourMs(ms: number): number {
  const floor = floorToLocalHalfHourMs(ms);
  if (floor === ms) return floor;
  return floor + REPLAY_TIMELINE_MARK_STEP_MS;
}

/**
 * Отсечки каждые 30 мин внутри [fromMs, toMs] (локальная таймзона).
 * При окне шире 6ч подписи только на целых часах (тики всё равно каждые 30м).
 */
export function buildReplayTimelineHalfHourMarks(fromMs: number, toMs: number): ReplayTimelineMark[] {
  if (!(toMs > fromMs) || !Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
    return [];
  }
  const labelAll = toMs - fromMs <= 6 * 3600_000;
  const out: ReplayTimelineMark[] = [];
  let t = ceilToLocalHalfHourMs(fromMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  while (t <= toMs && out.length < 200) {
    const d = new Date(t);
    const minutes = d.getMinutes();
    out.push({
      ms: t,
      label: `${pad(d.getHours())}:${pad(minutes)}`,
      showLabel: labelAll || minutes === 0,
    });
    t += REPLAY_TIMELINE_MARK_STEP_MS;
  }
  return out;
}
