// @ts-nocheck
import type { MoexAlgoPattern } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import {
  buildMoexAlgoDetectionOptions,
  detectMoexAlgosFromPrints,
} from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import { resolveTwChartThemeColors, withAlpha } from '@/ClusterChart/deps/components/tw-chart-theme';
import { formatMarkVolume } from '@/ClusterChart/deps/components/chart-bar-marks';
import {
  clusterChartTwapPassesVolumePerMinFilter,
  resolveClusterChartTwapVolumePerMin,
} from './cluster-chart-twap-filter';
import type { ClusterChartTrade } from './cluster-chart-types';

/** Абсолютный потолок дорожек Gantt (ресайз панели). */
export const CLUSTER_CHART_TWAP_GANTT_MAX_LANES = 10;

/** Отступ бара от края дорожки, px. */
const TWAP_GANTT_LANE_PAD_PX = 2;

/**
 * Батч-детекция TWAP по сделкам кластерного дня (как реплей FromPrints).
 */
export function detectClusterChartTwapPatterns(
  trades: readonly ClusterChartTrade[],
  opts?: {
    /** Мин. объём клипа */
    minVolume?: number;
    /** Мин. длительность серии, сек */
    minDurationSec?: number;
  },
): MoexAlgoPattern[] {
  if (!trades.length) return [];
  const algoTrades = trades
    .filter((t) => t.timeMs > 0 && t.qty > 0 && (t.side === 'buy' || t.side === 'sell'))
    .map((t) => ({
      time: t.timeMs,
      volume: t.qty,
      side: t.side === 'sell' ? ('sell' as const) : ('buy' as const),
    }));
  if (!algoTrades.length) return [];
  let maxTime = 0;
  for (const t of algoTrades) {
    if (t.time > maxTime) maxTime = t.time;
  }
  return detectMoexAlgosFromPrints(
    algoTrades,
    buildMoexAlgoDetectionOptions(
      {
        algoMinVolume: opts?.minVolume ?? 0,
        algoMinDurationSec: opts?.minDurationSec ?? 0,
      },
      maxTime + 1,
    ),
  );
}

/**
 * X по времени относительно колонок (по индексу колонки + доля бакета).
 * Не использует линейный (time−first)/bucketMs: колонки могут быть с пропусками минут.
 * За краями видимого окна — экстраполяция на bucketMs.
 */
export function resolveClusterChartTimeToX(opts: {
  timeMs: number;
  columns: readonly { bucketStartMs: number }[];
  startX: number;
  colW: number;
  bucketMs: number;
}): number | null {
  const { timeMs, columns, startX, colW, bucketMs } = opts;
  if (!(timeMs > 0) || !columns.length || !(colW > 0) || !(bucketMs > 0)) return null;
  const first = columns[0]!;
  const last = columns[columns.length - 1]!;
  if (!(first.bucketStartMs > 0)) return null;

  if (timeMs < first.bucketStartMs) {
    const slot = (timeMs - first.bucketStartMs) / bucketMs;
    return startX + slot * colW;
  }
  const lastEnd = last.bucketStartMs + bucketMs;
  if (timeMs >= lastEnd) {
    const slot = columns.length - 1 + (timeMs - last.bucketStartMs) / bucketMs;
    return startX + slot * colW;
  }

  let lo = 0;
  let hi = columns.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const col = columns[mid]!;
    const end = col.bucketStartMs + bucketMs;
    if (timeMs < col.bucketStartMs) {
      hi = mid - 1;
      continue;
    }
    if (timeMs >= end) {
      lo = mid + 1;
      continue;
    }
    const frac = Math.min(1, Math.max(0, (timeMs - col.bucketStartMs) / bucketMs));
    return startX + mid * colW + frac * colW;
  }

  // Дыра между несмежными колонками — на стык визуальных слотов.
  if (lo <= 0) return startX;
  if (lo >= columns.length) return startX + columns.length * colW;
  return startX + lo * colW;
}

/**
 * Назначает дорожки Gantt без пересечения по времени (жадно).
 */
export function assignClusterChartTwapGanttLanes(
  patterns: readonly MoexAlgoPattern[],
  maxLanes: number = CLUSTER_CHART_TWAP_GANTT_MAX_LANES,
): Array<{ pattern: MoexAlgoPattern; lane: number }> {
  const laneCap =
    Number.isFinite(maxLanes) && maxLanes > 0
      ? Math.min(CLUSTER_CHART_TWAP_GANTT_MAX_LANES, Math.floor(maxLanes))
      : CLUSTER_CHART_TWAP_GANTT_MAX_LANES;
  const sorted = patterns
    .filter((p) => p.startTime > 0 && p.lastTime >= p.startTime && p.count > 0)
    .slice()
    .sort((a, b) => a.startTime - b.startTime || b.lastTime - a.lastTime);
  const laneEnds: number[] = [];
  const out: Array<{ pattern: MoexAlgoPattern; lane: number }> = [];
  for (const pattern of sorted) {
    let lane = -1;
    for (let i = 0; i < laneEnds.length; i += 1) {
      if (pattern.startTime >= laneEnds[i]!) {
        lane = i;
        break;
      }
    }
    if (lane < 0) {
      if (laneEnds.length >= laneCap) continue;
      lane = laneEnds.length;
      laneEnds.push(pattern.lastTime);
    } else {
      laneEnds[lane] = pattern.lastTime;
    }
    out.push({ pattern, lane });
  }
  return out;
}

/**
 * Часы:минуты локального времени для подписи TWAP.
 */
export function formatClusterChartTwapClock(ms: number): string {
  if (!(ms > 0)) return '--:--';
  return new Date(ms).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Длительность работы TWAP (last − start): 45с / 23м / 1ч 10м.
 */
export function formatClusterChartTwapWorkDuration(startMs: number, lastMs: number): string {
  const sec = Math.max(0, Math.round((lastMs - startMs) / 1000));
  if (sec < 60) return `${sec}с`;
  if (sec < 3600) {
    const m = Math.floor(sec / 60);
    const rem = sec % 60;
    return rem > 0 ? `${m}м ${rem}с` : `${m}м`;
  }
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return m > 0 ? `${h}ч ${m}м` : `${h}ч`;
}

/**
 * Подпись бара Gantt: клип · период · клипы · в минуту · Σ · окно · длительность.
 */
export function formatClusterChartTwapGanttLabel(pattern: MoexAlgoPattern): string {
  const intervalSec = (pattern.intervalMs / 1000).toFixed(pattern.intervalMs >= 10_000 ? 1 : 2);
  const from = formatClusterChartTwapClock(pattern.startTime);
  const to = formatClusterChartTwapClock(pattern.lastTime);
  const work = formatClusterChartTwapWorkDuration(pattern.startTime, pattern.lastTime);
  const perMin = resolveClusterChartTwapVolumePerMin(pattern);
  const total = pattern.volume * pattern.count;
  return `${formatMarkVolume(pattern.volume)} · ${intervalSec}с · ×${pattern.count} · ${formatMarkVolume(perMin)}/м · Σ${formatMarkVolume(total)} · ${from}–${to} · ${work}`;
}

/**
 * Рисует Gantt TWAP под панелью объёма.
 */
export function drawClusterChartTwapGantt(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    top: number;
    height: number;
    columns: readonly { bucketStartMs: number }[];
    startX: number;
    colW: number;
    bucketMs: number;
    patterns: readonly MoexAlgoPattern[];
    /** Мин. объём в минуту; ниже — серый бар (0 — без фильтра) */
    minVolumePerMin?: number;
    /** Сколько дорожек вмещает панель (ресайз) */
    maxLanes?: number;
  },
): void {
  const {
    left,
    width,
    top,
    height,
    columns,
    startX,
    colW,
    bucketMs,
    patterns,
    minVolumePerMin = 0,
    maxLanes = CLUSTER_CHART_TWAP_GANTT_MAX_LANES,
  } = opts;
  if (!(width > 0) || !(height > 0)) return;

  const theme = resolveTwChartThemeColors();
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, top + 0.5);
  ctx.lineTo(left + width, top + 0.5);
  ctx.stroke();

  if (!patterns.length || !columns.length) return;

  const placed = assignClusterChartTwapGanttLanes(patterns, maxLanes);
  if (!placed.length) return;
  const laneCount = Math.max(1, ...placed.map((p) => p.lane + 1));
  // Слоты по вместимости панели — при ресайзе высота дорожки стабильна.
  const slotCount = Math.max(laneCount, Math.max(1, Math.floor(maxLanes)));
  const laneH = height / slotCount;
  const volumeFilter =
    Number.isFinite(minVolumePerMin) && minVolumePerMin > 0 ? minVolumePerMin : 0;

  for (const { pattern, lane } of placed) {
    const x0 = resolveClusterChartTimeToX({
      timeMs: pattern.startTime,
      columns,
      startX,
      colW,
      bucketMs,
    });
    const x1 = resolveClusterChartTimeToX({
      timeMs: pattern.lastTime,
      columns,
      startX,
      colW,
      bucketMs,
    });
    if (x0 == null || x1 == null) continue;
    const barLeft = Math.min(x0, x1);
    const barRight = Math.max(x0, x1);
    const clippedLeft = Math.max(left, barLeft);
    const clippedRight = Math.min(left + width, Math.max(barRight, barLeft + 2));
    if (!(clippedRight > clippedLeft)) continue;

    const y = top + lane * laneH + TWAP_GANTT_LANE_PAD_PX;
    const h = Math.max(2, laneH - TWAP_GANTT_LANE_PAD_PX * 2);
    const passes = clusterChartTwapPassesVolumePerMinFilter(pattern, volumeFilter);
    const color = passes
      ? pattern.side === 'buy'
        ? theme.success
        : theme.destructive
      : theme.scaleText;
    ctx.fillStyle = withAlpha(color, passes ? (pattern.active ? 0.75 : 0.45) : 0.28);
    ctx.fillRect(clippedLeft, y, clippedRight - clippedLeft, h);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(clippedLeft + 0.5, y + 0.5, Math.max(0, clippedRight - clippedLeft - 1), Math.max(0, h - 1));

    const label = formatClusterChartTwapGanttLabel(pattern);
    if (clippedRight - clippedLeft >= 48) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(clippedLeft + 2, y, Math.max(0, clippedRight - clippedLeft - 4), h);
      ctx.clip();
      ctx.fillStyle = passes ? '#ffffff' : withAlpha(theme.scaleText, 0.95);
      ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      // Без maxWidth у fillText — иначе canvas сжимает глифы; лишнее просто обрезается clip.
      ctx.fillText(label, clippedLeft + 4, y + h / 2);
      ctx.restore();
    }
  }
}
