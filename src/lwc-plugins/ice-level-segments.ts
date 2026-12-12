// @ts-nocheck
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Coordinate, ISeriesPrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, PrimitivePaneViewZOrder, Time } from 'lightweight-charts';
import {
  CHART_ICE_LABEL_BACKGROUND_COLOR,
  CHART_ICE_LABEL_FONT_SIZE,
  CHART_ICE_LABEL_TEXT_COLOR,
} from '../components/TWChart/modules/chart-ice-overlays/chart-ice-overlays';
import { PluginBase } from './plugin-base';

/** Сегмент ice V2 на графике (как TV trend_line + подпись). */
export interface IceLevelSegment {
  /** Время начала, sec */
  timeFrom: Time;
  /** Время конца, sec */
  timeTo: Time;
  /** Цена уровня */
  price: number;
  /** Сторона стакана */
  side: 'bid' | 'ask';
  /** Цвет линии */
  color: string;
  /** Подпись у старта — размер; сторона цветом ячейки/линии */
  label: string;
  /** Фон ячейки размера (фон графика / фиолетовый) */
  labelBackgroundColor?: string;
  /** Объём */
  volume: number;
  /** Появление, ms */
  appearedAtMs: number;
  /** Конец, ms */
  endMs: number;
  /** Активна */
  active: boolean;
}

interface IceLevelRenderItem {
  x1: Coordinate;
  x2: Coordinate;
  y: Coordinate;
  color: string;
  label: string;
  /** Фон ячейки размера. */
  labelBackgroundColor: string;
  /** Сторона стакана (позиция ячейки относительно линии). */
  side: 'bid' | 'ask';
  segmentIndex: number;
  hovered: boolean;
}

/** Толщина hit-test по Y, media px. */
const HIT_Y_TOLERANCE_MEDIA = 6;
/** Мин. длина сегмента для hit, media px. */
const HIT_MIN_WIDTH_MEDIA = 8;
/** Мин. длина линии на одном баре (только что детектнули), media px. */
const MIN_SEGMENT_WIDTH_MEDIA = 12;
/**
 * Светлее цвет при hover.
 */
function lightenIceColor(color: string): string {
  const match = color.match(/^#([0-9a-f]{6})$/i);
  if (match) {
    const n = parseInt(match[1], 16);
    const r = Math.min(255, ((n >> 16) & 0xff) + 30);
    const g = Math.min(255, ((n >> 8) & 0xff) + 30);
    const b = Math.min(255, (n & 0xff) + 30);
    return `rgb(${r}, ${g}, ${b})`;
  }
  return color;
}

class IceLevelSegmentsPaneRenderer implements IPrimitivePaneRenderer {
  private readonly _items: readonly IceLevelRenderItem[];

  constructor(items: readonly IceLevelRenderItem[]) {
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
        const color = item.hovered ? lightenIceColor(item.color) : item.color;
        const lineW = Math.max(1, (item.hovered ? 2.75 : 2) * pr);
        const capR = (item.hovered ? 4 : 3) * pr;

        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = lineW;
        ctx.lineCap = 'butt';
        ctx.setLineDash([1 * pr, 2 * pr]);
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(x1, y, capR, 0, Math.PI * 2);
        ctx.fill();
        if (x2 - x1 > capR * 2) {
          ctx.beginPath();
          ctx.arc(x2, y, capR * 0.85, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (item.label) {
          const fontPx = CHART_ICE_LABEL_FONT_SIZE * pr;
          ctx.font = `600 ${fontPx}px ui-sans-serif, system-ui, sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const padX = 3 * pr;
          const padY = 2 * pr;
          const metrics = ctx.measureText(item.label);
          const boxW = metrics.width + padX * 2;
          const boxH = fontPx + padY * 2;
          const boxX = x1;
          /** Центр ячейки по вертикали — ровно на цене ice. */
          const boxY = y - boxH / 2;
          /** Фон по кратности объёма, обводка — цвет стороны, без скругления. */
          ctx.fillStyle = item.labelBackgroundColor;
          ctx.fillRect(boxX, boxY, boxW, boxH);
          ctx.lineWidth = Math.max(1, 1.5 * pr);
          ctx.strokeStyle = color;
          ctx.strokeRect(boxX, boxY, boxW, boxH);

          ctx.fillStyle = CHART_ICE_LABEL_TEXT_COLOR;
          ctx.fillText(item.label, boxX + padX, boxY + boxH / 2);
        }
      }
    });
  }
}

class IceLevelSegmentsPaneView implements IPrimitivePaneView {
  private readonly _source: IceLevelSegmentsPrimitive;
  private _items: IceLevelRenderItem[] = [];

  constructor(source: IceLevelSegmentsPrimitive) {
    this._source = source;
  }

  update(): void {
    const items: IceLevelRenderItem[] = [];
    try {
      const chart = this._source.chart;
      const series = this._source.series;
      const timeScale = chart.timeScale();
      const hovered = this._source._hoveredIndex;

      this._source._segments.forEach((segment, segmentIndex) => {
        const x1 = timeScale.timeToCoordinate(segment.timeFrom);
        let x2 = timeScale.timeToCoordinate(segment.timeTo);
        const y = series.priceToCoordinate(segment.price);
        // Один бар / нет конца / координата уехала влево — всегда тянем вправо от старта.
        if (x1 == null || y == null) return;
        if (x2 == null || x2 <= x1 || Math.abs(x2 - x1) < MIN_SEGMENT_WIDTH_MEDIA) {
          x2 = (x1 + MIN_SEGMENT_WIDTH_MEDIA) as Coordinate;
        }
        items.push({
          x1,
          x2,
          y,
          color: segment.color,
          label: segment.label,
          labelBackgroundColor: segment.labelBackgroundColor ?? CHART_ICE_LABEL_BACKGROUND_COLOR,
          side: segment.side,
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
    return new IceLevelSegmentsPaneRenderer(this._items);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }
}

/**
 * Примитив: горизонтали ice V2 с подписью B/A у старта (как TV).
 */
export class IceLevelSegmentsPrimitive extends PluginBase implements ISeriesPrimitive<Time> {
  _segments: IceLevelSegment[] = [];
  /** Media-координаты для hit-test */
  _hitItems: IceLevelRenderItem[] = [];
  /** Индекс под курсором (−1 = нет) */
  _hoveredIndex = -1;
  /** Размер пункта с API (minstep); оставлен для совместимости API. */
  _pointSize = 1;
  /** Раньше — высота зоны; зоны под ice больше не рисуем. */
  _zonePoints = 0;
  private readonly _paneViews: IceLevelSegmentsPaneView[];

  constructor() {
    super();
    this._paneViews = [new IceLevelSegmentsPaneView(this)];
  }

  /**
   * Размер пункта с API (minstep).
   */
  setPointSize(pointSize: number | null | undefined): void {
    const next = pointSize != null && pointSize > 0 && Number.isFinite(pointSize) ? pointSize : 1;
    if (this._pointSize === next) return;
    this._pointSize = next;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Совместимость API: зоны под ice не рисуются.
   */
  setZonePoints(_points: number | null | undefined): void {
    /* no-op */
  }

  /**
   * Заменяет набор сегментов и перерисовывает.
   */
  setSegments(segments: readonly IceLevelSegment[]): void {
    this._segments = [...segments];
    this._hoveredIndex = -1;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Hit-test: ближайший сегмент.
   */
  hitTest(xMedia: number, yMedia: number): IceLevelSegment | null {
    const index = this.hitTestIndex(xMedia, yMedia);
    if (index < 0) return null;
    return this._segments[index] ?? null;
  }

  /**
   * Media-координаты центра сегмента.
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
