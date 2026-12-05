/**
 * Линейка на кластерном графике (Shift+ЛКМ) — паритет с canvas-скринером.
 */

import type { ClusterChartColumn } from './cluster-chart-build';
import {
  resolveClusterChartFooterStack,
  resolveClusterChartLadderHeight,
} from './cluster-chart-build';
import {
  resolveClusterChartColumnsDrawLeft,
  resolveClusterChartHoverColumn,
  resolveClusterChartPaneLayout,
  resolveClusterChartPriceY,
  resolveClusterChartRowLayout,
  roundClusterChartPriceToTick,
  sliceClusterChartVisibleColumns,
  type ClusterChartTheme,
} from './cluster-chart-draw';
import type { ClusterChartLadderRow } from './cluster-chart-types';
import { resolveClusterChartTimeToX } from './cluster-chart-twap';

/** Якорь линейки: время бакета + цена. */
export interface ClusterChartRulerAnchor {
  /** Начало бакета, ms */
  timeMs: number;
  /** Цена */
  price: number;
}

/** Результат измерения. */
export interface ClusterChartRulerMeasurement {
  /** Конец − старт */
  priceDelta: number;
  /** % от цены старта */
  pricePercent: number;
  /** Число баров (бакетов) между якорями */
  bars: number;
  /** Длительность, sec */
  durationSec: number;
}

/** Состояние линейки. */
export interface ClusterChartRulerState {
  /** Старт */
  start: ClusterChartRulerAnchor;
  /** Конец (данные) */
  end: ClusterChartRulerAnchor;
  /** Курсор CSS px */
  cursor: { x: number; y: number };
}

/** Состояние для отрисовки. */
export interface ClusterChartRulerDrawState {
  /** Старт */
  start: ClusterChartRulerAnchor;
  /** Курсор CSS px */
  cursor: { x: number; y: number };
  /** Измерение */
  measurement: ClusterChartRulerMeasurement;
}

/**
 * Форматирует длительность измерения.
 */
export function formatClusterChartRulerDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0с';
  const s = Math.round(sec);
  if (s < 60) return `${s}с`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem > 0 ? `${m}м ${rem}с` : `${m}м`;
  }
  if (s < 86_400) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m > 0 ? `${h}ч ${m}м` : `${h}ч`;
  }
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  return h > 0 ? `${d}д ${h}ч` : `${d}д`;
}

/**
 * Форматирует дельту цены для тултипа линейки.
 */
export function formatClusterChartRulerPrice(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  const decimals = abs >= 100 ? 2 : abs >= 1 ? 3 : abs >= 0.01 ? 4 : 6;
  return value.toFixed(decimals).replace(/\.?0+$/, '') || '0';
}

/**
 * Индекс ближайшей колонки по времени бакета.
 */
export function nearestClusterChartColumnIndex(
  columns: readonly { bucketStartMs: number }[],
  timeMs: number,
): number {
  if (!columns.length || !Number.isFinite(timeMs)) return -1;
  let best = 0;
  let bestDist = Math.abs(columns[0]!.bucketStartMs - timeMs);
  for (let i = 1; i < columns.length; i++) {
    const dist = Math.abs(columns[i]!.bucketStartMs - timeMs);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/**
 * Считает дельту цены, % и число баров между якорями.
 */
export function computeClusterChartRulerMeasurement(
  start: ClusterChartRulerAnchor,
  end: ClusterChartRulerAnchor,
  columns: readonly { bucketStartMs: number }[],
  bucketMs: number,
): ClusterChartRulerMeasurement {
  const priceDelta = end.price - start.price;
  const pricePercent = start.price !== 0 ? (priceDelta / start.price) * 100 : 0;
  const barMs = Number.isFinite(bucketMs) && bucketMs > 0 ? bucketMs : 1;
  const barSec = barMs / 1000;
  const startIdx = nearestClusterChartColumnIndex(columns, start.timeMs);
  const endIdx = nearestClusterChartColumnIndex(columns, end.timeMs);
  const bars =
    startIdx >= 0 && endIdx >= 0
      ? Math.abs(endIdx - startIdx)
      : Math.max(0, Math.round(Math.abs(end.timeMs - start.timeMs) / barMs));
  return {
    priceDelta,
    pricePercent,
    bars,
    durationSec: bars * barSec,
  };
}

/**
 * Тексты тултипа линейки.
 */
export function formatClusterChartRulerTooltip(measurement: ClusterChartRulerMeasurement): {
  line1: string;
  line2: string;
} {
  const deltaStr = formatClusterChartRulerPrice(measurement.priceDelta);
  const signedDelta = measurement.priceDelta > 0 ? `+${deltaStr}` : deltaStr;
  const pct = measurement.pricePercent;
  const signedPct = `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
  return {
    line1: `${signedDelta} (${signedPct})`,
    line2: `Бары: ${measurement.bars} (${formatClusterChartRulerDuration(measurement.durationSec)})`,
  };
}

/**
 * Цена по Y на лестнице (ближайшая строка).
 */
export function resolveClusterChartPriceAtY(opts: {
  y: number;
  ladder: readonly ClusterChartLadderRow[];
  ladderHeight: number;
  rowHeightPx?: number;
  centerPrice?: number | null;
  displayTick: number;
}): number | null {
  const { y, ladder, ladderHeight, rowHeightPx, centerPrice, displayTick } = opts;
  if (!(ladderHeight > 0) || !ladder.length || !(y >= 0) || !(y < ladderHeight)) return null;
  const rowLayout = resolveClusterChartRowLayout(
    ladderHeight,
    ladder,
    rowHeightPx,
    centerPrice,
    displayTick,
  );
  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < rowLayout.length; i++) {
    const row = rowLayout[i];
    if (!row) continue;
    const cy = row.y + row.h / 2;
    const dist = Math.abs(cy - y);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  const price = ladder[bestIdx]?.price;
  if (!(price != null && price > 0)) return null;
  return roundClusterChartPriceToTick(price, displayTick);
}

/**
 * Переводит координаты указателя в якорь линейки (бакет + цена).
 */
export function mapClusterChartPointerToRulerAnchor(opts: {
  x: number;
  y: number;
  width: number;
  height: number;
  columns: readonly ClusterChartColumn[];
  ladder: readonly ClusterChartLadderRow[];
  tick: number;
  bucketMs: number;
  colWidth: number;
  scrollFromEnd: number;
  tapeW: number;
  twapH: number;
  /** Панель ΔOI (фьючерсы) */
  showOiPanel?: boolean;
  /** Высота панели Vol, px */
  volumePanelH?: number;
  /** Высота панели OI, px */
  oiPanelH?: number;
  rowHeightPx?: number;
  centerPrice?: number | null;
  /** Зажимать в plot; иначе вне plot → null */
  clampToPlot?: boolean;
}): ClusterChartRulerAnchor | null {
  const {
    width,
    height,
    columns,
    ladder,
    tick,
    colWidth,
    scrollFromEnd,
    tapeW,
    twapH,
    showOiPanel = true,
    volumePanelH,
    oiPanelH,
    rowHeightPx,
    centerPrice,
    clampToPlot = false,
  } = opts;
  if (!columns.length || !ladder.length || !(width > 0) || !(height > 0) || !(tick > 0)) {
    return null;
  }

  const stack = resolveClusterChartFooterStack(twapH, {
    showOi: showOiPanel,
    volumeH: volumePanelH,
    oiH: oiPanelH,
  });
  const ladderHeight = resolveClusterChartLadderHeight(height, stack);
  const { clusterW } = resolveClusterChartPaneLayout(width, tapeW);

  let x = opts.x;
  let y = opts.y;
  if (clampToPlot) {
    x = Math.min(clusterW - 0.001, Math.max(0, x));
    y = Math.min(ladderHeight - 0.001, Math.max(0, y));
  } else if (x < 0 || x >= clusterW || y < 0 || y >= ladderHeight) {
    return null;
  }

  const col = resolveClusterChartHoverColumn({
    x,
    columns,
    clusterW,
    colWidth,
    scrollFromEnd,
  });
  if (!col) return null;

  const price = resolveClusterChartPriceAtY({
    y,
    ladder,
    ladderHeight,
    rowHeightPx,
    centerPrice,
    displayTick: tick,
  });
  if (price == null) return null;

  return { timeMs: col.bucketStartMs, price };
}

/**
 * Рисует линейку: пунктир от старта до курсора и тултип.
 */
export function drawClusterChartRuler(
  ctx: CanvasRenderingContext2D,
  options: {
    /** Состояние линейки */
    ruler: ClusterChartRulerDrawState;
    /** Видимые колонки */
    columns: readonly { bucketStartMs: number }[];
    /** Левый край отрисовки колонок */
    drawLeft: number;
    /** Ширина колонки */
    colW: number;
    /** ТФ бакета, ms */
    bucketMs: number;
    /** Лестница */
    ladder: readonly ClusterChartLadderRow[];
    /** Высота лестницы */
    ladderHeight: number;
    /** Правая граница plot (кластеры) */
    plotRight: number;
    /** Высота строки */
    rowHeightPx?: number;
    /** Центр цены */
    centerPrice?: number | null;
    /** Display tick */
    tick: number;
    /** Ширина канваса */
    cssWidth: number;
    /** Высота канваса */
    cssHeight: number;
    /** Тема */
    theme: ClusterChartTheme;
  },
): void {
  const {
    ruler,
    columns,
    drawLeft,
    colW,
    bucketMs,
    ladder,
    ladderHeight,
    plotRight,
    rowHeightPx,
    centerPrice,
    tick,
    theme,
  } = options;

  const midTime = ruler.start.timeMs + (bucketMs > 0 ? bucketMs / 2 : 0);
  const startXRaw = resolveClusterChartTimeToX({
    timeMs: midTime,
    columns,
    startX: drawLeft,
    colW,
    bucketMs,
  });
  const startYRaw = resolveClusterChartPriceY(
    ruler.start.price,
    ladder,
    ladderHeight,
    rowHeightPx,
    centerPrice,
    tick,
  );
  if (startXRaw == null || startYRaw == null) return;

  const startX = Math.min(plotRight, Math.max(0, startXRaw));
  const startY = Math.min(ladderHeight, Math.max(0, startYRaw));
  const endX = Math.min(plotRight, Math.max(0, ruler.cursor.x));
  const endY = Math.min(ladderHeight, Math.max(0, ruler.cursor.y));
  const delta = ruler.measurement.priceDelta;
  const color = delta > 0 ? theme.bid : delta < 0 ? theme.ask : theme.muted;
  const { line1, line2 } = formatClusterChartRulerTooltip(ruler.measurement);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX, endY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(startX, startY, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(endX, endY, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const padX = 6;
  const padY = 4;
  const lineH = 14;
  const textW = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width);
  const boxW = Math.ceil(textW) + padX * 2;
  const boxH = lineH * 2 + padY * 2;

  let boxX = ruler.cursor.x - boxW / 2;
  let boxY = ruler.cursor.y - boxH - 10;
  if (boxX + boxW > options.cssWidth - 2) boxX = options.cssWidth - boxW - 2;
  if (boxX < 2) boxX = 2;
  if (boxY < 2) boxY = ruler.cursor.y + 12;
  if (boxY + boxH > options.cssHeight - 2) boxY = Math.max(2, options.cssHeight - boxH - 2);

  ctx.fillStyle = 'rgba(18, 18, 22, 0.92)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 4);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeRect(boxX, boxY, boxW, boxH);
  }

  ctx.fillStyle = color;
  ctx.fillText(line1, boxX + padX, boxY + padY);
  ctx.fillStyle = 'rgb(228, 228, 231)';
  ctx.fillText(line2, boxX + padX, boxY + padY + lineH);
  ctx.restore();
}

/**
 * Геометрия видимого окна колонок (для линейки / hit-test).
 */
export function resolveClusterChartRulerVisibleLayout(opts: {
  width: number;
  tapeW: number;
  colWidth: number;
  scrollFromEnd: number;
  columns: readonly ClusterChartColumn[];
}): {
  clusterW: number;
  slotCount: number;
  visible: readonly ClusterChartColumn[];
  drawLeft: number;
  drawnColW: number;
} {
  const { width, tapeW, colWidth, scrollFromEnd, columns } = opts;
  const { clusterW } = resolveClusterChartPaneLayout(width, tapeW);
  const colW = Math.max(1, colWidth);
  const slotCount = Math.max(1, Math.floor(clusterW / colW));
  const slotW = Math.max(1, Math.floor(clusterW / slotCount));
  const visible = sliceClusterChartVisibleColumns(columns, slotCount, scrollFromEnd);
  const drawWidth = Math.max(slotW, visible.length * slotW);
  const drawLeft = resolveClusterChartColumnsDrawLeft({
    clusterW,
    slotW,
    visibleSlotCount: slotCount,
    drawnColumnCount: visible.length,
    scrollFromEnd,
    columnCount: columns.length,
  });
  const drawnColW =
    visible.length > 0 ? Math.max(1, Math.floor(drawWidth / visible.length)) : slotW;
  return { clusterW, slotCount, visible, drawLeft, drawnColW };
}
