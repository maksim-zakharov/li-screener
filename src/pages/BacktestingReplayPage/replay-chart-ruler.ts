// @ts-nocheck
/**
 * Линейка на LWC-графике реплея (Shift+ЛКМ) — паритет с canvas-скринером.
 */

/** Якорь линейки: время свечи + цена. */
export interface ReplayChartRulerAnchor {
  /** Unix time, sec */
  time: number;
  /** Цена */
  price: number;
}

/** Результат измерения. */
export interface ReplayChartRulerMeasurement {
  /** Конец − старт */
  priceDelta: number;
  /** % от цены старта */
  pricePercent: number;
  /** Число баров между якорями */
  bars: number;
  /** Длительность, sec */
  durationSec: number;
}

/** Состояние линейки. */
export interface ReplayChartRulerState {
  /** Старт */
  start: ReplayChartRulerAnchor;
  /** Конец (данные) */
  end: ReplayChartRulerAnchor;
  /** Курсор CSS px */
  cursor: { x: number; y: number };
}

/**
 * Форматирует длительность измерения.
 */
export function formatReplayChartRulerDuration(sec: number): string {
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
export function formatReplayChartRulerPrice(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  const decimals = abs >= 100 ? 2 : abs >= 1 ? 3 : abs >= 0.01 ? 4 : 6;
  return value.toFixed(decimals).replace(/\.?0+$/, '') || '0';
}

/**
 * Индекс ближайшей свечи по времени.
 */
export function nearestReplayCandleIndex(
  candles: readonly { time: number }[],
  timeSec: number,
): number {
  if (!candles.length || !Number.isFinite(timeSec)) return -1;
  let best = 0;
  let bestDist = Math.abs(candles[0]!.time - timeSec);
  for (let i = 1; i < candles.length; i++) {
    const dist = Math.abs(candles[i]!.time - timeSec);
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
export function computeReplayChartRulerMeasurement(
  start: ReplayChartRulerAnchor,
  end: ReplayChartRulerAnchor,
  candles: readonly { time: number }[],
  barSeconds: number,
): ReplayChartRulerMeasurement {
  const priceDelta = end.price - start.price;
  const pricePercent = start.price !== 0 ? (priceDelta / start.price) * 100 : 0;
  const barSec = Number.isFinite(barSeconds) && barSeconds > 0 ? barSeconds : 1;
  const startIdx = nearestReplayCandleIndex(candles, start.time);
  const endIdx = nearestReplayCandleIndex(candles, end.time);
  const bars =
    startIdx >= 0 && endIdx >= 0
      ? Math.abs(endIdx - startIdx)
      : Math.max(0, Math.round(Math.abs(end.time - start.time) / barSec));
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
export function formatReplayChartRulerTooltip(measurement: ReplayChartRulerMeasurement): {
  line1: string;
  line2: string;
} {
  const deltaStr = formatReplayChartRulerPrice(measurement.priceDelta);
  const signedDelta = measurement.priceDelta > 0 ? `+${deltaStr}` : deltaStr;
  const pct = measurement.pricePercent;
  const signedPct = `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
  return {
    line1: `${signedDelta} (${signedPct})`,
    line2: `Бары: ${measurement.bars} (${formatReplayChartRulerDuration(measurement.durationSec)})`,
  };
}

/**
 * Рисует линейку на overlay-canvas (CSS-координаты графика).
 */
export function drawReplayChartRuler(
  ctx: CanvasRenderingContext2D,
  options: {
    /** Состояние */
    ruler: ReplayChartRulerState;
    /** CSS ширина */
    cssWidth: number;
    /** CSS высота */
    cssHeight: number;
    /** X старта (уже в координатах графика) */
    startX: number;
    /** Y старта */
    startY: number;
    /** Измерение */
    measurement: ReplayChartRulerMeasurement;
    /** Цвет роста */
    upColor: string;
    /** Цвет падения */
    downColor: string;
    /** Нейтральный */
    neutralColor: string;
  },
): void {
  const { ruler, measurement, cssWidth, cssHeight } = options;
  const endX = Math.min(cssWidth - 1, Math.max(0, ruler.cursor.x));
  const endY = Math.min(cssHeight - 1, Math.max(0, ruler.cursor.y));
  const startX = Math.min(cssWidth - 1, Math.max(0, options.startX));
  const startY = Math.min(cssHeight - 1, Math.max(0, options.startY));
  const delta = measurement.priceDelta;
  const color =
    delta > 0 ? options.upColor : delta < 0 ? options.downColor : options.neutralColor;
  const { line1, line2 } = formatReplayChartRulerTooltip(measurement);

  ctx.save();
  ctx.clearRect(0, 0, cssWidth, cssHeight);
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
  if (boxX + boxW > cssWidth - 2) boxX = cssWidth - boxW - 2;
  if (boxX < 2) boxX = 2;
  if (boxY < 2) boxY = ruler.cursor.y + 12;
  if (boxY + boxH > cssHeight - 2) boxY = Math.max(2, cssHeight - boxH - 2);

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
  ctx.fillText(line2, boxX + padX, boxY + padY + lineH);
  ctx.restore();
}

/**
 * Очищает overlay линейки.
 */
export function clearReplayChartRulerCanvas(ctx: CanvasRenderingContext2D, cssWidth: number, cssHeight: number): void {
  ctx.clearRect(0, 0, cssWidth, cssHeight);
}
