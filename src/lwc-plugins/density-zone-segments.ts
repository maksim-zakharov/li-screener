// @ts-nocheck
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Coordinate, ISeriesPrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, PrimitivePaneViewZOrder, Time } from 'lightweight-charts';
import {
  CHART_DENSITY_ZONE_BAR_TRANSPARENCY,
  CHART_DENSITY_ZONE_TRANSPARENCY,
  DENSITY_ZONE_BAR_HALF_TICK,
  formatDensityZoneVolumeLabel,
  pickDensityZoneHistogramLevels,
  resolveDensityZoneSideColor,
} from '../components/TWChart/modules/chart-density-zone-overlays/chart-density-zone-overlays';
import {
  CHART_ICE_LABEL_FONT_SIZE,
  CHART_ICE_LABEL_TEXT_COLOR,
  resolveChartIceLabelBackgroundColor,
} from '../components/TWChart/modules/chart-ice-overlays/chart-ice-overlays';
import { withAlpha } from '../components/tw-chart-theme';
import { PluginBase } from './plugin-base';

/** Уровень гистограммы внутри группы. */
export interface DensityZoneSegmentLevel {
  /** Цена */
  price: number;
  /** Объём */
  volume: number;
}

/** Сегмент группы плотностей на LWC (как TV rectangle + гистограмма). */
export interface DensityZoneSegment {
  /** Старт, sec */
  timeFrom: Time;
  /** Конец, sec */
  timeTo: Time;
  /** Нижняя цена */
  minPrice: number;
  /** Верхняя цена */
  maxPrice: number;
  /** Сторона */
  side: 'bid' | 'ask';
  /** Пиковый объём группы */
  volume: number;
  /** Подпись объёма */
  label: string;
  /** Фон лейбла */
  labelBackgroundColor: string;
  /** Уровни для горизонтальных баров */
  levels: readonly DensityZoneSegmentLevel[];
  /** Появление, ms */
  appearedAtMs: number;
  /** Конец, ms */
  endMs: number;
  /** Активна */
  active: boolean;
}

interface DensityZoneRenderItem {
  x1: Coordinate;
  x2: Coordinate;
  yHigh: Coordinate;
  yLow: Coordinate;
  color: string;
  fill: string;
  barFill: string;
  label: string;
  labelBackgroundColor: string;
  levels: readonly { y: Coordinate; volume: number }[];
  maxLevelVolume: number;
  segmentIndex: number;
  hovered: boolean;
}

/** Мин. ширина сегмента, media px. */
const MIN_SEGMENT_WIDTH_MEDIA = 8;
/** Hit-pad вокруг прямоугольника. */
const HIT_PAD_MEDIA = 3;

/**
 * TV transparency 0–100 → alpha.
 */
function tvTransparencyToAlpha(transparency: number): number {
  if (!(Number.isFinite(transparency))) return 0.28;
  return Math.max(0, Math.min(1, 1 - transparency / 100));
}

class DensityZoneSegmentsPaneRenderer implements IPrimitivePaneRenderer {
  private readonly _items: readonly DensityZoneRenderItem[];

  constructor(items: readonly DensityZoneRenderItem[]) {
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
        if (!(x2 > x1)) continue;
        const yTop = Math.min(item.yHigh, item.yLow) * vr;
        const yBot = Math.max(item.yHigh, item.yLow) * vr;
        const h = Math.max(1, yBot - yTop);
        const w = x2 - x1;

        ctx.fillStyle = item.fill;
        ctx.fillRect(x1, yTop, w, h);
        ctx.strokeStyle = item.hovered ? withAlpha(item.color, 0.95) : item.color;
        ctx.lineWidth = Math.max(1, (item.hovered ? 1.75 : 1.25) * pr);
        ctx.strokeRect(x1, yTop, w, h);

        if (item.levels.length > 0 && item.maxLevelVolume > 0) {
          const halfTickPx = Math.max(1, Math.abs(item.yHigh - item.yLow) * vr * 0.02);
          for (const level of item.levels) {
            const barW = Math.max(2 * pr, (level.volume / item.maxLevelVolume) * w * 0.92);
            const y = level.y * vr;
            const barH = Math.max(1, halfTickPx * 2);
            ctx.fillStyle = item.barFill;
            ctx.fillRect(x1, y - barH / 2, barW, barH);
          }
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
          const boxX = x1 + 2 * pr;
          const boxY = yTop + 2 * pr;
          ctx.fillStyle = item.labelBackgroundColor;
          ctx.fillRect(boxX, boxY, boxW, boxH);
          ctx.lineWidth = Math.max(1, 1.25 * pr);
          ctx.strokeStyle = item.color;
          ctx.strokeRect(boxX, boxY, boxW, boxH);
          ctx.fillStyle = CHART_ICE_LABEL_TEXT_COLOR;
          ctx.fillText(item.label, boxX + padX, boxY + boxH / 2);
        }
      }
    });
  }
}

class DensityZoneSegmentsPaneView implements IPrimitivePaneView {
  private readonly _source: DensityZoneSegmentsPrimitive;
  private _items: DensityZoneRenderItem[] = [];

  constructor(source: DensityZoneSegmentsPrimitive) {
    this._source = source;
  }

  update(): void {
    const items: DensityZoneRenderItem[] = [];
    try {
      const chart = this._source.chart;
      const series = this._source.series;
      const timeScale = chart.timeScale();
      const hovered = this._source._hoveredIndex;
      const fillAlpha = tvTransparencyToAlpha(CHART_DENSITY_ZONE_TRANSPARENCY);
      const barAlpha = tvTransparencyToAlpha(CHART_DENSITY_ZONE_BAR_TRANSPARENCY);

      this._source._segments.forEach((segment, segmentIndex) => {
        const x1 = timeScale.timeToCoordinate(segment.timeFrom);
        let x2 = timeScale.timeToCoordinate(segment.timeTo);
        let low = Math.min(segment.minPrice, segment.maxPrice);
        let high = Math.max(segment.minPrice, segment.maxPrice);
        if (high === low) {
          low -= DENSITY_ZONE_BAR_HALF_TICK;
          high += DENSITY_ZONE_BAR_HALF_TICK;
        }
        const yHigh = series.priceToCoordinate(high);
        const yLow = series.priceToCoordinate(low);
        if (x1 == null || yHigh == null || yLow == null) return;
        if (x2 == null || x2 <= x1 || Math.abs(x2 - x1) < MIN_SEGMENT_WIDTH_MEDIA) {
          x2 = (x1 + MIN_SEGMENT_WIDTH_MEDIA) as Coordinate;
        }
        const color = resolveDensityZoneSideColor(segment.side);
        const levels: { y: Coordinate; volume: number }[] = [];
        let maxLevelVolume = 0;
        for (const level of segment.levels) {
          if (!(level.price > 0) || !(level.volume > 0)) continue;
          const y = series.priceToCoordinate(level.price);
          if (y == null) continue;
          levels.push({ y, volume: level.volume });
          if (level.volume > maxLevelVolume) maxLevelVolume = level.volume;
        }
        items.push({
          x1,
          x2,
          yHigh,
          yLow,
          color,
          fill: withAlpha(color, fillAlpha),
          barFill: withAlpha(color, barAlpha),
          label: segment.label || formatDensityZoneVolumeLabel(segment.volume),
          labelBackgroundColor: segment.labelBackgroundColor,
          levels,
          maxLevelVolume,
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
    return new DensityZoneSegmentsPaneRenderer(this._items);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'normal';
  }
}

/**
 * Примитив: группы плотностей (стены + размазанные) как на TV.
 */
export class DensityZoneSegmentsPrimitive extends PluginBase implements ISeriesPrimitive<Time> {
  _segments: DensityZoneSegment[] = [];
  _hitItems: DensityZoneRenderItem[] = [];
  _hoveredIndex = -1;
  private readonly _paneViews: DensityZoneSegmentsPaneView[];

  constructor() {
    super();
    this._paneViews = [new DensityZoneSegmentsPaneView(this)];
  }

  /**
   * Заменяет набор сегментов.
   */
  setSegments(segments: readonly DensityZoneSegment[]): void {
    this._segments = [...segments];
    this._hoveredIndex = -1;
    this.updateAllViews();
    this.requestUpdate();
  }

  hitTest(xMedia: number, yMedia: number): DensityZoneSegment | null {
    const index = this.hitTestIndex(xMedia, yMedia);
    if (index < 0) return null;
    return this._segments[index] ?? null;
  }

  getHitCoordinates(segmentIndex: number): { x: number; y: number } | null {
    const item = this._hitItems.find((h) => h.segmentIndex === segmentIndex);
    if (!item) return null;
    const left = Math.min(item.x1, item.x2);
    const right = Math.max(item.x1, item.x2);
    const top = Math.min(item.yHigh, item.yLow);
    const bot = Math.max(item.yHigh, item.yLow);
    return { x: (left + right) / 2, y: (top + bot) / 2 };
  }

  hitTestIndex(xMedia: number, yMedia: number): number {
    let bestIndex = -1;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const item of this._hitItems) {
      const left = Math.min(item.x1, item.x2) - HIT_PAD_MEDIA;
      const right = Math.max(item.x1, item.x2) + HIT_PAD_MEDIA;
      const top = Math.min(item.yHigh, item.yLow) - HIT_PAD_MEDIA;
      const bot = Math.max(item.yHigh, item.yLow) + HIT_PAD_MEDIA;
      if (xMedia < left || xMedia > right || yMedia < top || yMedia > bot) continue;
      const cx = (left + right) / 2;
      const cy = (top + bot) / 2;
      const score = Math.abs(xMedia - cx) + Math.abs(yMedia - cy);
      if (score >= bestScore) continue;
      bestIndex = item.segmentIndex;
      bestScore = score;
    }
    return bestIndex;
  }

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

/**
 * Собирает уровни гистограммы для сегмента (крупнейшие).
 */
export function buildDensityZoneSegmentLevels(
  levels: readonly DensityZoneSegmentLevel[] | null | undefined,
): DensityZoneSegmentLevel[] {
  return pickDensityZoneHistogramLevels(levels ?? []).map((level) => ({
    price: level.price,
    volume: level.volume,
  }));
}

/**
 * Фон лейбла группы: ≥2× порога — фиолетовый.
 */
export function resolveDensityZoneSegmentLabelBackground(
  volume: number,
  minVolume: number,
): string {
  return resolveChartIceLabelBackgroundColor(volume, minVolume);
}
