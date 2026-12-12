// @ts-nocheck
import { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Coordinate, ISeriesPrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, PrimitivePaneViewZOrder, Time, UTCTimestamp } from 'lightweight-charts';
import { PluginBase } from './plugin-base';
import { positionsBox } from './helpers/dimensions/positions';

/** Диапазон области профиля (время unix sec). */
export interface VolumeProfileRegionBox {
  /** Левая граница, sec */
  timeFromSec: number;
  /** Правая граница, sec */
  timeToSec: number;
  /** Нижняя цена */
  priceFrom: number;
  /** Верхняя цена */
  priceTo: number;
  /**
   * Media X левого края (если задан — приоритетнее timeToCoordinate).
   * Нужен для рамки правее последней свечи, где LWC не мапит время.
   */
  mediaXFrom?: number;
  /** Media X правого края */
  mediaXTo?: number;
}

/** Бин горизонтального объёма. */
export interface VolumeProfileRegionBin {
  /** Цена уровня */
  price: number;
  /** Покупки */
  buyQty: number;
  /** Продажи */
  sellQty: number;
  /** Сумма */
  totalQty: number;
}

/** Опции отрисовки профиля. */
export interface VolumeProfileRegionDrawOptions {
  /** Заливка области */
  fillColor: string;
  /** Обводка области */
  borderColor: string;
  /** Цвет покупок */
  buyColor: string;
  /** Цвет продаж */
  sellColor: string;
  /** Цвет POC */
  pocColor: string;
  /** Шаг цены (высота бина) */
  tick: number;
}

interface VolumeProfileBarRenderItem {
  y1: Coordinate;
  y2: Coordinate;
  xLeft: Coordinate;
  xRight: Coordinate;
  buyRatio: number;
  isPoc: boolean;
}

interface VolumeProfileFrameRender {
  x1: Coordinate;
  y1: Coordinate;
  x2: Coordinate;
  y2: Coordinate;
  bars: VolumeProfileBarRenderItem[];
}

const DEFAULT_OPTIONS: VolumeProfileRegionDrawOptions = {
  fillColor: 'rgba(139, 92, 246, 0.08)',
  borderColor: 'rgba(139, 92, 246, 0.55)',
  buyColor: 'rgba(34, 197, 94, 0.55)',
  sellColor: 'rgba(239, 68, 68, 0.55)',
  pocColor: 'rgba(250, 204, 21, 0.95)',
  tick: 1,
};

/**
 * Нормализует границы области.
 */
function normalizeBox(region: VolumeProfileRegionBox): VolumeProfileRegionBox {
  const timeFromSec = Math.min(region.timeFromSec, region.timeToSec);
  const timeToSec = Math.max(region.timeFromSec, region.timeToSec);
  const hasMedia =
    region.mediaXFrom != null &&
    region.mediaXTo != null &&
    Number.isFinite(region.mediaXFrom) &&
    Number.isFinite(region.mediaXTo);
  return {
    timeFromSec,
    timeToSec,
    priceFrom: Math.min(region.priceFrom, region.priceTo),
    priceTo: Math.max(region.priceFrom, region.priceTo),
    ...(hasMedia
      ? {
          mediaXFrom: Math.min(region.mediaXFrom as number, region.mediaXTo as number),
          mediaXTo: Math.max(region.mediaXFrom as number, region.mediaXTo as number),
        }
      : {}),
  };
}

class VolumeProfileRegionPaneRenderer implements IPrimitivePaneRenderer {
  private readonly _frame: VolumeProfileFrameRender | null;
  private readonly _options: VolumeProfileRegionDrawOptions;

  constructor(frame: VolumeProfileFrameRender | null, options: VolumeProfileRegionDrawOptions) {
    this._frame = frame;
    this._options = options;
  }

  draw(target: CanvasRenderingTarget2D): void {
    const frame = this._frame;
    if (!frame) return;
    target.useBitmapCoordinateSpace((scope) => {
      const ctx = scope.context;
      const hr = scope.horizontalPixelRatio;
      const vr = scope.verticalPixelRatio;
      const boxX = positionsBox(frame.x1, frame.x2, hr);
      const boxY = positionsBox(frame.y1, frame.y2, vr);

      ctx.fillStyle = this._options.fillColor;
      ctx.fillRect(boxX.position, boxY.position, boxX.length, boxY.length);

      ctx.strokeStyle = this._options.borderColor;
      ctx.lineWidth = Math.max(1, Math.round(1.5 * Math.min(hr, vr)));
      ctx.strokeRect(
        boxX.position + 0.5,
        boxY.position + 0.5,
        Math.max(0, boxX.length - 1),
        Math.max(0, boxY.length - 1),
      );

      const maxBarBitmap = Math.max(1, Math.floor(boxX.length * 0.88));
      const xRight = boxX.position + boxX.length;
      const regionW = Math.max(1, Math.abs(frame.x2 - frame.x1));

      for (const bar of frame.bars) {
        const yBox = positionsBox(bar.y1, bar.y2, vr);
        const gap = Math.max(0, Math.round(0.5 * vr));
        const barH = Math.max(1, yBox.length - gap);
        const y = yBox.position + Math.floor((yBox.length - barH) / 2);
        const mediaW = Math.abs(bar.xRight - bar.xLeft);
        const widthBitmap = Math.max(1, Math.round((mediaW / regionW) * maxBarBitmap));
        const buyW = Math.round(widthBitmap * Math.min(1, Math.max(0, bar.buyRatio)));
        const sellW = Math.max(0, widthBitmap - buyW);
        const x0 = xRight - widthBitmap;

        if (buyW > 0) {
          ctx.fillStyle = this._options.buyColor;
          ctx.fillRect(x0, y, buyW, barH);
        }
        if (sellW > 0) {
          ctx.fillStyle = this._options.sellColor;
          ctx.fillRect(x0 + buyW, y, sellW, barH);
        }
        // POC: только обводка — зелёный/красный внутри остаются видны.
        if (bar.isPoc) {
          ctx.strokeStyle = this._options.pocColor;
          ctx.lineWidth = Math.max(1, Math.round(1.25 * Math.min(hr, vr)));
          ctx.strokeRect(x0 + 0.5, y + 0.5, Math.max(0, widthBitmap - 1), Math.max(0, barH - 1));
        }
      }
    });
  }
}

class VolumeProfileRegionPaneView implements IPrimitivePaneView {
  private readonly _source: VolumeProfileRegionPrimitive;
  private _frame: VolumeProfileFrameRender | null = null;

  constructor(source: VolumeProfileRegionPrimitive) {
    this._source = source;
  }

  update(): void {
    const region = this._source._region;
    if (!region) {
      this._frame = null;
      return;
    }
    try {
      const chart = this._source.chart;
      const series = this._source.series;
      const safe = normalizeBox(region);
      const timeScale = chart.timeScale();
      const y1 = series.priceToCoordinate(safe.priceTo);
      const y2 = series.priceToCoordinate(safe.priceFrom);
      if (y1 == null || y2 == null) {
        this._frame = null;
        return;
      }
      let xLeft: Coordinate | null =
        safe.mediaXFrom != null && Number.isFinite(safe.mediaXFrom)
          ? (safe.mediaXFrom as Coordinate)
          : timeScale.timeToCoordinate(safe.timeFromSec as UTCTimestamp);
      let xRight: Coordinate | null =
        safe.mediaXTo != null && Number.isFinite(safe.mediaXTo)
          ? (safe.mediaXTo as Coordinate)
          : timeScale.timeToCoordinate(safe.timeToSec as UTCTimestamp);
      // Fallback: logical+1 от левого края / известной точки.
      if (xLeft == null && xRight != null) {
        const logical = timeScale.coordinateToLogical(xRight);
        if (logical != null) {
          xLeft = timeScale.logicalToCoordinate(logical - 1);
        }
      }
      if (xRight == null && xLeft != null) {
        const logical = timeScale.coordinateToLogical(xLeft);
        if (logical != null) {
          xRight = timeScale.logicalToCoordinate(logical + 1);
        }
      }
      if (xLeft == null || xRight == null) {
        this._frame = null;
        return;
      }
      const x1 = Math.min(xLeft, xRight) as Coordinate;
      const x2 = Math.max(xLeft, xRight) as Coordinate;

      const bins = this._source._bins;
      let maxTotal = 0;
      let pocPrice = bins[0]?.price ?? 0;
      for (const bin of bins) {
        if (bin.totalQty > maxTotal) {
          maxTotal = bin.totalQty;
          pocPrice = bin.price;
        }
      }

      const regionRight = Math.max(x1, x2);
      const regionW = Math.max(1, Math.abs(x2 - x1));
      const tick = this._source._options.tick > 0 ? this._source._options.tick : 1;
      const bars: VolumeProfileBarRenderItem[] = [];

      if (maxTotal > 0) {
        const minBarMediaH = 3;
        for (const bin of bins) {
          const half = tick / 2;
          let yTop = series.priceToCoordinate(bin.price + half);
          let yBot = series.priceToCoordinate(bin.price - half);
          if (yTop == null || yBot == null) continue;
          // Тик на мелком масштабе даёт 1px — раздуваем полоску, чтобы buy/sell были видны.
          const rawH = Math.abs((yBot as number) - (yTop as number));
          if (rawH < minBarMediaH) {
            const mid = ((yTop as number) + (yBot as number)) / 2;
            const halfPx = minBarMediaH / 2;
            yTop = (mid - halfPx) as Coordinate;
            yBot = (mid + halfPx) as Coordinate;
          }
          const frac = bin.totalQty / maxTotal;
          const barW = regionW * 0.88 * frac;
          const buyRatio = bin.totalQty > 0 ? bin.buyQty / bin.totalQty : 0;
          bars.push({
            y1: yTop,
            y2: yBot,
            xLeft: (regionRight - barW) as Coordinate,
            xRight: regionRight as Coordinate,
            buyRatio,
            isPoc: bin.price === pocPrice,
          });
        }
      }

      this._frame = { x1, y1, x2, y2, bars };
    } catch {
      this._frame = null;
    }
  }

  renderer(): IPrimitivePaneRenderer {
    return new VolumeProfileRegionPaneRenderer(this._frame, this._source._options);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }
}

/**
 * Примитив: область Fixed Range + горизонтальные объёмы buy/sell.
 */
export class VolumeProfileRegionPrimitive extends PluginBase implements ISeriesPrimitive<Time> {
  _region: VolumeProfileRegionBox | null = null;
  _bins: VolumeProfileRegionBin[] = [];
  _options: VolumeProfileRegionDrawOptions;
  private readonly _paneViews: VolumeProfileRegionPaneView[];

  constructor(options: Partial<VolumeProfileRegionDrawOptions> = {}) {
    super();
    this._options = { ...DEFAULT_OPTIONS, ...options };
    this._paneViews = [new VolumeProfileRegionPaneView(this)];
  }

  /**
   * Задаёт область и бины профиля.
   */
  setProfile(
    region: VolumeProfileRegionBox | null,
    bins: readonly VolumeProfileRegionBin[],
    tick?: number,
  ): void {
    this._region = region ? normalizeBox(region) : null;
    this._bins = [...bins];
    if (tick != null && tick > 0) {
      this._options = { ...this._options, tick };
    }
    this.updateAllViews();
    this.requestUpdate();
  }

  updateAllViews(): void {
    this._paneViews.forEach((view) => view.update());
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }
}
