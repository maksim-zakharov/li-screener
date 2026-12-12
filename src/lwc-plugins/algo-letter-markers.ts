// @ts-nocheck
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Coordinate, ISeriesPrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, PrimitivePaneViewZOrder, Time } from 'lightweight-charts';
import { TWAP_INACTIVE_DOT_OPACITY } from '../components/TWChart/modules/chart-bar-marks/chart-bar-marks';
import {
  CHART_TWAP_DOT_BAR_OFFSET_PX,
  CHART_TWAP_DOT_RADIUS_PX,
} from '../components/TWChart/modules/chart-twap-dots-canvas/chart-twap-dots-canvas';
import { withAlpha } from '../components/tw-chart-theme';
import { PluginBase } from './plugin-base';

/** Удар внутри маркера. */
export interface AlgoLetterMarkerHit {
  /** Время, ms */
  timeMs: number;
  /** Объём */
  volume: number;
  /** Сторона */
  side: 'buy' | 'sell';
  /** Мин. цена кластера (крупные) */
  minPrice?: number;
  /** Макс. цена кластера (крупные) */
  maxPrice?: number;
  /** Текст причины (стратегия SI Ice) */
  label?: string;
  /** PnL в пунктах (выход стратегии) */
  pnl?: number;
}

/** Буква маркера: L/S алгос, X — выход стратегии. */
export type AlgoLetterMarkerLetter = 'L' | 'S' | 'X';

/** Форма маркера: точка TWAP / круг sizes / стрелка стратегии. */
export type AlgoLetterMarkerShape = 'dot' | 'circle' | 'arrowUp' | 'arrowDown';

/** Точка маркера L/S/X. */
export interface AlgoLetterMarkerPoint {
  /** Время бара */
  time: Time;
  /** Цена привязки (high/low бара или точная цена сделки) */
  price: number;
  /** aboveBar / belowBar — отступ от бара; atPrice — точно по цене */
  position: 'aboveBar' | 'belowBar' | 'atPrice';
  /** Буква внутри круга (для circle) */
  letter: AlgoLetterMarkerLetter;
  /** Форма: по умолчанию circle; TWAP — dot */
  shape?: AlgoLetterMarkerShape;
  /** Заливка круга / точки */
  fillColor: string;
  /** Цвет буквы / обводки */
  textColor: string;
  /** Источник (алгос / крупная / стратегия / squeeze) */
  source?: 'algo' | 'largeTrade' | 'strategy' | 'squeeze';
  /** Для strategy: вход или выход */
  strategyKind?: 'entry' | 'exit';
  /** Для strategy: id сделки (вход+выход → пунктир) */
  tradeId?: string;
  /** TWAP: false → полупрозрачная точка */
  active?: boolean;
  /** Удары, связанные в этот бар */
  hits: AlgoLetterMarkerHit[];
}

interface AlgoLetterMarkerRenderItem {
  x: Coordinate;
  y: Coordinate;
  letter: AlgoLetterMarkerLetter;
  shape: AlgoLetterMarkerShape;
  fillColor: string;
  textColor: string;
  /** 0–1 для точки TWAP */
  opacity: number;
  /** Индекс в _markers */
  markerIndex: number;
  /** Подсветка при hover */
  hovered: boolean;
}

interface AlgoLetterLinkRenderItem {
  x1: Coordinate;
  y1: Coordinate;
  x2: Coordinate;
  y2: Coordinate;
  color: string;
}

/** Радиус круга sizes в media px. */
export const ALGO_LETTER_MARKER_RADIUS_MEDIA = 8;
/** Радиус точки TWAP (как TV canvas). */
export const ALGO_TWAP_DOT_RADIUS_MEDIA = CHART_TWAP_DOT_RADIUS_PX;
/** Отступ точки TWAP от high/low. */
export const ALGO_TWAP_DOT_BAR_OFFSET_MEDIA = CHART_TWAP_DOT_BAR_OFFSET_PX;
/** Отступ круга от high/low бара. */
const MARKER_GAP_MEDIA = 4;
/** Радиус hit-test круга (чуть больше отрисовки). */
const HIT_TEST_RADIUS_MEDIA = 12;
/** Радиус hit-test точки TWAP (чуть больше визуала для клика). */
const HIT_TEST_DOT_RADIUS_MEDIA = 6;

/**
 * Делает заливку светлее для hover (поднимает alpha к 0.7).
 */
function lightenMarkerFill(fillColor: string): string {
  const match = fillColor.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!match) return fillColor;
  const r = match[1];
  const g = match[2];
  const b = match[3];
  const a = Math.min(0.72, Math.max(0.55, Number(match[4] ?? 1) + 0.28));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

class AlgoLetterMarkersPaneRenderer implements IPrimitivePaneRenderer {
  private readonly _items: readonly AlgoLetterMarkerRenderItem[];
  private readonly _links: readonly AlgoLetterLinkRenderItem[];

  constructor(
    items: readonly AlgoLetterMarkerRenderItem[],
    links: readonly AlgoLetterLinkRenderItem[],
  ) {
    this._items = items;
    this._links = links;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useBitmapCoordinateSpace((scope) => {
      const ctx = scope.context;
      const hr = scope.horizontalPixelRatio;
      const vr = scope.verticalPixelRatio;
      const pr = Math.min(hr, vr);
      const baseRadius = ALGO_LETTER_MARKER_RADIUS_MEDIA * pr;
      const dotRadius = ALGO_TWAP_DOT_RADIUS_MEDIA * pr;

      for (const link of this._links) {
        ctx.beginPath();
        ctx.strokeStyle = link.color;
        ctx.lineWidth = Math.max(1, 1.25 * pr);
        ctx.setLineDash([4 * pr, 3 * pr]);
        ctx.moveTo(link.x1 * hr, link.y1 * vr);
        ctx.lineTo(link.x2 * hr, link.y2 * vr);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      for (const item of this._items) {
        const cx = item.x * hr;
        const cy = item.y * vr;

        if (item.shape === 'dot') {
          const opacity = item.hovered
            ? Math.min(1, item.opacity + 0.2)
            : item.opacity;
          const fill =
            opacity < 1 ? withAlpha(item.fillColor, opacity) : item.fillColor;
          const strokeAlpha = 0.35 * Math.min(1, Math.max(0, opacity));
          const radius = item.hovered ? dotRadius * 1.2 : dotRadius;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = `rgba(0,0,0,${strokeAlpha})`;
          ctx.lineWidth = Math.max(1, pr);
          ctx.stroke();
          continue;
        }

        const fill = item.hovered ? lightenMarkerFill(item.fillColor) : item.fillColor;
        ctx.fillStyle = fill;
        ctx.strokeStyle = item.textColor;
        ctx.lineWidth = Math.max(1, hr * (item.hovered ? 1.1 : 0.75));

        if (item.shape === 'arrowUp' || item.shape === 'arrowDown') {
          const halfW = (item.hovered ? 7 : 6) * hr;
          const height = (item.hovered ? 12 : 10) * vr;
          ctx.beginPath();
          if (item.shape === 'arrowUp') {
            // Остриё на цене (cy), тело ниже
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx - halfW, cy + height);
            ctx.lineTo(cx + halfW, cy + height);
          } else {
            // Остриё на цене (cy), тело выше
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx - halfW, cy - height);
            ctx.lineTo(cx + halfW, cy - height);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          continue;
        }

        const radius = item.hovered ? baseRadius * 1.15 : baseRadius;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = item.textColor;
        ctx.font = `bold ${Math.round((item.hovered ? 11 : 10) * pr)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.letter, cx, cy + vr * 0.3);
      }
    });
  }
}

class AlgoLetterMarkersPaneView implements IPrimitivePaneView {
  private readonly _source: AlgoLetterMarkersPrimitive;
  private _items: AlgoLetterMarkerRenderItem[] = [];
  private _links: AlgoLetterLinkRenderItem[] = [];

  constructor(source: AlgoLetterMarkersPrimitive) {
    this._source = source;
  }

  update(): void {
    const items: AlgoLetterMarkerRenderItem[] = [];
    const links: AlgoLetterLinkRenderItem[] = [];
    try {
      const chart = this._source.chart;
      const series = this._source.series;
      const timeScale = chart.timeScale();
      const circleGap = MARKER_GAP_MEDIA + ALGO_LETTER_MARKER_RADIUS_MEDIA;
      const hovered = this._source._hoveredIndex;

      const coordsByIndex = new Map<number, { x: Coordinate; y: Coordinate }>();

      this._source._markers.forEach((marker, markerIndex) => {
        const x = timeScale.timeToCoordinate(marker.time);
        const yPrice = series.priceToCoordinate(marker.price);
        if (x == null || yPrice == null) return;
        const shape = marker.shape ?? (marker.source === 'algo' ? 'dot' : 'circle');
        const gap =
          shape === 'dot' ? ALGO_TWAP_DOT_BAR_OFFSET_MEDIA : circleGap;
        const y =
          marker.position === 'atPrice'
            ? yPrice
            : marker.position === 'aboveBar'
              ? ((yPrice - gap) as Coordinate)
              : ((yPrice + gap) as Coordinate);
        coordsByIndex.set(markerIndex, { x, y });
        items.push({
          x,
          y,
          letter: marker.letter,
          shape,
          fillColor: marker.fillColor,
          textColor: marker.textColor,
          opacity:
            shape === 'dot' && marker.active === false
              ? TWAP_INACTIVE_DOT_OPACITY
              : 1,
          markerIndex,
          hovered: hovered === markerIndex,
        });
      });

      const byTrade = new Map<string, { entry?: number; exit?: number; color: string }>();
      this._source._markers.forEach((marker, markerIndex) => {
        if (marker.source !== 'strategy' || !marker.tradeId) return;
        if (!coordsByIndex.has(markerIndex)) return;
        let pair = byTrade.get(marker.tradeId);
        if (!pair) {
          pair = { color: marker.textColor };
          byTrade.set(marker.tradeId, pair);
        }
        if (marker.strategyKind === 'entry') pair.entry = markerIndex;
        else if (marker.strategyKind === 'exit') pair.exit = markerIndex;
      });

      for (const pair of byTrade.values()) {
        if (pair.entry == null || pair.exit == null) continue;
        const a = coordsByIndex.get(pair.entry);
        const b = coordsByIndex.get(pair.exit);
        if (!a || !b) continue;
        links.push({
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          color: pair.color,
        });
      }
    } catch {
      // ещё не attached
    }
    /** Крупные сделки последними — поверх точек TWAP на том же баре. */
    const paintItems = [
      ...items.filter((item) => this._source._markers[item.markerIndex]?.source !== 'largeTrade'),
      ...items.filter((item) => this._source._markers[item.markerIndex]?.source === 'largeTrade'),
    ];
    this._items = paintItems;
    this._links = links;
    this._source._hitItems = paintItems;
  }

  renderer(): IPrimitivePaneRenderer {
    return new AlgoLetterMarkersPaneRenderer(this._items, this._links);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }
}

/**
 * Примитив: TWAP-точки и буквы L/S (sizes) / стрелки стратегии у бара.
 */
export class AlgoLetterMarkersPrimitive extends PluginBase implements ISeriesPrimitive<Time> {
  _markers: AlgoLetterMarkerPoint[] = [];
  /** Последние media-координаты для hit-test */
  _hitItems: AlgoLetterMarkerRenderItem[] = [];
  /** Индекс маркера под курсором (−1 = нет) */
  _hoveredIndex = -1;
  private readonly _paneViews: AlgoLetterMarkersPaneView[];

  constructor() {
    super();
    this._paneViews = [new AlgoLetterMarkersPaneView(this)];
  }

  /**
   * Заменяет набор маркеров и перерисовывает.
   */
  setMarkers(markers: readonly AlgoLetterMarkerPoint[]): void {
    this._markers = [...markers];
    this._hoveredIndex = -1;
    this.updateAllViews();
    this.requestUpdate();
  }

  /**
   * Hit-test по media-координатам клика на панели.
   */
  hitTest(xMedia: number, yMedia: number): AlgoLetterMarkerPoint | null {
    const index = this.hitTestIndex(xMedia, yMedia);
    if (index < 0) return null;
    return this._markers[index] ?? null;
  }

  /**
   * Media-координаты центра маркера (для якоря тултипа).
   */
  getHitCoordinates(markerIndex: number): { x: number; y: number } | null {
    const item = this._hitItems.find((h) => h.markerIndex === markerIndex);
    if (!item) return null;
    return { x: item.x, y: item.y };
  }

  /**
   * Индекс маркера под курсором (−1 если нет).
   */
  hitTestIndex(xMedia: number, yMedia: number): number {
    let bestIndex = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const item of this._hitItems) {
      const hitR =
        item.shape === 'dot' ? HIT_TEST_DOT_RADIUS_MEDIA : HIT_TEST_RADIUS_MEDIA;
      const r2 = hitR * hitR;
      const dx = item.x - xMedia;
      const dy = item.y - yMedia;
      const dist = dx * dx + dy * dy;
      if (dist > r2 || dist > bestDist) continue;
      bestIndex = item.markerIndex;
      bestDist = dist;
    }
    return bestIndex;
  }

  /**
   * Подсветка маркера при hover; возвращает true если состояние изменилось.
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
