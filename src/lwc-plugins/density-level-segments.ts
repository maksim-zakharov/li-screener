// @ts-nocheck
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Coordinate, ISeriesPrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, PrimitivePaneViewZOrder, Time } from 'lightweight-charts';
import {
  CHART_ICE_ZONE_POINTS,
  resolveChartIceZoneEndPrice,
  resolveChartIceZoneFillColor,
  resolveChartIceZonePoints,
} from '../components/TWChart/modules/chart-ice-overlays/chart-ice-overlays';
import { PluginBase } from './plugin-base';

/** Сегмент плотности на графике. */
export interface DensityLevelSegment {
  /** Время начала, sec (Time свечи) */
  timeFrom: Time;
  /** Время конца, sec */
  timeTo: Time;
  /** Цена уровня */
  price: number;
  /** Сторона стакана */
  side: 'bid' | 'ask';
  /** Цвет линии / маркеров */
  color: string;
  /** Пиковый объём */
  initialVolume: number;
  /** Текущий / последний объём */
  volume: number;
  /** Старт эпизода, ms */
  startTimeMs: number;
  /** Конец эпизода, ms */
  lastTimeMs: number;
  /** Характер изменения (проели / сняли / …) */
  changeKind?: string;
}

interface DensityLevelRenderItem {
  x1: Coordinate;
  x2: Coordinate;
  y: Coordinate;
  /** Y второго края зоны (ask ниже / bid выше по цене). */
  yZone: Coordinate;
  /** Заливка полупрозрачной полосы. */
  zoneFill: string;
  color: string;
  segmentIndex: number;
  hovered: boolean;
}

/** Толщина линии hit-test по Y, media px. */
const HIT_Y_TOLERANCE_MEDIA = 6;
/** Мин. длина сегмента для hit, media px. */
const HIT_MIN_WIDTH_MEDIA = 8;

/**
 * Светлее заливка / обводка при hover.
 */
function lightenDensityColor(color: string): string {
  const match = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!match) return color;
  const r = match[1];
  const g = match[2];
  const b = match[3];
  const a = Math.min(0.95, Math.max(0.7, Number(match[4] ?? 1) + 0.2));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

class DensityLevelSegmentsPaneRenderer implements IPrimitivePaneRenderer {
  private readonly _items: readonly DensityLevelRenderItem[];

  constructor(items: readonly DensityLevelRenderItem[]) {
    this._items = items;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useBitmapCoordinateSpace((scope) => {
      const ctx = scope.context;
      const hr = scope.horizontalPixelRatio;
      const vr = scope.verticalPixelRatio;
      const pr = Math.min(hr, vr);

      for (const item of this._items) {
        const x1 = Math.min(item.x1, item.x2) * hr;
        const x2 = Math.max(item.x1, item.x2) * hr;
        const y = item.y * vr;
        const yZone = item.yZone * vr;
        const color = item.hovered ? lightenDensityColor(item.color) : item.color;
        const lineW = Math.max(1, (item.hovered ? 2.5 : 1.75) * pr);
        const capR = (item.hovered ? 4.5 : 3.5) * pr;

        /** Полупрозрачная зона: ask под линией, bid над (по цене) — как ice / TV. */
        const zoneTop = Math.min(y, yZone);
        const zoneH = Math.abs(yZone - y);
        if (zoneH > 0.5 && x2 > x1) {
          ctx.fillStyle = item.zoneFill;
          ctx.fillRect(x1, zoneTop, x2 - x1, zoneH);
        }

        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = lineW;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(x1, y, capR, 0, Math.PI * 2);
        ctx.fill();
        if (x2 - x1 > capR * 2) {
          ctx.beginPath();
          ctx.arc(x2, y, capR * 0.85, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    });
  }
}

class DensityLevelSegmentsPaneView implements IPrimitivePaneView {
  private readonly _source: DensityLevelSegmentsPrimitive;
  private _items: DensityLevelRenderItem[] = [];

  constructor(source: DensityLevelSegmentsPrimitive) {
    this._source = source;
  }

  update(): void {
    const items: DensityLevelRenderItem[] = [];
    try {
      const chart = this._source.chart;
      const series = this._source.series;
      const timeScale = chart.timeScale();
      const hovered = this._source._hoveredIndex;

      this._source._segments.forEach((segment, segmentIndex) => {
        const x1 = timeScale.timeToCoordinate(segment.timeFrom);
        const x2 = timeScale.timeToCoordinate(segment.timeTo);
        const y = series.priceToCoordinate(segment.price);
        const zoneEndPrice = resolveChartIceZoneEndPrice(
          segment.price,
          segment.side,
          this._source._zonePoints,
          this._source._pointSize,
        );
        const yZone = series.priceToCoordinate(zoneEndPrice);
        if (x1 == null || x2 == null || y == null || yZone == null) return;
        items.push({
          x1,
          x2,
          y,
          yZone,
          zoneFill: resolveChartIceZoneFillColor(segment.side),
          color: segment.color,
          segmentIndex,
          hovered: hovered === segmentIndex,
        });
      });
    } catch {
      // ещё не attached
    }
    this._items = items;
    this._source._hitItems = items;
  }

  renderer(): IPrimitivePaneRenderer {
    return new DensityLevelSegmentsPaneRenderer(this._items);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }
}

/**
 * Примитив: горизонтальные отрезки плотности на цене уровня + зона как у ice/TV.
 */
export class DensityLevelSegmentsPrimitive extends PluginBase implements ISeriesPrimitive<Time> {
  _segments: DensityLevelSegment[] = [];
  /** Media-координаты для hit-test */
  _hitItems: DensityLevelRenderItem[] = [];
  /** Индекс под курсором (−1 = нет) */
  _hoveredIndex = -1;
  /** Размер пункта (minstep). 1 — как у SI. */
  _pointSize = 1;
  /** Пунктов зоны от линии плотности (из настроек TV ice). */
  _zonePoints = CHART_ICE_ZONE_POINTS;
  private readonly _paneViews: DensityLevelSegmentsPaneView[];

  constructor() {
    super();
    this._paneViews = [new DensityLevelSegmentsPaneView(this)];
  }

  /**
   * Размер пункта с API (minstep). Зона = пункты × шаг.
   */
  setPointSize(pointSize: number | null | undefined): void {
    const next = pointSize != null && pointSize > 0 && Number.isFinite(pointSize) ? pointSize : 1;
    if (this._pointSize === next) return;
    this._pointSize = next;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Сколько пунктов от линии плотности рисовать зону (настройки TV ice).
   */
  setZonePoints(points: number | null | undefined): void {
    const next = resolveChartIceZonePoints(points);
    if (this._zonePoints === next) return;
    this._zonePoints = next;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Заменяет набор сегментов и перерисовывает.
   */
  setSegments(segments: readonly DensityLevelSegment[]): void {
    this._segments = [...segments];
    this._hoveredIndex = -1;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Hit-test: ближайший сегмент в пределах допуска по Y и вдоль линии.
   */
  hitTest(xMedia: number, yMedia: number): DensityLevelSegment | null {
    const index = this.hitTestIndex(xMedia, yMedia);
    if (index < 0) return null;
    return this._segments[index] ?? null;
  }

  /**
   * Media-координаты центра сегмента (для якоря тултипа).
   */
  getHitCoordinates(segmentIndex: number): { x: number; y: number } | null {
    const item = this._hitItems.find((h) => h.segmentIndex === segmentIndex);
    if (!item) return null;
    const left = Math.min(item.x1, item.x2);
    const right = Math.max(item.x1, item.x2);
    return { x: (left + right) / 2, y: item.y };
  }

  /**
   * Индекс сегмента под курсором (−1 если нет).
   */
  hitTestIndex(xMedia: number, yMedia: number): number {
    let bestIndex = -1;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const item of this._hitItems) {
      const left = Math.min(item.x1, item.x2);
      const right = Math.max(item.x1, item.x2);
      const width = Math.max(HIT_MIN_WIDTH_MEDIA, right - left);
      const pad = 4;
      if (xMedia < left - pad || xMedia > right + pad) continue;
      const dy = Math.abs(item.y - yMedia);
      if (dy > HIT_Y_TOLERANCE_MEDIA) continue;
      const midX = left + width / 2;
      const score = dy * 10 + Math.abs(xMedia - midX) * 0.01;
      if (score >= bestScore) continue;
      bestIndex = item.segmentIndex;
      bestScore = score;
    }
    return bestIndex;
  }

  /**
   * Подсветка при hover.
   */
  setHoveredIndex(index: number): boolean {
    const next = index >= 0 ? index : -1;
    if (this._hoveredIndex === next) return false;
    this._hoveredIndex = next;
    this.updateAllViews();
    this.requestUpdate();
    return true;
  }

  updateAllViews(): void {
    this._paneViews.forEach((view) => view.update());
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }
}
