// @ts-nocheck
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Coordinate, ISeriesPrimitive, ISeriesPrimitiveAxisView, IPrimitivePaneRenderer, IPrimitivePaneView, PrimitivePaneViewZOrder, Time } from 'lightweight-charts';
import { PluginBase } from './plugin-base';

/** Горизонтальный уровень (цена). */
export interface UserDrawingLevel {
  /** Id */
  id: string;
  /** Цена */
  price: number;
}

/** Наклонка (два якоря). */
export interface UserDrawingTrendline {
  /** Id */
  id: string;
  /** Время первой точки, sec */
  time1: number;
  /** Цена первой точки */
  price1: number;
  /** Время второй точки, sec */
  time2: number;
  /** Цена второй точки */
  price2: number;
  /**
   * Опциональный луч вправо (unix sec): рисуется p1→p2→ray по цене линии.
   * Нужен, чтобы p2 оставался якорем (касание хая), а не заменялся playhead.
   */
  rayTimeSec?: number;
  /** Цвет линии (иначе цвет примитива) */
  color?: string;
}

/** Прямоугольник (два угла). */
export interface UserDrawingRectangle {
  /** Id */
  id: string;
  /** Время первого угла, sec */
  time1: number;
  /** Цена первого угла */
  price1: number;
  /** Время второго угла, sec */
  time2: number;
  /** Цена второго угла */
  price2: number;
  /** Цвет обводки/заливки (иначе цвет примитива) */
  color?: string;
}

/**
 * Ручка ресайза / переноса прямоугольника.
 * Углы + середины рёбер + body (drag).
 */
export type UserDrawingRectHandle =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'body';

/** Результат hit-test прямоугольника с ручкой. */
export interface UserDrawingRectHit {
  /** Id фигуры */
  id: string;
  /** Ручка / тело */
  handle: UserDrawingRectHandle;
}

/**
 * Ручка линии: якоря (края) или тело (ребро → сдвиг целиком).
 */
export type UserDrawingLineHandle = 'p1' | 'p2' | 'body';

/** Результат hit-test линии с ручкой. */
export interface UserDrawingLineHit {
  /** Id фигуры */
  id: string;
  /** Ручка / тело */
  handle: UserDrawingLineHandle;
  /** Кривая пользователя или авто-наклонка */
  kind: 'curve' | 'trendline';
}

/** Два якоря линии (time/price). */
export interface UserDrawingLineGeometry {
  /** Время p1, sec */
  time1: number;
  /** Цена p1 */
  price1: number;
  /** Время p2, sec */
  time2: number;
  /** Цена p2 */
  price2: number;
}

/**
 * Пользовательская линия (два якоря) — «кривая» в UI: не обязательно горизонталь.
 */
export interface UserDrawingCurve {
  /** Id */
  id: string;
  /** Время первой точки, sec */
  time1: number;
  /** Цена первой точки */
  price1: number;
  /** Время второй точки, sec */
  time2: number;
  /** Цена второй точки */
  price2: number;
  /** Цвет линии (иначе цвет примитива) */
  color?: string;
}

/** Точка якоря в координатах ряда. */
export interface UserDrawingAnchor {
  /** Время, sec */
  time: number;
  /** Цена */
  price: number;
}

/** Превью незавершённого рисунка / наведения уровня. */
export interface UserDrawingPreview {
  /** Режим */
  kind: 'level' | 'trendline' | 'rectangle' | 'curve';
  /** Цена курсора */
  price: number;
  /** Время курсора, sec */
  time?: number;
  /** Первая точка (после первого клика) */
  start?: UserDrawingAnchor;
}

interface LevelRenderItem {
  id: string;
  y: Coordinate;
  /** Центр видимой области по X (ручка / trash) */
  midX: Coordinate;
  hovered: boolean;
}

interface TrendRenderItem {
  id: string;
  /** Левый край отрезка (якорь p1) */
  x1: Coordinate;
  y1: Coordinate;
  /** Правый край (луч или p2), коллинеарен p1–p2 в media */
  x2: Coordinate;
  y2: Coordinate;
  /** Якорь p2 (точка касания хая) */
  ax2: Coordinate;
  ay2: Coordinate;
  hovered: boolean;
  color: string;
}

interface RectRenderItem {
  id: string;
  x1: Coordinate;
  y1: Coordinate;
  x2: Coordinate;
  y2: Coordinate;
  hovered: boolean;
  color: string;
}

interface CurveRenderItem {
  id: string;
  x1: Coordinate;
  y1: Coordinate;
  x2: Coordinate;
  y2: Coordinate;
  hovered: boolean;
  color: string;
}

interface PreviewRenderItem {
  kind: 'level' | 'trendline' | 'rectangle' | 'curve';
  y: Coordinate;
  x?: Coordinate;
  x1?: Coordinate;
  y1?: Coordinate;
  x2?: Coordinate;
  y2?: Coordinate;
}

const HIT_Y_TOLERANCE_MEDIA = 6;
const HIT_LINE_TOLERANCE_MEDIA = 7;
const HIT_RECT_TOLERANCE_MEDIA = 7;
/** Радиус hit-test ручки ресайза (media px) */
const HIT_RECT_HANDLE_MEDIA = 8;
/** Половина размера квадрата ручки при отрисовке (media px) */
const RECT_HANDLE_HALF_MEDIA = 4;

type TimeScaleLike = {
  timeToCoordinate(time: Time): Coordinate | null;
  getVisibleRange(): { from: Time; to: Time } | null;
};

type SeriesLike = {
  priceToCoordinate(price: number): Coordinate | null;
};

/**
 * X по времени: точное попадание в данные, иначе линейная оценка по видимому диапазону.
 */
function resolveTrendTimeCoordinate(
  timeScale: TimeScaleLike,
  timeSec: number,
): Coordinate | null {
  const exact = timeScale.timeToCoordinate(timeSec as Time);
  if (exact != null) return exact;
  const visible = timeScale.getVisibleRange();
  if (!visible) return null;
  const fromSec = visible.from as unknown as number;
  const toSec = visible.to as unknown as number;
  if (!(typeof fromSec === 'number') || !(typeof toSec === 'number') || !(toSec > fromSec)) {
    return null;
  }
  const xFrom = timeScale.timeToCoordinate(visible.from);
  const xTo = timeScale.timeToCoordinate(visible.to);
  if (xFrom == null || xTo == null) return null;
  const ratio = (timeSec - fromSec) / (toSec - fromSec);
  return (xFrom + (xTo - xFrom) * ratio) as Coordinate;
}

/**
 * Прямая через якоря p1–p2 в media, продлённая до ray (если есть).
 * Так линия касается обоих хаёв и выглядит как одна наклонная, без «ступенек» на гэпе.
 */
function buildStraightTrendMedia(
  timeScale: TimeScaleLike,
  series: SeriesLike,
  trend: UserDrawingTrendline,
): TrendRenderItem | null {
  const x1 = resolveTrendTimeCoordinate(timeScale, trend.time1);
  const x2 = resolveTrendTimeCoordinate(timeScale, trend.time2);
  const y1 = series.priceToCoordinate(trend.price1);
  const y2 = series.priceToCoordinate(trend.price2);
  if (x1 == null || x2 == null || y1 == null || y2 == null) return null;

  let xEnd = x2;
  let yEnd = y2;
  if (trend.rayTimeSec != null && trend.rayTimeSec > trend.time2) {
    const xRay = resolveTrendTimeCoordinate(timeScale, trend.rayTimeSec);
    if (xRay != null) {
      const dx = x2 - x1;
      if (Math.abs(dx) > 1e-6) {
        yEnd = (y1 + ((y2 - y1) / dx) * (xRay - x1)) as Coordinate;
        xEnd = xRay;
      }
    }
  }

  return {
    id: trend.id,
    x1,
    y1,
    x2: xEnd,
    y2: yEnd,
    ax2: x2,
    ay2: y2,
    hovered: false,
    color: trend.color || '#ffffff',
  };
}

/**
 * Расстояние от точки до отрезка (media px).
 */
function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Точка внутри прямоугольника (media).
 */
function isInsideRect(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): boolean {
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);
  return px >= left && px <= right && py >= top && py <= bottom;
}

/**
 * Расстояние до рамки прямоугольника (media px); внутри — 0.
 */
function distToRectBorder(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);
  if (isInsideRect(px, py, x1, y1, x2, y2)) {
    return 0;
  }
  const cx = Math.min(Math.max(px, left), right);
  const cy = Math.min(Math.max(py, top), bottom);
  return Math.hypot(px - cx, py - cy);
}

class UserDrawingsPaneRenderer implements IPrimitivePaneRenderer {
  private readonly _levels: readonly LevelRenderItem[];
  private readonly _trends: readonly TrendRenderItem[];
  private readonly _rects: readonly RectRenderItem[];
  private readonly _curves: readonly CurveRenderItem[];
  private readonly _preview: PreviewRenderItem | null;
  private readonly _color: string;
  private readonly _previewColor: string;

  constructor(
    levels: readonly LevelRenderItem[],
    trends: readonly TrendRenderItem[],
    rects: readonly RectRenderItem[],
    curves: readonly CurveRenderItem[],
    preview: PreviewRenderItem | null,
    color: string,
    previewColor: string,
  ) {
    this._levels = levels;
    this._trends = trends;
    this._rects = rects;
    this._curves = curves;
    this._preview = preview;
    this._color = color;
    this._previewColor = previewColor;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useBitmapCoordinateSpace((scope) => {
      const ctx = scope.context;
      const hr = scope.horizontalPixelRatio;
      const vr = scope.verticalPixelRatio;
      const width = scope.bitmapSize.width;
      const strokeScale = Math.min(hr, vr);

      for (const level of this._levels) {
        const y = level.y * vr;
        ctx.strokeStyle = this._color;
        ctx.lineWidth = Math.max(1, (level.hovered ? 2.25 : 1.5) * strokeScale);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
        if (level.hovered) {
          const half = RECT_HANDLE_HALF_MEDIA * Math.min(hr, vr);
          const hx = level.midX * hr;
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = this._color;
          ctx.lineWidth = Math.max(1, 1.25 * strokeScale);
          ctx.fillRect(hx - half, y - half, half * 2, half * 2);
          ctx.strokeRect(hx - half, y - half, half * 2, half * 2);
        }
      }

      for (const trend of this._trends) {
        const x1 = trend.x1 * hr;
        const y1 = trend.y1 * vr;
        const x2 = trend.x2 * hr;
        const y2 = trend.y2 * vr;
        const stroke = trend.color || this._color;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1, (trend.hovered ? 2.25 : 1.5) * strokeScale);
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const r = (trend.hovered ? 3.5 : 2.5) * strokeScale;
        ctx.fillStyle = stroke;
        ctx.beginPath();
        ctx.arc(x1, y1, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(trend.ax2 * hr, trend.ay2 * vr, r, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const rect of this._rects) {
        const left = Math.min(rect.x1, rect.x2) * hr;
        const right = Math.max(rect.x1, rect.x2) * hr;
        const top = Math.min(rect.y1, rect.y2) * vr;
        const bottom = Math.max(rect.y1, rect.y2) * vr;
        const w = Math.max(1, right - left);
        const h = Math.max(1, bottom - top);
        const stroke = rect.color || this._color;
        ctx.fillStyle = colorWithAlpha(stroke, 0.12);
        ctx.fillRect(left, top, w, h);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1, (rect.hovered ? 2.25 : 1.5) * strokeScale);
        ctx.setLineDash([]);
        ctx.strokeRect(left, top, w, h);
        if (rect.hovered) {
          drawRectResizeHandles(ctx, left, top, right, bottom, stroke, strokeScale, hr, vr);
        }
      }

      for (const curve of this._curves) {
        const x1 = curve.x1 * hr;
        const y1 = curve.y1 * vr;
        const x2 = curve.x2 * hr;
        const y2 = curve.y2 * vr;
        const stroke = curve.color || this._color;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1, (curve.hovered ? 2.25 : 1.5) * strokeScale);
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const r = (curve.hovered ? 3.5 : 2.5) * strokeScale;
        ctx.fillStyle = stroke;
        ctx.beginPath();
        ctx.arc(x1, y1, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x2, y2, r, 0, Math.PI * 2);
        ctx.fill();
      }

      const preview = this._preview;
      if (!preview) return;
      ctx.strokeStyle = this._previewColor;
      ctx.lineWidth = Math.max(1, 1.25 * strokeScale);
      ctx.setLineDash([6 * hr, 4 * hr]);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (preview.kind === 'level') {
        const y = preview.y * vr;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      } else if (
        preview.kind === 'trendline' &&
        preview.x1 != null &&
        preview.y1 != null &&
        preview.x != null
      ) {
        ctx.beginPath();
        ctx.moveTo(preview.x1 * hr, preview.y1 * vr);
        ctx.lineTo(preview.x * hr, preview.y * vr);
        ctx.stroke();
      } else if (
        preview.kind === 'rectangle' &&
        preview.x1 != null &&
        preview.y1 != null &&
        preview.x != null
      ) {
        const left = Math.min(preview.x1, preview.x) * hr;
        const right = Math.max(preview.x1, preview.x) * hr;
        const top = Math.min(preview.y1, preview.y) * vr;
        const bottom = Math.max(preview.y1, preview.y) * vr;
        ctx.strokeRect(left, top, Math.max(1, right - left), Math.max(1, bottom - top));
      } else if (
        preview.kind === 'curve' &&
        preview.x1 != null &&
        preview.y1 != null &&
        preview.x != null
      ) {
        ctx.beginPath();
        ctx.moveTo(preview.x1 * hr, preview.y1 * vr);
        ctx.lineTo(preview.x * hr, preview.y * vr);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    });
  }
}

/**
 * Квадратные ручки на углах и серединах рёбер (bitmap space).
 */
function drawRectResizeHandles(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  right: number,
  bottom: number,
  stroke: string,
  strokeScale: number,
  hr: number,
  vr: number,
): void {
  const half = RECT_HANDLE_HALF_MEDIA * Math.min(hr, vr);
  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;
  const points: Array<[number, number]> = [
    [left, top],
    [midX, top],
    [right, top],
    [right, midY],
    [right, bottom],
    [midX, bottom],
    [left, bottom],
    [left, midY],
  ];
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(1, 1.25 * strokeScale);
  ctx.setLineDash([]);
  for (const [x, y] of points) {
    ctx.fillRect(x - half, y - half, half * 2, half * 2);
    ctx.strokeRect(x - half, y - half, half * 2, half * 2);
  }
}

/**
 * Точки ручек прямоугольника в media px.
 */
function rectHandlePointsMedia(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Array<{ handle: Exclude<UserDrawingRectHandle, 'body'>; x: number; y: number }> {
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);
  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;
  return [
    { handle: 'nw', x: left, y: top },
    { handle: 'n', x: midX, y: top },
    { handle: 'ne', x: right, y: top },
    { handle: 'e', x: right, y: midY },
    { handle: 'se', x: right, y: bottom },
    { handle: 's', x: midX, y: bottom },
    { handle: 'sw', x: left, y: bottom },
    { handle: 'w', x: left, y: midY },
  ];
}

/**
 * CSS cursor для ручки прямоугольника.
 */
export function cursorForUserDrawingRectHandle(handle: UserDrawingRectHandle): string {
  switch (handle) {
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'body':
      return 'move';
    default:
      return 'pointer';
  }
}

/**
 * Нормализованные границы прямоугольника (time/price).
 */
export function normalizeUserDrawingRectBounds(rect: UserDrawingRectangle): {
  tMin: number;
  tMax: number;
  pMin: number;
  pMax: number;
} {
  return {
    tMin: Math.min(rect.time1, rect.time2),
    tMax: Math.max(rect.time1, rect.time2),
    pMin: Math.min(rect.price1, rect.price2),
    pMax: Math.max(rect.price1, rect.price2),
  };
}

/**
 * Применяет ручку ресайза / переноса к границам.
 */
export function applyUserDrawingRectHandle(
  bounds: { tMin: number; tMax: number; pMin: number; pMax: number },
  handle: UserDrawingRectHandle,
  time: number,
  price: number,
  /** Для body: якорь pointerdown (time/price) */
  bodyOrigin?: { time: number; price: number; tMin: number; tMax: number; pMin: number; pMax: number },
): { tMin: number; tMax: number; pMin: number; pMax: number } {
  let { tMin, tMax, pMin, pMax } = bounds;
  if (handle === 'body') {
    if (!bodyOrigin) return bounds;
    const dT = time - bodyOrigin.time;
    const dP = price - bodyOrigin.price;
    return {
      tMin: bodyOrigin.tMin + dT,
      tMax: bodyOrigin.tMax + dT,
      pMin: bodyOrigin.pMin + dP,
      pMax: bodyOrigin.pMax + dP,
    };
  }
  // На графике «верх» (n) = большая цена, «низ» (s) = меньшая.
  if (handle === 'n' || handle === 'nw' || handle === 'ne') {
    pMax = Math.max(price, pMin + 1e-12);
  }
  if (handle === 's' || handle === 'sw' || handle === 'se') {
    pMin = Math.min(price, pMax - 1e-12);
  }
  if (handle === 'w' || handle === 'nw' || handle === 'sw') {
    tMin = Math.min(time, tMax - 1e-9);
  }
  if (handle === 'e' || handle === 'ne' || handle === 'se') {
    tMax = Math.max(time, tMin + 1e-9);
  }
  return { tMin, tMax, pMin, pMax };
}

/**
 * Собирает UserDrawingRectangle из нормализованных границ.
 */
export function rectFromNormalizedBounds(
  id: string,
  bounds: { tMin: number; tMax: number; pMin: number; pMax: number },
  color?: string,
): UserDrawingRectangle {
  return {
    id,
    time1: bounds.tMin,
    price1: bounds.pMin,
    time2: bounds.tMax,
    price2: bounds.pMax,
    ...(color ? { color } : {}),
  };
}

/**
 * Курсор при перетаскивании линии.
 */
export function cursorForUserDrawingLineHandle(handle: UserDrawingLineHandle): string {
  switch (handle) {
    case 'p1':
    case 'p2':
      return 'nwse-resize';
    case 'body':
      return 'move';
    default:
      return 'pointer';
  }
}

/**
 * Применяет ручку линии: края меняют якорь, тело сдвигает оба конца.
 */
export function applyUserDrawingLineHandle(
  line: UserDrawingLineGeometry,
  handle: UserDrawingLineHandle,
  time: number,
  price: number,
  /** Для body: снимок на pointerdown */
  bodyOrigin?: UserDrawingLineGeometry & { pointerTime: number; pointerPrice: number },
): UserDrawingLineGeometry {
  if (handle === 'p1') {
    return { time1: time, price1: price, time2: line.time2, price2: line.price2 };
  }
  if (handle === 'p2') {
    return { time1: line.time1, price1: line.price1, time2: time, price2: price };
  }
  if (!bodyOrigin) {
    return { time1: line.time1, price1: line.price1, time2: line.time2, price2: line.price2 };
  }
  const dT = time - bodyOrigin.pointerTime;
  const dP = price - bodyOrigin.pointerPrice;
  return {
    time1: bodyOrigin.time1 + dT,
    price1: bodyOrigin.price1 + dP,
    time2: bodyOrigin.time2 + dT,
    price2: bodyOrigin.price2 + dP,
  };
}

/**
 * Цвет обводки → заливка с заданной альфой.
 */
function colorWithAlpha(color: string, alpha: number): string {
  if (color.startsWith('#')) {
    const raw = color.replace('#', '');
    if (raw.length !== 6) return `rgba(41, 98, 255, ${alpha})`;
    const r = Number.parseInt(raw.slice(0, 2), 16);
    const g = Number.parseInt(raw.slice(2, 4), 16);
    const b = Number.parseInt(raw.slice(4, 6), 16);
    if (![r, g, b].every((n) => Number.isFinite(n))) return `rgba(41, 98, 255, ${alpha})`;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (color.startsWith('rgba(')) {
    return color.replace(/,\s*[\d.]+\)$/, `, ${alpha})`);
  }
  if (color.startsWith('rgb(')) {
    return color.replace('rgb(', 'rgba(').replace(')', `, ${alpha})`);
  }
  return `rgba(41, 98, 255, ${alpha})`;
}

class UserDrawingLevelAxisView implements ISeriesPrimitiveAxisView {
  private readonly _source: UserDrawingsPrimitive;
  private readonly _levelId: string;
  private _pos: Coordinate | null = null;

  constructor(source: UserDrawingsPrimitive, levelId: string) {
    this._source = source;
    this._levelId = levelId;
  }

  update(): void {
    const level = this._source._levels.find((item) => item.id === this._levelId);
    if (!level) {
      this._pos = null;
      return;
    }
    try {
      this._pos = this._source.series.priceToCoordinate(level.price);
    } catch {
      this._pos = null;
    }
  }

  coordinate(): number {
    return this._pos ?? -1;
  }

  visible(): boolean {
    return this._pos != null;
  }

  tickVisible(): boolean {
    return true;
  }

  text(): string {
    const level = this._source._levels.find((item) => item.id === this._levelId);
    if (!level) return '';
    return this._source._priceLabelFormatter(level.price);
  }

  textColor(): string {
    return '#ffffff';
  }

  backColor(): string {
    return this._source._color;
  }
}

class UserDrawingsPaneView implements IPrimitivePaneView {
  private readonly _source: UserDrawingsPrimitive;
  private _levels: LevelRenderItem[] = [];
  private _trends: TrendRenderItem[] = [];
  private _rects: RectRenderItem[] = [];
  private _curves: CurveRenderItem[] = [];
  private _preview: PreviewRenderItem | null = null;

  constructor(source: UserDrawingsPrimitive) {
    this._source = source;
  }

  update(): void {
    const levels: LevelRenderItem[] = [];
    const trends: TrendRenderItem[] = [];
    const rects: RectRenderItem[] = [];
    const curves: CurveRenderItem[] = [];
    let preview: PreviewRenderItem | null = null;
    try {
      const series = this._source.series;
      const timeScale = this._source.chart.timeScale();
      const hoveredLevel = this._source._hoveredLevelId;
      const hoveredTrend = this._source._hoveredTrendId;
      const hoveredRect = this._source._hoveredRectId;
      const hoveredCurve = this._source._hoveredCurveId;
      const selectedId = this._source._selectedShapeId;

      const paneWidth = timeScale.width();
      const midX = (paneWidth / 2) as Coordinate;
      for (const level of this._source._levels) {
        const y = series.priceToCoordinate(level.price);
        if (y == null) continue;
        levels.push({
          id: level.id,
          y,
          midX,
          hovered: hoveredLevel === level.id || selectedId === level.id,
        });
      }

      for (const trend of this._source._trends) {
        const item = buildStraightTrendMedia(timeScale, series, trend);
        if (!item) continue;
        item.hovered = hoveredTrend === trend.id || selectedId === trend.id;
        item.color = trend.color || this._source._color;
        trends.push(item);
      }

      for (const rect of this._source._rects) {
        const x1 = resolveTrendTimeCoordinate(timeScale, rect.time1);
        const x2 = resolveTrendTimeCoordinate(timeScale, rect.time2);
        const y1 = series.priceToCoordinate(rect.price1);
        const y2 = series.priceToCoordinate(rect.price2);
        if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
        rects.push({
          id: rect.id,
          x1,
          y1,
          x2,
          y2,
          hovered: hoveredRect === rect.id || selectedId === rect.id,
          color: rect.color || this._source._color,
        });
      }

      for (const curve of this._source._curves) {
        const x1 = resolveTrendTimeCoordinate(timeScale, curve.time1);
        const x2 = resolveTrendTimeCoordinate(timeScale, curve.time2);
        const y1 = series.priceToCoordinate(curve.price1);
        const y2 = series.priceToCoordinate(curve.price2);
        if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
        curves.push({
          id: curve.id,
          x1,
          y1,
          x2,
          y2,
          hovered: hoveredCurve === curve.id || selectedId === curve.id,
          color: curve.color || this._source._color,
        });
      }

      const p = this._source._preview;
      if (p) {
        const y = series.priceToCoordinate(p.price);
        if (y != null) {
          if (p.kind === 'level') {
            preview = { kind: 'level', y };
          } else if (p.kind === 'trendline' && p.start && p.time != null) {
            const x = resolveTrendTimeCoordinate(timeScale, p.time);
            const x1 = resolveTrendTimeCoordinate(timeScale, p.start.time);
            const y1 = series.priceToCoordinate(p.start.price);
            if (x != null && x1 != null && y1 != null) {
              preview = { kind: 'trendline', y, x, x1, y1 };
            }
          } else if (p.kind === 'rectangle' && p.start && p.time != null) {
            const x = resolveTrendTimeCoordinate(timeScale, p.time);
            const x1 = resolveTrendTimeCoordinate(timeScale, p.start.time);
            const y1 = series.priceToCoordinate(p.start.price);
            if (x != null && x1 != null && y1 != null) {
              preview = { kind: 'rectangle', y, x, x1, y1 };
            }
          } else if (p.kind === 'curve' && p.start && p.time != null) {
            const x = resolveTrendTimeCoordinate(timeScale, p.time);
            const x1 = resolveTrendTimeCoordinate(timeScale, p.start.time);
            const y1 = series.priceToCoordinate(p.start.price);
            if (x != null && x1 != null && y1 != null) {
              preview = { kind: 'curve', y, x, x1, y1 };
            }
          }
        }
      }
    } catch {
      /* ещё не attached */
    }
    this._levels = levels;
    this._trends = trends;
    this._rects = rects;
    this._curves = curves;
    this._preview = preview;
    this._source._hitLevels = levels;
    this._source._hitTrends = trends;
    this._source._hitRects = rects;
    this._source._hitCurves = curves;
  }

  renderer(): IPrimitivePaneRenderer {
    return new UserDrawingsPaneRenderer(
      this._levels,
      this._trends,
      this._rects,
      this._curves,
      this._preview,
      this._source._color,
      this._source._previewColor,
    );
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }
}

/**
 * Пользовательские уровни, наклонки, прямоугольники и кривые.
 */
export class UserDrawingsPrimitive extends PluginBase implements ISeriesPrimitive<Time> {
  _levels: UserDrawingLevel[] = [];
  _trends: UserDrawingTrendline[] = [];
  _rects: UserDrawingRectangle[] = [];
  _curves: UserDrawingCurve[] = [];
  _preview: UserDrawingPreview | null = null;
  _hitLevels: LevelRenderItem[] = [];
  _hitTrends: TrendRenderItem[] = [];
  _hitRects: RectRenderItem[] = [];
  _hitCurves: CurveRenderItem[] = [];
  _hoveredLevelId: string | null = null;
  _hoveredTrendId: string | null = null;
  _hoveredRectId: string | null = null;
  _hoveredCurveId: string | null = null;
  _selectedShapeId: string | null = null;
  _color: string;
  _previewColor: string;
  _priceLabelFormatter: (price: number) => string;
  private readonly _paneViews: UserDrawingsPaneView[];
  private _priceAxisViews: UserDrawingLevelAxisView[] = [];

  constructor(options?: {
    color?: string;
    previewColor?: string;
    priceLabelFormatter?: (price: number) => string;
  }) {
    super();
    this._color = options?.color ?? 'rgba(41, 98, 255, 0.95)';
    this._previewColor = options?.previewColor ?? 'rgba(41, 98, 255, 0.55)';
    this._priceLabelFormatter =
      options?.priceLabelFormatter ?? ((price) => String(price));
    this._paneViews = [new UserDrawingsPaneView(this)];
  }

  /**
   * Заменяет уровни.
   */
  setLevels(levels: readonly UserDrawingLevel[]): void {
    this._levels = [...levels];
    this._hoveredLevelId = null;
    this._priceAxisViews = this._levels.map(
      (level) => new UserDrawingLevelAxisView(this, level.id),
    );
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Заменяет наклонки.
   */
  setTrendlines(lines: readonly UserDrawingTrendline[]): void {
    this._trends = [...lines];
    this._hoveredTrendId = null;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Заменяет прямоугольники.
   */
  setRectangles(rects: readonly UserDrawingRectangle[]): void {
    this._rects = [...rects];
    this._hoveredRectId = null;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Заменяет кривые.
   */
  setCurves(curves: readonly UserDrawingCurve[]): void {
    this._curves = [...curves];
    this._hoveredCurveId = null;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Превью при наведении / после кликов незавершённого рисунка.
   */
  setPreview(preview: UserDrawingPreview | null): void {
    this._preview = preview;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Цвета линий.
   */
  setColors(color: string, previewColor: string): void {
    this._color = color;
    this._previewColor = previewColor;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Формат подписи цены на оси.
   */
  setPriceLabelFormatter(formatter: (price: number) => string): void {
    this._priceLabelFormatter = formatter;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Hit-test уровня по Y (−1 / id).
   */
  hitTestLevelId(yMedia: number): string | null {
    return this.hitTestLevelHandle(0, yMedia)?.id ?? null;
  }

  /**
   * Hit-test горизонтали: центр-ручка (если selected/hovered) или тело линии.
   */
  hitTestLevelHandle(
    xMedia: number,
    yMedia: number,
  ): { id: string; handle: 'center' | 'body' } | null {
    const interactiveIds = new Set<string>();
    if (this._selectedShapeId) interactiveIds.add(this._selectedShapeId);
    if (this._hoveredLevelId) interactiveIds.add(this._hoveredLevelId);

    let bestCenter: { id: string; handle: 'center' } | null = null;
    let bestCenterDist = HIT_RECT_HANDLE_MEDIA;
    for (const item of this._hitLevels) {
      if (!interactiveIds.has(item.id)) continue;
      const dist = Math.hypot(xMedia - item.midX, yMedia - item.y);
      if (dist > bestCenterDist) continue;
      bestCenterDist = dist;
      bestCenter = { id: item.id, handle: 'center' };
    }
    if (bestCenter) return bestCenter;

    let bestBody: { id: string; handle: 'body' } | null = null;
    let bestDy = HIT_Y_TOLERANCE_MEDIA;
    for (const item of this._hitLevels) {
      const dy = Math.abs(item.y - yMedia);
      if (dy > bestDy) continue;
      bestDy = dy;
      bestBody = { id: item.id, handle: 'body' };
    }
    return bestBody;
  }

  /**
   * Hit-test наклонки.
   */
  hitTestTrendId(xMedia: number, yMedia: number): string | null {
    let best: string | null = null;
    let bestDist = HIT_LINE_TOLERANCE_MEDIA;
    for (const item of this._hitTrends) {
      const dist = distToSegment(xMedia, yMedia, item.x1, item.y1, item.x2, item.y2);
      if (dist > bestDist) continue;
      bestDist = dist;
      best = item.id;
    }
    return best;
  }

  /**
   * Hit-test прямоугольника (рамка или заливка).
   */
  hitTestRectId(xMedia: number, yMedia: number): string | null {
    const hit = this.hitTestRectHandle(xMedia, yMedia);
    return hit?.id ?? null;
  }

  /**
   * Hit-test ручки / тела прямоугольника (ручки приоритетнее).
   * Ручки учитываются у hovered/selected; тело — у любого.
   */
  hitTestRectHandle(xMedia: number, yMedia: number): UserDrawingRectHit | null {
    const interactiveIds = new Set<string>();
    if (this._selectedShapeId) interactiveIds.add(this._selectedShapeId);
    if (this._hoveredRectId) interactiveIds.add(this._hoveredRectId);

    let bestHandle: UserDrawingRectHit | null = null;
    let bestHandleDist = HIT_RECT_HANDLE_MEDIA;
    for (const item of this._hitRects) {
      if (!interactiveIds.has(item.id)) continue;
      for (const pt of rectHandlePointsMedia(item.x1, item.y1, item.x2, item.y2)) {
        const dist = Math.hypot(xMedia - pt.x, yMedia - pt.y);
        if (dist > bestHandleDist) continue;
        bestHandleDist = dist;
        bestHandle = { id: item.id, handle: pt.handle };
      }
    }
    if (bestHandle) return bestHandle;

    let bestBody: UserDrawingRectHit | null = null;
    let bestBodyDist = HIT_RECT_TOLERANCE_MEDIA;
    for (const item of this._hitRects) {
      const dist = distToRectBorder(xMedia, yMedia, item.x1, item.y1, item.x2, item.y2);
      if (dist > bestBodyDist) continue;
      bestBodyDist = dist;
      bestBody = { id: item.id, handle: 'body' };
    }
    return bestBody;
  }

  /**
   * Hit-test пользовательской линии.
   */
  hitTestCurveId(xMedia: number, yMedia: number): string | null {
    return this.hitTestCurveHandle(xMedia, yMedia)?.id ?? null;
  }

  /**
   * Hit-test ручки / тела пользовательской линии (края приоритетнее у selected/hovered).
   */
  hitTestCurveHandle(xMedia: number, yMedia: number): UserDrawingLineHit | null {
    return this.hitTestLineEndpointsThenBody(
      xMedia,
      yMedia,
      'curve',
      this._hitCurves.map((item) => ({
        id: item.id,
        x1: item.x1,
        y1: item.y1,
        x2: item.x2,
        y2: item.y2,
        ax2: item.x2,
        ay2: item.y2,
      })),
      this._hoveredCurveId,
    );
  }

  /**
   * Hit-test ручки / тела наклонки (p2 = якорь ax2/ay2, не конец луча).
   */
  hitTestTrendHandle(xMedia: number, yMedia: number): UserDrawingLineHit | null {
    return this.hitTestLineEndpointsThenBody(
      xMedia,
      yMedia,
      'trendline',
      this._hitTrends,
      this._hoveredTrendId,
    );
  }

  /**
   * Линия: сначала края (если selected/hovered), иначе ребро.
   */
  hitTestLineHandle(xMedia: number, yMedia: number): UserDrawingLineHit | null {
    return (
      this.hitTestCurveHandle(xMedia, yMedia) ?? this.hitTestTrendHandle(xMedia, yMedia)
    );
  }

  private hitTestLineEndpointsThenBody(
    xMedia: number,
    yMedia: number,
    kind: 'curve' | 'trendline',
    items: readonly {
      id: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      ax2: number;
      ay2: number;
    }[],
    hoveredId: string | null,
  ): UserDrawingLineHit | null {
    const interactiveIds = new Set<string>();
    if (this._selectedShapeId) interactiveIds.add(this._selectedShapeId);
    if (hoveredId) interactiveIds.add(hoveredId);

    let bestHandle: UserDrawingLineHit | null = null;
    let bestHandleDist = HIT_RECT_HANDLE_MEDIA;
    for (const item of items) {
      if (!interactiveIds.has(item.id)) continue;
      const d1 = Math.hypot(xMedia - item.x1, yMedia - item.y1);
      if (d1 <= bestHandleDist) {
        bestHandleDist = d1;
        bestHandle = { id: item.id, handle: 'p1', kind };
      }
      const d2 = Math.hypot(xMedia - item.ax2, yMedia - item.ay2);
      if (d2 <= bestHandleDist) {
        bestHandleDist = d2;
        bestHandle = { id: item.id, handle: 'p2', kind };
      }
    }
    if (bestHandle) return bestHandle;

    let bestBody: UserDrawingLineHit | null = null;
    let bestBodyDist = HIT_LINE_TOLERANCE_MEDIA;
    for (const item of items) {
      const dist = distToSegment(xMedia, yMedia, item.x1, item.y1, item.x2, item.y2);
      if (dist > bestBodyDist) continue;
      bestBodyDist = dist;
      bestBody = { id: item.id, handle: 'body', kind };
    }
    return bestBody;
  }

  /**
   * Подсветка при hover.
   */
  setHovered(
    levelId: string | null,
    trendId: string | null,
    rectId: string | null = null,
    curveId: string | null = null,
  ): boolean {
    if (
      this._hoveredLevelId === levelId &&
      this._hoveredTrendId === trendId &&
      this._hoveredRectId === rectId &&
      this._hoveredCurveId === curveId
    ) {
      return false;
    }
    this._hoveredLevelId = levelId;
    this._hoveredTrendId = trendId;
    this._hoveredRectId = rectId;
    this._hoveredCurveId = curveId;
    this.updateAllViews();
    this.requestUpdate();
    return true;
  }

  /**
   * Выделение фигуры (подсветка + якорь для trash).
   */
  setSelectedShapeId(id: string | null): void {
    if (this._selectedShapeId === id) return;
    this._selectedShapeId = id;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Якорь кнопки удаления у выделенной фигуры (media px).
   */
  getTrashAnchor(id: string): { x: number; y: number } | null {
    const rect = this._hitRects.find((item) => item.id === id);
    if (rect) {
      return {
        x: Math.max(rect.x1, rect.x2),
        y: Math.min(rect.y1, rect.y2),
      };
    }
    const curve = this._hitCurves.find((item) => item.id === id);
    if (curve) {
      return {
        x: (curve.x1 + curve.x2) / 2,
        y: (curve.y1 + curve.y2) / 2,
      };
    }
    const level = this._hitLevels.find((item) => item.id === id);
    if (level) {
      return { x: level.midX + 18, y: level.y };
    }
    return null;
  }

  /**
   * Удаляет фигуру по id (прямоугольник / кривая / наклон / уровень).
   */
  removeById(id: string): boolean {
    const beforeLevels = this._levels.length;
    const beforeTrends = this._trends.length;
    const beforeRects = this._rects.length;
    const beforeCurves = this._curves.length;
    this._levels = this._levels.filter((item) => item.id !== id);
    this._trends = this._trends.filter((item) => item.id !== id);
    this._rects = this._rects.filter((item) => item.id !== id);
    this._curves = this._curves.filter((item) => item.id !== id);
    const removed =
      this._levels.length !== beforeLevels ||
      this._trends.length !== beforeTrends ||
      this._rects.length !== beforeRects ||
      this._curves.length !== beforeCurves;
    if (!removed) return false;
    if (this._hoveredLevelId === id) this._hoveredLevelId = null;
    if (this._hoveredTrendId === id) this._hoveredTrendId = null;
    if (this._hoveredRectId === id) this._hoveredRectId = null;
    if (this._hoveredCurveId === id) this._hoveredCurveId = null;
    if (this._selectedShapeId === id) this._selectedShapeId = null;
    this._priceAxisViews = this._levels.map(
      (level) => new UserDrawingLevelAxisView(this, level.id),
    );
    this.updateAllViews();
    this.requestUpdate();
    return true;
  }

  /**
   * Очищает пользовательские прямоугольники, кривые и уровни (наклонки авто не трогает).
   */
  clearShapes(): void {
    this._levels = [];
    this._rects = [];
    this._curves = [];
    this._preview = null;
    this._hoveredLevelId = null;
    this._hoveredRectId = null;
    this._hoveredCurveId = null;
    this._selectedShapeId = null;
    this._priceAxisViews = [];
    this.updateAllViews();
    this.requestUpdate();
  }

  updateAllViews(): void {
    this._paneViews.forEach((view) => view.update());
    this._priceAxisViews.forEach((view) => view.update());
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this._priceAxisViews;
  }
}
