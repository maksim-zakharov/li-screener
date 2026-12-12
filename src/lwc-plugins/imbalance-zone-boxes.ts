// @ts-nocheck
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Coordinate, IChartApi, ISeriesPrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, PrimitivePaneViewZOrder, Time } from 'lightweight-charts';
import { PluginBase } from './plugin-base';

/** Прямоугольник зоны имбаланса / SI Ice. */
export interface ImbalanceZoneBox {
  /** Open-time первой свечи, sec */
  timeFromSec: number;
  /** Open-time свечи выхода / текущей, sec */
  timeToSec: number;
  /** Длительность свечи стратегии, sec (правый край = timeTo + barSec) */
  barSec: number;
  /** High зоны */
  high: number;
  /** Low зоны */
  low: number;
  /** open | long | short | broken */
  outcome: 'open' | 'long' | 'short' | 'broken';
  /** Почему зона (клик / валидация) */
  reason?: string;
  /** support | resistance | imbalance */
  kind?: 'support' | 'resistance' | 'imbalance';
  /** Id зоны */
  id?: string;
}

interface ImbalanceZoneRenderItem {
  x1: Coordinate;
  x2: Coordinate;
  y1: Coordinate;
  y2: Coordinate;
  fill: string;
  stroke: string;
  /** Индекс в _boxes */
  boxIndex: number;
}

const FILL_SUPPORT = 'rgba(34, 197, 94, 0.16)';
const STROKE_SUPPORT = 'rgba(34, 197, 94, 0.8)';
const FILL_RESISTANCE = 'rgba(239, 68, 68, 0.16)';
const STROKE_RESISTANCE = 'rgba(239, 68, 68, 0.8)';
const FILL_IMBALANCE_OPEN = 'rgba(234, 179, 8, 0.14)';
const STROKE_IMBALANCE_OPEN = 'rgba(234, 179, 8, 0.75)';

/**
 * Цвет бокса: support = зелёный, resistance = красный;
 * broken сохраняет цвет kind; imbalance open — жёлтый.
 */
function resolveZoneBoxColors(box: ImbalanceZoneBox): { fill: string; stroke: string } {
  if (box.kind === 'support' || box.outcome === 'long') {
    return { fill: FILL_SUPPORT, stroke: STROKE_SUPPORT };
  }
  if (box.kind === 'resistance' || box.outcome === 'short') {
    return { fill: FILL_RESISTANCE, stroke: STROKE_RESISTANCE };
  }
  return { fill: FILL_IMBALANCE_OPEN, stroke: STROKE_IMBALANCE_OPEN };
}

class ImbalanceZoneBoxesPaneRenderer implements IPrimitivePaneRenderer {
  private readonly _items: readonly ImbalanceZoneRenderItem[];

  constructor(items: readonly ImbalanceZoneRenderItem[]) {
    this._items = items;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useBitmapCoordinateSpace((scope) => {
      const ctx = scope.context;
      const hr = scope.horizontalPixelRatio;
      const vr = scope.verticalPixelRatio;
      for (const item of this._items) {
        const left = Math.min(item.x1, item.x2) * hr;
        const right = Math.max(item.x1, item.x2) * hr;
        const top = Math.min(item.y1, item.y2) * vr;
        const bottom = Math.max(item.y1, item.y2) * vr;
        const w = Math.max(1, right - left);
        const h = Math.max(1, bottom - top);
        ctx.fillStyle = item.fill;
        ctx.fillRect(left, top, w, h);
        ctx.strokeStyle = item.stroke;
        ctx.lineWidth = Math.max(1, 1.25 * Math.min(hr, vr));
        ctx.strokeRect(left, top, w, h);
      }
    });
  }
}

class ImbalanceZoneBoxesPaneView implements IPrimitivePaneView {
  private readonly _source: ImbalanceZoneBoxesPrimitive;
  private _items: ImbalanceZoneRenderItem[] = [];

  constructor(source: ImbalanceZoneBoxesPrimitive) {
    this._source = source;
  }

  update(): void {
    const items: ImbalanceZoneRenderItem[] = [];
    try {
      const chart = this._source.chart;
      const series = this._source.series;
      const timeScale = chart.timeScale();
      const boxes = this._source._boxes;
      for (let boxIndex = 0; boxIndex < boxes.length; boxIndex += 1) {
        const box = boxes[boxIndex]!;
        if (!(box.high > box.low)) continue;
        const barSec = Math.max(1, box.barSec > 0 ? box.barSec : this._source._candleStepSec);
        const fromSec = Math.min(box.timeFromSec, box.timeToSec);
        const toSec = Math.max(box.timeFromSec, box.timeToSec);
        // Правый край = конец зоны + 1 бар; если конца нет (from≈to) — всё равно тянем вправо.
        const endSec = toSec + barSec;
        const x1 = resolveZoneTimeCoordinate(chart, this._source, fromSec, 'from');
        let x2 = resolveZoneTimeCoordinate(chart, this._source, endSec, 'to');
        const y1 = series.priceToCoordinate(box.high);
        const y2 = series.priceToCoordinate(box.low);
        if (x1 == null || y1 == null || y2 == null) continue;
        if (x2 == null || x2 <= x1) {
          // Fallback «ближайшая свеча» иногда уезжает влево — фиксируем вправо от старта.
          const minW = estimateZoneMinWidthMedia(chart, this._source, barSec);
          x2 = (x1 + minW) as Coordinate;
        }
        const colors = resolveZoneBoxColors(box);
        items.push({
          x1,
          x2,
          y1,
          y2,
          fill: colors.fill,
          stroke: colors.stroke,
          boxIndex,
        });
      }
    } catch {
      /* chart/series ещё не attached */
    }
    this._items = items;
    this._source._hitItems = items;
  }

  renderer(): IPrimitivePaneRenderer {
    return new ImbalanceZoneBoxesPaneRenderer(this._items);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'bottom';
  }
}

/**
 * Logical-индекс по времени среди свечей графика (с экстраполяцией).
 */
function timeSecToLogical(candleTimes: readonly number[], timeSec: number, stepSec: number): number | null {
  if (candleTimes.length === 0 || !Number.isFinite(timeSec) || !(stepSec > 0)) return null;
  const first = candleTimes[0]!;
  const lastIdx = candleTimes.length - 1;
  const last = candleTimes[lastIdx]!;
  if (timeSec <= first) return (timeSec - first) / stepSec;
  if (timeSec >= last) return lastIdx + (timeSec - last) / stepSec;
  let lo = 0;
  let hi = lastIdx;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (candleTimes[mid]! <= timeSec) lo = mid;
    else hi = mid;
  }
  const t0 = candleTimes[lo]!;
  const t1 = candleTimes[hi]!;
  if (!(t1 > t0)) return lo;
  return lo + (timeSec - t0) / (t1 - t0);
}

/** Мин. ширина бокса, media px (нет конца / один бар). */
const ZONE_MIN_WIDTH_MEDIA = 12;

/**
 * Оценка ширины одного бара в media px (для fallback «тянуть вправо»).
 */
function estimateZoneMinWidthMedia(
  chart: IChartApi,
  source: ImbalanceZoneBoxesPrimitive,
  barSec: number,
): number {
  const times = source._candleTimesSec;
  if (times.length >= 2) {
    const timeScale = chart.timeScale();
    const a = timeScale.timeToCoordinate(times[times.length - 2]! as Time);
    const b = timeScale.timeToCoordinate(times[times.length - 1]! as Time);
    if (a != null && b != null) {
      const w = Math.abs(b - a);
      if (w >= 2) return Math.max(ZONE_MIN_WIDTH_MEDIA, w);
    }
  }
  void source;
  void barSec;
  return ZONE_MIN_WIDTH_MEDIA;
}

/**
 * time → X: точное попадание, snap к шагу ТФ, иначе logical по свечам.
 * `edge=from` — свеча ≤ time (пол); `to` — свеча ≥ time (потолок), чтобы конец не уезжал влево.
 */
function resolveZoneTimeCoordinate(
  chart: IChartApi,
  source: ImbalanceZoneBoxesPrimitive,
  timeSec: number,
  edge: 'from' | 'to',
): Coordinate | null {
  const timeScale = chart.timeScale();
  const direct = timeScale.timeToCoordinate(timeSec as Time);
  if (direct != null) return direct;

  const step = source._candleStepSec > 0 ? source._candleStepSec : 1;
  const snapped =
    edge === 'to' ? Math.ceil(timeSec / step) * step : Math.floor(timeSec / step) * step;
  if (snapped !== timeSec) {
    const snappedCoord = timeScale.timeToCoordinate(snapped as Time);
    if (snappedCoord != null) return snappedCoord;
  }

  const times = source._candleTimesSec;
  if (times.length > 0) {
    const logical = timeSecToLogical(times, timeSec, step);
    if (logical != null) {
      const viaLogical = timeScale.logicalToCoordinate(logical);
      if (viaLogical != null) return viaLogical;
    }
    if (edge === 'to') {
      let best = times[times.length - 1]!;
      for (let i = 0; i < times.length; i += 1) {
        const t = times[i]!;
        if (t >= timeSec) {
          best = t;
          break;
        }
      }
      return timeScale.timeToCoordinate(best as Time);
    }
    let best = times[0]!;
    for (let i = 0; i < times.length; i += 1) {
      const t = times[i]!;
      if (t <= timeSec) best = t;
      else break;
    }
    return timeScale.timeToCoordinate(best as Time);
  }
  return null;
}

/**
 * Примитив: прямоугольники зон имбаланса на графике.
 */
export class ImbalanceZoneBoxesPrimitive extends PluginBase implements ISeriesPrimitive<Time> {
  _boxes: ImbalanceZoneBox[] = [];
  /** Шаг свечи графика, sec (для snap time) */
  _candleStepSec = 5;
  /** Open-time свечей графика (для logical fallback на любом ТФ) */
  _candleTimesSec: number[] = [];
  /** Последние отрисованные rect для hit-test */
  _hitItems: ImbalanceZoneRenderItem[] = [];
  private readonly _paneViews: ImbalanceZoneBoxesPaneView[];

  constructor() {
    super();
    this._paneViews = [new ImbalanceZoneBoxesPaneView(this)];
  }

  /**
   * Заменяет зоны и перерисовывает.
   */
  setBoxes(
    boxes: readonly ImbalanceZoneBox[],
    candleStepSec: number = 5,
    candleTimesSec: readonly number[] = [],
  ): void {
    this._boxes = [...boxes];
    this._candleStepSec = candleStepSec > 0 ? candleStepSec : 5;
    this._candleTimesSec = candleTimesSec.length ? [...candleTimesSec] : [];
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Индекс зоны под курсором (media coords) или -1.
   */
  hitTestIndex(xMedia: number, yMedia: number): number {
    for (let i = this._hitItems.length - 1; i >= 0; i -= 1) {
      const item = this._hitItems[i]!;
      const left = Math.min(item.x1, item.x2);
      const right = Math.max(item.x1, item.x2);
      const top = Math.min(item.y1, item.y2);
      const bottom = Math.max(item.y1, item.y2);
      if (xMedia >= left && xMedia <= right && yMedia >= top && yMedia <= bottom) {
        return item.boxIndex;
      }
    }
    return -1;
  }

  /**
   * Зона под курсором.
   */
  hitTest(xMedia: number, yMedia: number): ImbalanceZoneBox | null {
    const idx = this.hitTestIndex(xMedia, yMedia);
    if (idx < 0) return null;
    return this._boxes[idx] ?? null;
  }

  /**
   * Якорь тултипа (центр бокса).
   */
  getHitCoordinates(boxIndex: number): { x: number; y: number } | null {
    const item = this._hitItems.find((h) => h.boxIndex === boxIndex);
    if (!item) return null;
    return {
      x: (Math.min(item.x1, item.x2) + Math.max(item.x1, item.x2)) / 2,
      y: (Math.min(item.y1, item.y2) + Math.max(item.y1, item.y2)) / 2,
    };
  }

  updateAllViews(): void {
    this._paneViews.forEach((view) => view.update());
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }
}
