// @ts-nocheck
import { readCssVar } from '../../lib/css-color';
import type { ReplayCoverageSegment } from './replay-coverage';
import { buildReplayTimelineHalfHourMarks, type ReplayTimelineMark } from './replay-timeline-view';

/**
 * Зелёный покрытия стакана — `--success-soft`.
 */
function resolveOrderbookCoverageFill(): string {
  return readCssVar('--success-soft', 'rgba(36, 174, 100, 0.4)');
}

/**
 * Голубой покрытия сделок.
 */
function resolveTradesCoverageFill(): string {
  return 'rgba(56, 189, 248, 0.42)';
}

/** Геометрия слоёв canvas-шкалы. */
export interface ReplayTimelineCanvasLayout {
  /** Ширина */
  width: number;
  /** Высота overview */
  overviewTop: number;
  /** */
  overviewHeight: number;
  /** */
  trackTop: number;
  /** */
  trackHeight: number;
  /** */
  labelsTop: number;
  /** */
  labelsHeight: number;
  /** Полная высота */
  height: number;
  /** Высота одной полосы в overview */
  overviewLaneHeight: number;
  /** Зазор между полосами overview */
  overviewLaneGap: number;
  /** Высота одной полосы на треке */
  trackLaneHeight: number;
  /** Зазор между полосами трека */
  trackLaneGap: number;
  /** Рисовать полосу стакана (false — только сделки) */
  showOrderbookLane: boolean;
}

/** Параметры отрисовки. */
export interface ReplayTimelineCanvasPaintParams {
  /** Layout */
  layout: ReplayTimelineCanvasLayout;
  /** Начало дня */
  dayFromMs: number;
  /** Конец дня */
  dayToMs: number;
  /** Окно */
  viewFromMs: number;
  /** */
  viewToMs: number;
  /** Покрытие сделок */
  tradesCoverage: readonly ReplayCoverageSegment[];
  /** Покрытие стаканов */
  orderbooksCoverage: readonly ReplayCoverageSegment[];
  /** Playhead */
  playheadMs: number;
  /**
   * Левая граница уже загруженных сделок (догрузка справа налево).
   * null — догрузка сделок завершена / нет.
   */
  tradesLoadingFromMs: number | null;
  /** Правая граница уже загруженных сделок */
  tradesLoadingToMs?: number | null;
  /**
   * Левая граница зоны штриховки стакана.
   * null — нет активной догрузки.
   */
  orderbooksLoadingFromMs: number | null;
  /** Правая граница зоны штриховки стакана */
  orderbooksLoadingToMs?: number | null;
  /**
   * remainder — штрих снаружи [from,to] (прогресс ASC дня);
   * window — штрих внутри [from,to] (YouTube-prefetch куска).
   */
  orderbooksLoadingStyle?: 'remainder' | 'window';
  /** Disabled */
  disabled: boolean;
  /** Фаза анимации штриховки 0..1 */
  stripePhase: number;
}

export const REPLAY_TIMELINE_OVERVIEW_LANE_H = 6;
export const REPLAY_TIMELINE_OVERVIEW_LANE_GAP = 2;
export const REPLAY_TIMELINE_OVERVIEW_H =
  REPLAY_TIMELINE_OVERVIEW_LANE_H * 2 + REPLAY_TIMELINE_OVERVIEW_LANE_GAP;
export const REPLAY_TIMELINE_GAP = 6;
export const REPLAY_TIMELINE_TRACK_LANE_H = 16;
export const REPLAY_TIMELINE_TRACK_LANE_GAP = 4;
export const REPLAY_TIMELINE_TRACK_H =
  REPLAY_TIMELINE_TRACK_LANE_H * 2 + REPLAY_TIMELINE_TRACK_LANE_GAP;
export const REPLAY_TIMELINE_LABELS_H = 16;

export interface ResolveReplayTimelineCanvasLayoutOpts {
  /** Две полосы (сделки + стакан). false — только сделки */
  showOrderbookLane?: boolean;
}

/**
 * Считает layout по ширине контейнера.
 */
export function resolveReplayTimelineCanvasLayout(
  width: number,
  opts: ResolveReplayTimelineCanvasLayoutOpts = {},
): ReplayTimelineCanvasLayout {
  const showOrderbookLane = opts.showOrderbookLane !== false;
  const overviewTop = 0;
  const overviewHeight = showOrderbookLane
    ? REPLAY_TIMELINE_OVERVIEW_H
    : REPLAY_TIMELINE_OVERVIEW_LANE_H;
  const trackTop = overviewHeight + REPLAY_TIMELINE_GAP;
  const trackHeight = showOrderbookLane ? REPLAY_TIMELINE_TRACK_H : REPLAY_TIMELINE_TRACK_LANE_H;
  const labelsTop = trackTop + trackHeight + 2;
  const labelsHeight = REPLAY_TIMELINE_LABELS_H;
  return {
    width: Math.max(1, width),
    overviewTop,
    overviewHeight,
    trackTop,
    trackHeight,
    labelsTop,
    labelsHeight,
    height: labelsTop + labelsHeight,
    overviewLaneHeight: REPLAY_TIMELINE_OVERVIEW_LANE_H,
    overviewLaneGap: showOrderbookLane ? REPLAY_TIMELINE_OVERVIEW_LANE_GAP : 0,
    trackLaneHeight: REPLAY_TIMELINE_TRACK_LANE_H,
    trackLaneGap: showOrderbookLane ? REPLAY_TIMELINE_TRACK_LANE_GAP : 0,
    showOrderbookLane,
  };
}

/**
 * Какая зона под Y (overview / track+labels / none).
 */
export function hitReplayTimelineZone(
  layout: ReplayTimelineCanvasLayout,
  y: number,
): 'overview' | 'track' | null {
  if (y >= layout.overviewTop && y < layout.overviewTop + layout.overviewHeight + 2) {
    return 'overview';
  }
  if (y >= layout.trackTop && y <= layout.labelsTop + layout.labelsHeight) {
    return 'track';
  }
  return null;
}

/**
 * Ближайшая получасная отсечка под X на основном треке (hit ~8px).
 */
export function hitReplayTimelineMark(
  marks: readonly (ReplayTimelineMark & { x: number })[],
  x: number,
  hitPx: number = 8,
): number | null {
  let best: number | null = null;
  let bestDist = hitPx;
  for (const mark of marks) {
    const dist = Math.abs(mark.x - x);
    if (dist <= bestDist) {
      bestDist = dist;
      best = mark.ms;
    }
  }
  return best;
}

function msToX(ms: number, fromMs: number, span: number, width: number): number {
  if (!(span > 0)) return 0;
  return ((ms - fromMs) / span) * width;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.fill();
}

function drawStripes(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  phase: number,
): void {
  if (!(w > 0) || !(h > 0)) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = 'rgba(245, 158, 11, 0.18)';
  ctx.fillRect(x, y, w, h);
  const step = 8;
  // Движение штрихов справа налево (догрузка ←).
  const shift = -((phase % 1) * step * 2);
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
  ctx.lineWidth = 3;
  for (let i = -h - step; i < w + h + step; i += step) {
    const xx = x + i + shift;
    ctx.beginPath();
    ctx.moveTo(xx, y);
    ctx.lineTo(xx + h, y + h);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Штрихует ещё не загруженные участки: слева от loadedFrom и справа от loadedTo.
 */
function drawLoadingGaps(
  ctx: CanvasRenderingContext2D,
  params: {
    /** Начало оси */
    axisFromMs: number;
    /** Конец оси */
    axisToMs: number;
    /** Ширина px */
    width: number;
    /** Y */
    y: number;
    /** Высота */
    h: number;
    /** Левая граница загруженного */
    loadingFromMs: number;
    /** Правая граница загруженного */
    loadingToMs: number;
    /** Фаза анимации */
    stripePhase: number;
  },
): void {
  const { axisFromMs, axisToMs, width, y, h, loadingFromMs, loadingToMs, stripePhase } = params;
  const span = axisToMs - axisFromMs;
  if (!(span > 0) || !(width > 0)) return;

  const loadedLeft = Math.min(loadingFromMs, loadingToMs);
  const loadedRight = Math.max(loadingFromMs, loadingToMs);

  if (loadedLeft > axisFromMs) {
    const left = clamp01((axisFromMs - axisFromMs) / span) * width;
    const right = clamp01((loadedLeft - axisFromMs) / span) * width;
    if (right > left) drawStripes(ctx, left, y, right - left, h, stripePhase);
  }
  if (loadedRight < axisToMs) {
    const left = clamp01((loadedRight - axisFromMs) / span) * width;
    const right = clamp01((axisToMs - axisFromMs) / span) * width;
    if (right > left) drawStripes(ctx, left, y, right - left, h, stripePhase);
  }
}

function drawCoverageBand(
  ctx: CanvasRenderingContext2D,
  coverage: readonly ReplayCoverageSegment[],
  fromMs: number,
  span: number,
  width: number,
  y: number,
  h: number,
  color: string,
): void {
  if (!(span > 0) || !(width > 0)) return;
  ctx.fillStyle = color;
  for (const seg of coverage) {
    const left = clamp01((seg.fromMs - fromMs) / span);
    const right = clamp01((seg.toMs - fromMs) / span);
    if (right <= left) continue;
    const x = left * width;
    const w = Math.max((right - left) * width, 1);
    ctx.fillRect(x, y, w, h);
  }
}

function drawLaneLoading(
  ctx: CanvasRenderingContext2D,
  params: {
    axisFromMs: number;
    axisToMs: number;
    width: number;
    y: number;
    h: number;
    loadingFromMs: number | null;
    loadingToMs: number | null;
    dayToMs: number;
    stripePhase: number;
    /** remainder = снаружи диапазона; window = внутри */
    style?: 'remainder' | 'window';
  },
): void {
  const { loadingFromMs, loadingToMs, dayToMs, style = 'remainder' } = params;
  if (loadingFromMs == null || !(params.axisToMs > params.axisFromMs)) return;
  const loadedTo = loadingToMs != null ? loadingToMs : dayToMs;
  if (style === 'window') {
    const span = params.axisToMs - params.axisFromMs;
    if (!(span > 0)) return;
    const left = clamp01((Math.min(loadingFromMs, loadedTo) - params.axisFromMs) / span) * params.width;
    const right = clamp01((Math.max(loadingFromMs, loadedTo) - params.axisFromMs) / span) * params.width;
    if (right > left) {
      drawStripes(ctx, left, params.y, right - left, params.h, params.stripePhase);
    }
    return;
  }
  drawLoadingGaps(ctx, {
    axisFromMs: params.axisFromMs,
    axisToMs: params.axisToMs,
    width: params.width,
    y: params.y,
    h: params.h,
    loadingFromMs,
    loadingToMs: loadedTo,
    stripePhase: params.stripePhase,
  });
}

/**
 * Рисует overview + трек (две полосы: сделки / стакан) + подписи отсечек.
 */
export function paintReplayTimelineCanvas(
  ctx: CanvasRenderingContext2D,
  params: ReplayTimelineCanvasPaintParams,
): void {
  const {
    layout,
    dayFromMs,
    dayToMs,
    viewFromMs,
    viewToMs,
    tradesCoverage,
    orderbooksCoverage,
    playheadMs,
    tradesLoadingFromMs,
    tradesLoadingToMs = null,
    orderbooksLoadingFromMs,
    orderbooksLoadingToMs = null,
    orderbooksLoadingStyle = 'window',
    disabled,
    stripePhase,
  } = params;
  const { width } = layout;
  const daySpan = dayToMs - dayFromMs;
  const viewSpan = viewToMs - viewFromMs;
  const alpha = disabled ? 0.45 : 1;

  ctx.clearRect(0, 0, layout.width, layout.height);
  ctx.globalAlpha = alpha;

  const tradesFill = resolveTradesCoverageFill();
  const obFill = resolveOrderbookCoverageFill();
  const showOb = layout.showOrderbookLane;

  // --- overview: верх — сделки, низ — стакан (опционально) ---
  const oy = layout.overviewTop;
  const oh = layout.overviewHeight;
  const oLane = layout.overviewLaneHeight;
  const oGap = layout.overviewLaneGap;
  ctx.fillStyle = 'rgba(127, 127, 127, 0.15)';
  fillRoundRect(ctx, 0, oy, width, oh, 2);
  const oTradesY = oy;
  const oObY = oy + oLane + oGap;
  drawCoverageBand(ctx, tradesCoverage, dayFromMs, daySpan, width, oTradesY, oLane, tradesFill);
  if (showOb) {
    drawCoverageBand(ctx, orderbooksCoverage, dayFromMs, daySpan, width, oObY, oLane, obFill);
  }
  drawLaneLoading(ctx, {
    axisFromMs: dayFromMs,
    axisToMs: dayToMs,
    width,
    y: oTradesY,
    h: oLane,
    loadingFromMs: tradesLoadingFromMs,
    loadingToMs: tradesLoadingToMs,
    dayToMs,
    stripePhase,
    style: 'remainder',
  });
  if (showOb) {
    drawLaneLoading(ctx, {
      axisFromMs: dayFromMs,
      axisToMs: dayToMs,
      width,
      y: oObY,
      h: oLane,
      loadingFromMs: orderbooksLoadingFromMs,
      loadingToMs: orderbooksLoadingToMs,
      dayToMs,
      stripePhase,
      style: orderbooksLoadingStyle,
    });
  }
  if (daySpan > 0) {
    const winLeft = clamp01((viewFromMs - dayFromMs) / daySpan) * width;
    const winRight = clamp01((viewToMs - dayFromMs) / daySpan) * width;
    const winW = Math.max(winRight - winLeft, 2);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.lineWidth = 1;
    ctx.fillRect(winLeft, oy, winW, oh);
    ctx.strokeRect(winLeft + 0.5, oy + 0.5, winW - 1, oh - 1);
    if (playheadMs > 0) {
      const px = clamp01((playheadMs - dayFromMs) / daySpan) * width;
      ctx.fillStyle = 'rgb(56, 189, 248)';
      ctx.fillRect(px - 0.5, oy, 1, oh);
    }
  }

  // --- track: верх — сделки, низ — стакан (опционально) ---
  const ty = layout.trackTop;
  const th = layout.trackHeight;
  const tLane = layout.trackLaneHeight;
  const tGap = layout.trackLaneGap;
  ctx.fillStyle = 'rgba(127, 127, 127, 0.15)';
  fillRoundRect(ctx, 0, ty, width, th, 4);
  const tTradesY = ty;
  const tObY = ty + tLane + tGap;
  drawCoverageBand(ctx, tradesCoverage, viewFromMs, viewSpan, width, tTradesY, tLane, tradesFill);
  if (showOb) {
    drawCoverageBand(ctx, orderbooksCoverage, viewFromMs, viewSpan, width, tObY, tLane, obFill);
  }
  drawLaneLoading(ctx, {
    axisFromMs: viewFromMs,
    axisToMs: viewToMs,
    width,
    y: tTradesY,
    h: tLane,
    loadingFromMs: tradesLoadingFromMs,
    loadingToMs: tradesLoadingToMs,
    dayToMs,
    stripePhase,
    style: 'remainder',
  });
  if (showOb) {
    drawLaneLoading(ctx, {
      axisFromMs: viewFromMs,
      axisToMs: viewToMs,
      width,
      y: tObY,
      h: tLane,
      loadingFromMs: orderbooksLoadingFromMs,
      loadingToMs: orderbooksLoadingToMs,
      dayToMs,
      stripePhase,
      style: orderbooksLoadingStyle,
    });
  }

  // Подписи полос слева (не кликабельны).
  ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(127, 127, 127, 0.9)';
  ctx.fillText('tr', 3, tTradesY + tLane / 2);
  if (showOb) {
    ctx.fillText('ob', 3, tObY + tLane / 2);
  }

  const marks = buildReplayTimelineHalfHourMarks(viewFromMs, viewToMs).map((mark) => ({
    ...mark,
    x: msToX(mark.ms, viewFromMs, viewSpan, width),
  }));
  ctx.strokeStyle = 'rgba(127, 127, 127, 0.45)';
  ctx.lineWidth = 1;
  for (const mark of marks) {
    ctx.beginPath();
    ctx.moveTo(mark.x + 0.5, ty);
    ctx.lineTo(mark.x + 0.5, ty + th);
    ctx.stroke();
  }

  if (playheadMs > 0 && viewSpan > 0) {
    const px = clamp01((playheadMs - viewFromMs) / viewSpan) * width;
    ctx.fillStyle = 'rgb(56, 189, 248)';
    ctx.fillRect(px - 1, ty, 2, th);
    ctx.beginPath();
    ctx.arc(px, ty + th / 2, 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgb(14, 165, 233)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgb(125, 211, 252)';
    ctx.stroke();
  }

  // --- labels ---
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(127, 127, 127, 0.95)';
  const ly = layout.labelsTop;
  for (const mark of marks) {
    if (!mark.showLabel) continue;
    ctx.fillText(mark.label, mark.x, ly);
  }

  ctx.globalAlpha = 1;
}

/**
 * Готовит marks с x для hit-test.
 */
export function buildReplayTimelineMarkHits(
  viewFromMs: number,
  viewToMs: number,
  width: number,
): Array<ReplayTimelineMark & { x: number }> {
  const span = viewToMs - viewFromMs;
  return buildReplayTimelineHalfHourMarks(viewFromMs, viewToMs).map((mark) => ({
    ...mark,
    x: msToX(mark.ms, viewFromMs, span, width),
  }));
}
