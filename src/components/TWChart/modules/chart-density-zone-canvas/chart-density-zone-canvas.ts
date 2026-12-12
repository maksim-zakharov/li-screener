// @ts-nocheck
import type { AlorServerDensityZone } from '../../../../api/private-ws/alor-moex.ws-client';
import {
  CHART_DENSITY_ZONE_BAR_TRANSPARENCY,
  CHART_DENSITY_ZONE_TRANSPARENCY,
  DENSITY_ZONE_BAR_HALF_TICK,
  MAX_DENSITY_ZONE_OVERLAYS,
  applyDensityZoneVolumeBandsToSegments,
  buildDensityZoneStairSegments,
  filterDensityZonesForChart,
  formatDensityZoneTooltip,
  formatDensityZoneVolumeLabel,
  mergeAdjacentDensityZones,
  pickDensityZoneHistogramLevels,
  resolveDensityZoneActiveEndSec,
  resolveDensityZoneSideColor,
  takeLargestDensityZones,
  type DensityZoneStairBar,
  type DensityZoneStairSegment,
} from '../chart-density-zone-overlays/chart-density-zone-overlays';
import {
  densityZoneBarHalfTick,
  densityZoneMergeGapPrice,
  densityZoneStairTick,
} from '../chart-density-zone-settings/chart-density-zone-settings';
import {
  CHART_ICE_LABEL_FONT_SIZE,
  CHART_ICE_LABEL_TEXT_COLOR,
  resolveChartIceLabelBackgroundColor,
} from '../chart-ice-overlays/chart-ice-overlays';
import type { ChartPlotAreaRect } from '../../../instrument-trade-markers-overlay';
import { timeToCoordinate } from '../../../instrument-trade-markers-overlay';
import type { TrendlineClickHit } from '../../types';
import { withAlpha } from '../../../tw-chart-theme';

/** Уровень гистограммы внутри зоны. */
export interface ChartDensityZoneCanvasLevel {
  /** Цена */
  price: number;
  /** Объём */
  volume: number;
}

/** Модель одной зоны для canvas (сегменты склеены в path при paint). */
export interface ChartDensityZonePaintModel {
  /** Стабильный id */
  id: string;
  /** bid | ask */
  side: 'bid' | 'ask';
  /** Цвет стороны */
  color: string;
  /** Подпись объёма */
  volumeLabel: string;
  /** Фон лейбла */
  labelBackgroundColor: string;
  /** Текст pinned-тултипа по клику */
  tooltip: string;
  /** Сегменты stair / один прямоугольник */
  segments: DensityZoneStairSegment[];
  /** Уровни гистограммы (клип при paint по сегменту) */
  levels: ChartDensityZoneCanvasLevel[];
  /** Полувысота бара гистограммы в цене (minstep×0.45) */
  barHalfTick: number;
}

/**
 * TV transparency 0–100 → CSS alpha.
 */
export function densityZoneTvTransparencyToAlpha(transparency: number): number {
  if (!(Number.isFinite(transparency))) return 0.28;
  return Math.max(0, Math.min(1, 1 - transparency / 100));
}

/**
 * Зоны → paint-модели для canvas (без TV shapes).
 */
export function buildChartDensityZonePaintModels(params: {
  /** Зоны с сервера */
  items: readonly AlorServerDensityZone[];
  /** Тикер ячейки */
  chartTicker: string;
  /** Мин. сумма объёма */
  minVolume?: number;
  /** Сейчас, ms */
  nowMs?: number;
  /** Лимит зон */
  maxOverlays?: number;
  /** Зазор склейки */
  mergeGapPoints?: number;
  /** Длительность свечи */
  barSec?: number;
  /** Stair-clip */
  stairClip?: boolean;
  /** OHLC */
  bars?: readonly DensityZoneStairBar[];
}): ChartDensityZonePaintModel[] {
  const { items, chartTicker } = params;
  const nowMs = params.nowMs ?? Date.now();
  const barSec = params.barSec ?? 60;
  const stairClip = params.stairClip === true;
  const bars = params.bars ?? [];
  const volumeFloor = params.minVolume ?? 0;
  const filtered = takeLargestDensityZones(
    mergeAdjacentDensityZones(
      filterDensityZonesForChart(items, chartTicker, volumeFloor, nowMs),
      params.mergeGapPoints ?? densityZoneMergeGapPrice(chartTicker),
      nowMs,
      barSec,
    ),
    params.maxOverlays ?? MAX_DENSITY_ZONE_OVERLAYS,
  );
  if (filtered.length === 0 || !chartTicker.trim()) return [];

  const stairTick = densityZoneStairTick(chartTicker);
  const barHalf = densityZoneBarHalfTick(chartTicker);
  const models: ChartDensityZonePaintModel[] = [];
  for (const zone of filtered) {
    const startSec = Math.floor(zone.appearedAtMs / 1000);
    let endSec: number;
    if (zone.active === true || !(zone.finishedAtMs != null && zone.finishedAtMs > 0)) {
      endSec = resolveDensityZoneActiveEndSec(nowMs, startSec);
    } else {
      endSec = Math.floor(zone.finishedAtMs / 1000);
      if (!(endSec > startSec)) endSec = startSec + 1;
    }
    const low = Math.min(zone.minPrice, zone.maxPrice);
    const high = Math.max(zone.minPrice, zone.maxPrice);
    const isAsk = String(zone.side).toLowerCase() === 'ask';
    const side: 'bid' | 'ask' = isAsk ? 'ask' : 'bid';
    const color = resolveDensityZoneSideColor(side);
    const stairSegments =
      stairClip && bars.length > 0
        ? buildDensityZoneStairSegments({
            side,
            minPrice: low,
            maxPrice: high,
            startSec,
            endSec,
            bars,
            barSec,
            tick: stairTick,
          })
        : [{ startSec, endSec, low, high }];
    const segments = applyDensityZoneVolumeBandsToSegments(
      stairSegments,
      zone.levels,
      barHalf,
    );
    if (segments.length === 0) continue;
    const levels = pickDensityZoneHistogramLevels(zone.levels).map((level) => ({
      price: level.price,
      volume: level.volume,
    }));
    models.push({
      id: `density-zone:${side}:${zone.appearedAtMs}:${low}:${high}`,
      side,
      color,
      volumeLabel: formatDensityZoneVolumeLabel(zone.volume),
      labelBackgroundColor: resolveChartIceLabelBackgroundColor(zone.volume, volumeFloor),
      tooltip: formatDensityZoneTooltip(zone),
      segments,
      levels,
      barHalfTick: barHalf,
    });
  }
  return models;
}

/**
 * Hit-targets для mouse_down (как TV clickTooltip у rectangle).
 * По одному hit на сегмент stair — клик по «остатку» зоны.
 */
export function buildDensityZoneCanvasClickHits(
  models: readonly ChartDensityZonePaintModel[],
): TrendlineClickHit[] {
  const out: TrendlineClickHit[] = [];
  for (const model of models) {
    const tip = model.tooltip.trim();
    if (!tip) continue;
    for (const seg of model.segments) {
      if (!(seg.endSec > seg.startSec)) continue;
      const isAsk = model.side === 'ask';
      out.push({
        id: `${model.id}:seg:${seg.startSec}:${seg.endSec}`,
        timeFrom: seg.startSec,
        timeTo: seg.endSec,
        price: isAsk ? seg.high : seg.low,
        zoneEndPrice: isAsk ? seg.low : seg.high,
        tooltip: tip,
      });
    }
  }
  return out;
}

/** Параметры paint canvas зон. */
export interface PaintChartDensityZonesParams {
  /** 2D context pane canvas */
  ctx: CanvasRenderingContext2D;
  /** Область pane (обычно left/top = 0) */
  plot: ChartPlotAreaRect;
  /** Видимый from, sec */
  visibleFrom: number;
  /** Видимый to, sec */
  visibleTo: number;
  /** barSpacing TV */
  barSpacing?: number;
  /** rightOffset TV */
  rightOffset?: number;
  /** Длительность свечи, sec (для barLayout) */
  barSec?: number;
  /**
   * TV timeScale.coordinateToTime — без clamp по visibleRange,
   * иначе при панев края зоны «липнут» к краю plot.
   */
  coordinateToTime?: (x: number) => number | null;
  /**
   * Прямой time→X (LWC `timeScale.timeToCoordinate` + logical extrapolate).
   * Если задан — без TV binary-search / barLayout fallback (иначе правый край уезжает в price scale).
   */
  timeToX?: (timeSec: number) => number | null;
  /** Цена → Y pane */
  priceToY: (price: number) => number | null;
  /** Модели зон */
  models: readonly ChartDensityZonePaintModel[];
}

/**
 * Края временной шкалы TV (первый/последний бар с данными на plot).
 * Нужны, чтобы экстраполировать X за пределы экрана без double-count rightOffset.
 */
export interface DensityZoneTimeScaleProbe {
  /** Время первого бара на шкале, sec */
  firstT: number;
  /** Время последнего бара на шкале, sec */
  lastT: number;
  /** X центра первого бара */
  firstX: number;
  /** X центра последнего бара */
  lastX: number;
}

/**
 * Сэмплирует coordinateToTime и возвращает якоря первого/последнего бара.
 */
export function probeDensityZoneTimeScale(
  coordinateToTime: (x: number) => number | null,
  width: number,
): DensityZoneTimeScaleProbe | null {
  if (!(width > 0)) return null;

  let firstSampleX = -1;
  let firstT: number | null = null;
  let lastSampleX = -1;
  let lastT: number | null = null;
  const sampleStep = Math.max(1, Math.floor(width / 120));

  for (let x = 0; x < width; x += sampleStep) {
    const t = coordinateToTime(x);
    if (t == null) continue;
    if (firstT == null) {
      firstSampleX = x;
      firstT = t;
    }
    lastSampleX = x;
    lastT = t;
  }
  for (const edge of [0, width - 1]) {
    const t = coordinateToTime(edge);
    if (t == null) continue;
    if (firstT == null || edge <= firstSampleX) {
      firstSampleX = edge;
      firstT = t;
    }
    if (lastT == null || edge >= lastSampleX) {
      lastSampleX = edge;
      lastT = t;
    }
  }
  if (firstT == null || lastT == null) return null;

  const firstX = timeToCoordinate(coordinateToTime, width, firstT) ?? firstSampleX;
  const lastX = timeToCoordinate(coordinateToTime, width, lastT) ?? lastSampleX;
  if (!Number.isFinite(firstX) || !Number.isFinite(lastX)) return null;

  return { firstT, lastT, firstX, lastX };
}

/**
 * X за краем plot по якорям шкалы (равномерный barSec).
 * Согласован с on-screen timeToCoordinate: без visibleTo+rightOffset double-count.
 */
export function extrapolateDensityZoneTimeToX(
  probe: DensityZoneTimeScaleProbe,
  timeSec: number,
  barSec: number,
  barSpacing: number,
): number | null {
  if (!(barSec > 0) || !(barSpacing > 0) || !Number.isFinite(timeSec)) return null;
  if (timeSec < probe.firstT) {
    return probe.firstX - ((probe.firstT - timeSec) / barSec) * barSpacing;
  }
  if (timeSec > probe.lastT) {
    return probe.lastX + ((timeSec - probe.lastT) / barSec) * barSpacing;
  }
  /** Внутри диапазона, но API не нашёл (gap) — от последнего бара. */
  return probe.lastX - ((probe.lastT - timeSec) / barSec) * barSpacing;
}

/**
 * Время → X для зон: API → экстраполяция от краёв шкалы → barLayout → линейный fallback.
 * Не clamp’ит время в visibleRange — иначе при скролле зоны сдвигаются относительно свечей.
 *
 * Важно: `getVisibleRange().to` может включать future за last bar (rightOffset).
 * Якорить barLayout на visibleTo при rightOffset>0 = double-count → зоны «уезжают» при панев.
 */
export function resolveDensityZoneTimeToX(params: {
  /** Время, sec */
  timeSec: number;
  /** Ширина pane */
  width: number;
  /** Видимый from */
  visibleFrom: number;
  /** Видимый to */
  visibleTo: number;
  /** barSpacing */
  barSpacing: number;
  /** rightOffset */
  rightOffset: number;
  /** Длительность свечи */
  barSec?: number;
  /** coordinateToTime TV */
  coordinateToTime?: (x: number) => number | null;
  /**
   * Кэш probe на один paint (иначе каждый край зоны заново сэмплирует шкалу).
   */
  scaleProbe?: DensityZoneTimeScaleProbe | null;
}): number | null {
  const { timeSec, width, visibleFrom, visibleTo, barSpacing, rightOffset } = params;
  if (!(width > 0) || !Number.isFinite(timeSec)) return null;
  const barSec = params.barSec != null && params.barSec > 0 ? params.barSec : 60;

  if (params.coordinateToTime) {
    const byApi = timeToCoordinate(params.coordinateToTime, width, timeSec);
    if (byApi != null) return byApi;

    const probe =
      params.scaleProbe !== undefined
        ? params.scaleProbe
        : probeDensityZoneTimeScale(params.coordinateToTime, width);
    if (probe) {
      const extrapolated = extrapolateDensityZoneTimeToX(probe, timeSec, barSec, barSpacing);
      if (extrapolated != null) return extrapolated;
    }
  }

  /**
   * Fallback без coordinateToTime (тесты / синтетика).
   * С TV API сюда не должны попадать off-screen края — их закрывает probe.
   */
  if (barSpacing > 0 && Number.isFinite(visibleTo)) {
    const barsFromEnd = (visibleTo - timeSec) / barSec;
    if (Number.isFinite(barsFromEnd)) {
      return width - (rightOffset + barsFromEnd + 0.5) * barSpacing;
    }
  }

  if (!(visibleTo > visibleFrom)) return null;
  const spacing = barSpacing > 0 ? barSpacing : 0;
  const rightPad = spacing > 0 ? Math.max(0, rightOffset) * spacing : 0;
  const spanPx = Math.max(width - rightPad - spacing, 1);
  return (
    ((timeSec - visibleFrom) / (visibleTo - visibleFrom)) * spanPx +
    (spacing > 0 ? spacing * 0.5 : 0)
  );
}

/**
 * Рисует зоны: один filled path на зону (ступеньки) + гистограмма + лейбл.
 */
export function paintChartDensityZones(params: PaintChartDensityZonesParams): void {
  const { ctx, plot, models, visibleFrom, visibleTo, priceToY } = params;
  if (!models.length || !(plot.width > 0) || !(plot.height > 0)) return;
  if (!(visibleTo > visibleFrom)) return;

  const fillAlpha = densityZoneTvTransparencyToAlpha(CHART_DENSITY_ZONE_TRANSPARENCY);
  const barAlpha = densityZoneTvTransparencyToAlpha(CHART_DENSITY_ZONE_BAR_TRANSPARENCY);
  const barSpacing = params.barSpacing ?? 0;
  const rightOffset = params.rightOffset ?? 0;
  const barSec = params.barSec;

  const resolvedBarSec = barSec != null && barSec > 0 ? barSec : 60;
  const scaleProbe =
    !params.timeToX && params.coordinateToTime
      ? probeDensityZoneTimeScale(params.coordinateToTime, plot.width)
      : null;

  const timeToX = (timeSec: number): number | null => {
    if (params.timeToX) {
      const direct = params.timeToX(timeSec);
      if (direct != null && Number.isFinite(direct)) return direct;
      return null;
    }
    return resolveDensityZoneTimeToX({
      timeSec,
      width: plot.width,
      visibleFrom,
      visibleTo,
      barSpacing,
      rightOffset,
      barSec: resolvedBarSec,
      coordinateToTime: params.coordinateToTime,
      scaleProbe,
    });
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, plot.width, plot.height);
  ctx.clip();
  for (const model of models) {
    paintDensityZoneModel(ctx, plot, model, timeToX, priceToY, fillAlpha, barAlpha);
  }
  ctx.restore();
}

/** Вершина контура зоны. */
interface DensityZonePathPoint {
  x: number;
  y: number;
}

/**
 * Контур ступенек одним path (top L→R, bottom R→L) — один многоугольник.
 */
function buildDensityZonePathPoints(
  plot: ChartPlotAreaRect,
  model: ChartDensityZonePaintModel,
  timeToX: (t: number) => number | null,
  priceToY: (p: number) => number | null,
): { top: DensityZonePathPoint[]; bottom: DensityZonePathPoint[] } | null {
  const segments = [...model.segments]
    .filter((seg) => seg.endSec > seg.startSec && seg.high >= seg.low)
    .sort((a, b) => a.startSec - b.startSec);
  if (segments.length === 0) return null;

  const top: DensityZonePathPoint[] = [];
  const bottom: DensityZonePathPoint[] = [];

  for (const seg of segments) {
    const x1 = timeToX(seg.startSec);
    const x2 = timeToX(seg.endSec);
    const yHigh = priceToY(seg.high);
    const yLow = priceToY(seg.low);
    if (x1 == null || x2 == null || yHigh == null || yLow == null) continue;
    const left = plot.left + Math.min(x1, x2);
    const right = plot.left + Math.max(x1, x2);
    if (!(right > left)) continue;
    const topY = plot.top + Math.min(yHigh, yLow);
    const bottomY = plot.top + Math.max(yHigh, yLow);
    top.push({ x: left, y: topY }, { x: right, y: topY });
    bottom.push({ x: left, y: bottomY }, { x: right, y: bottomY });
  }
  if (top.length < 2 || bottom.length < 2) return null;
  return { top, bottom };
}

/**
 * Заливка одним path + гистограмма (clip по контуру).
 */
function paintDensityZoneModel(
  ctx: CanvasRenderingContext2D,
  plot: ChartPlotAreaRect,
  model: ChartDensityZonePaintModel,
  timeToX: (t: number) => number | null,
  priceToY: (p: number) => number | null,
  fillAlpha: number,
  barAlpha: number,
): void {
  const path = buildDensityZonePathPoints(plot, model, timeToX, priceToY);
  if (!path) return;

  const applyPath = () => {
    ctx.beginPath();
    ctx.moveTo(path.top[0]!.x, path.top[0]!.y);
    for (let i = 1; i < path.top.length; i += 1) {
      ctx.lineTo(path.top[i]!.x, path.top[i]!.y);
    }
    for (let i = path.bottom.length - 1; i >= 0; i -= 1) {
      ctx.lineTo(path.bottom[i]!.x, path.bottom[i]!.y);
    }
    ctx.closePath();
  };

  applyPath();
  ctx.fillStyle = withAlpha(model.color, fillAlpha);
  ctx.fill();
  ctx.strokeStyle = withAlpha(model.color, Math.min(1, fillAlpha + 0.35));
  ctx.lineWidth = 1;
  ctx.stroke();

  paintDensityZoneHistogramClipped(ctx, plot, model, timeToX, priceToY, barAlpha, applyPath);
  paintDensityZoneLabel(ctx, plot, model, timeToX, priceToY);
}

/**
 * Гистограмма по ширине зоны; clip — единый stair-контур.
 */
function paintDensityZoneHistogramClipped(
  ctx: CanvasRenderingContext2D,
  plot: ChartPlotAreaRect,
  model: ChartDensityZonePaintModel,
  timeToX: (t: number) => number | null,
  priceToY: (p: number) => number | null,
  barAlpha: number,
  applyPath: () => void,
): void {
  if (model.levels.length === 0 || model.segments.length === 0) return;
  let maxVolume = 0;
  for (const level of model.levels) {
    if (level.volume > maxVolume) maxVolume = level.volume;
  }
  if (!(maxVolume > 0)) return;

  const zoneStart = Math.min(...model.segments.map((seg) => seg.startSec));
  const zoneEnd = Math.max(...model.segments.map((seg) => seg.endSec));
  const x1 = timeToX(zoneStart);
  const x2 = timeToX(zoneEnd);
  if (x1 == null || x2 == null) return;
  const left = plot.left + Math.min(x1, x2);
  const span = Math.abs(x2 - x1);
  if (!(span > 0)) return;

  const half =
    Number.isFinite(model.barHalfTick) && model.barHalfTick > 0
      ? model.barHalfTick
      : DENSITY_ZONE_BAR_HALF_TICK;
  ctx.save();
  applyPath();
  ctx.clip();
  ctx.fillStyle = withAlpha(model.color, barAlpha);
  for (const level of model.levels) {
    const inBand = model.segments.some(
      (seg) => level.price >= seg.low - 1e-9 && level.price <= seg.high + 1e-9,
    );
    if (!inBand) continue;
    const yTop = priceToY(level.price + half);
    const yBot = priceToY(level.price - half);
    if (yTop == null || yBot == null) continue;
    const ratio = Math.min(1, level.volume / maxVolume);
    const barW = Math.max(1, span * ratio);
    const top = plot.top + Math.min(yTop, yBot);
    const h = Math.abs(yTop - yBot);
    if (!(h > 0)) continue;
    ctx.fillRect(left, top, barW, Math.max(1, h));
  }
  ctx.restore();
}

/**
 * Лейбл объёма у левого края первого сегмента.
 */
function paintDensityZoneLabel(
  ctx: CanvasRenderingContext2D,
  plot: ChartPlotAreaRect,
  model: ChartDensityZonePaintModel,
  timeToX: (t: number) => number | null,
  priceToY: (p: number) => number | null,
): void {
  if (!model.volumeLabel) return;
  const first = model.segments[0];
  if (!first) return;
  const x = timeToX(first.startSec);
  const labelPrice = model.side === 'ask' ? first.high : first.low;
  const y = priceToY(labelPrice);
  if (x == null || y == null) return;

  const fontSize = CHART_ICE_LABEL_FONT_SIZE;
  ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const padX = 4;
  const padY = 2;
  const textW = ctx.measureText(model.volumeLabel).width;
  const chipW = textW + padX * 2;
  const chipH = fontSize + padY * 2;
  const chipX = plot.left + x + 2;
  const chipY = plot.top + y - chipH / 2;

  ctx.fillStyle = model.labelBackgroundColor;
  ctx.strokeStyle = model.color;
  ctx.lineWidth = 1;
  roundRectPath(ctx, chipX, chipY, chipW, chipH, 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = CHART_ICE_LABEL_TEXT_COLOR;
  ctx.fillText(model.volumeLabel, chipX + padX, chipY + chipH / 2);
}

/**
 * Rounded rect path.
 */
function roundRectPath(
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
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}
