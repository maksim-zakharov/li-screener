import type { MoexAlgoPattern } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import {
  buildMoexAlgoDetectionOptions,
  detectMoexAlgosFromPrints,
  isMoexAlgoPatternConfirmed,
  resolveMoexAlgoDebounceMultiplier,
  shouldKeepMoexAlgoPatternInList,
} from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import { resolveTwChartThemeColors, withAlpha } from '@/ClusterChart/deps/components/tw-chart-theme';
import { formatMarkVolume } from '@/ClusterChart/deps/components/chart-bar-marks';
import { isServerTwapLive } from '@/ClusterChart/deps/ScalpingMoexTwaps/server-twap-live';
import {
  clusterChartTwapPassesVolumePerMinFilter,
  resolveClusterChartTwapVolumePerMin,
} from './cluster-chart-twap-filter';
import {
  CLUSTER_TAPE_ROBOT_CONFIRM,
  detectClusterTapeTwapPatterns,
} from './cluster-tape-twap-detect';
import type { ClusterChartTrade } from './cluster-chart-types';

/**
 * Подтверждённый TWAP кластерного графика: Lua красит робота с 3-го принта.
 */
export function isClusterChartTwapConfirmed(
  pattern: Pick<MoexAlgoPattern, 'count'>,
): boolean {
  return isMoexAlgoPatternConfirmed(pattern, CLUSTER_TAPE_ROBOT_CONFIRM);
}

/** Абсолютный потолок дорожек Gantt (ресайз панели). */
export const CLUSTER_CHART_TWAP_GANTT_MAX_LANES = 10;

/** Отступ бара от края дорожки, px. */
const TWAP_GANTT_LANE_PAD_PX = 2;

/** Alpha подтверждённой части (live / stopped / ниже фильтра). */
const TWAP_CONFIRMED_ALPHA_LIVE = 0.75;
const TWAP_CONFIRMED_ALPHA_DONE = 0.45;
const TWAP_CONFIRMED_ALPHA_FAIL = 0.28;

/** Alpha неподтверждённого следующего клипа. */
const TWAP_UNCONFIRMED_ALPHA = 0.22;

/**
 * Конец подтверждённой части TWAP (= lastTime).
 */
export function resolveClusterChartTwapConfirmedEndMs(
  pattern: Pick<MoexAlgoPattern, 'lastTime'>,
): number {
  return pattern.lastTime > 0 ? pattern.lastTime : 0;
}

/**
 * Конец неподтверждённого клипа (ожидаемый следующий удар), либо 0 если нет.
 * Только live-серия: lastTime … lastTime + intervalMs.
 */
export function resolveClusterChartTwapUnconfirmedEndMs(
  pattern: Pick<MoexAlgoPattern, 'lastTime' | 'intervalMs' | 'count'>,
  nowMs: number = Date.now(),
): number {
  if (!(pattern.lastTime > 0) || !(pattern.intervalMs > 0)) return 0;
  const debounceMult = isClusterChartTwapConfirmed(pattern)
    ? resolveMoexAlgoDebounceMultiplier({ count: 4 })
    : resolveMoexAlgoDebounceMultiplier(pattern);
  if (!isServerTwapLive(pattern, nowMs, debounceMult)) return 0;
  return pattern.lastTime + pattern.intervalMs;
}

/**
 * Правый край занятости дорожки (confirmed + optional unconfirmed clip).
 */
export function resolveClusterChartTwapLaneEndMs(
  pattern: Pick<MoexAlgoPattern, 'lastTime' | 'intervalMs' | 'count'>,
  nowMs: number = Date.now(),
): number {
  const confirmed = resolveClusterChartTwapConfirmedEndMs(pattern);
  const unconfirmed = resolveClusterChartTwapUnconfirmedEndMs(pattern, nowMs);
  return Math.max(confirmed, unconfirmed);
}

/**
 * Старая батч-детекция TWAP (FromPrints / ±2% / 150 мс). Пока не удаляем.
 */
export function detectClusterChartTwapPatternsLegacy(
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
  const nowMs = maxTime + 1;
  return detectMoexAlgosFromPrints(
    algoTrades,
    buildMoexAlgoDetectionOptions(
      {
        algoMinVolume: opts?.minVolume ?? 0,
        algoMinDurationSec: opts?.minDurationSec ?? 0,
      },
      nowMs,
    ),
  ).filter((pattern) => shouldKeepMoexAlgoPatternInList(pattern, nowMs));
}

/**
 * Батч-детекция TWAP по сделкам кластерного дня — 1 в 1 с cluster_tape.lua.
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
  let maxTime = 0;
  for (const trade of trades) {
    if (trade.timeMs > maxTime) maxTime = trade.timeMs;
  }
  const nowMs = maxTime + 1;
  const minDurationMs = Math.max(0, (opts?.minDurationSec ?? 0) * 1000);
  return detectClusterTapeTwapPatterns(trades, nowMs, opts?.minVolume ?? 0).filter((pattern) => {
    if (minDurationMs > 0 && pattern.lastTime - pattern.startTime < minDurationMs) return false;
    return pattern.count >= CLUSTER_TAPE_ROBOT_CONFIRM;
  });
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
 * Жадно раскладывает паттерны по дорожкам [laneOffset .. laneCap).
 */
function packClusterChartTwapGanttLanes(
  patterns: readonly MoexAlgoPattern[],
  laneOffset: number,
  laneCap: number,
  nowMs: number = Date.now(),
): Array<{ pattern: MoexAlgoPattern; lane: number }> {
  const sorted = patterns
    .slice()
    .sort((a, b) => a.startTime - b.startTime || b.lastTime - a.lastTime);
  /** laneEnds[i] — конец занятости дорожки laneOffset + i */
  const laneEnds: number[] = [];
  const out: Array<{ pattern: MoexAlgoPattern; lane: number }> = [];
  const bandCap = Math.max(0, laneCap - laneOffset);
  for (const pattern of sorted) {
    const laneEnd = resolveClusterChartTwapLaneEndMs(pattern, nowMs);
    let local = -1;
    for (let i = 0; i < laneEnds.length; i += 1) {
      if (pattern.startTime >= laneEnds[i]!) {
        local = i;
        break;
      }
    }
    if (local < 0) {
      if (laneEnds.length >= bandCap) continue;
      local = laneEnds.length;
      laneEnds.push(laneEnd);
    } else {
      laneEnds[local] = laneEnd;
    }
    out.push({ pattern, lane: laneOffset + local });
  }
  return out;
}

/**
 * Назначает дорожки Gantt без пересечения по времени (жадно).
 * Сверху — подтверждённые (≥4) с объёмом/мин; ниже — черновики и отфильтрованные.
 */
export function assignClusterChartTwapGanttLanes(
  patterns: readonly MoexAlgoPattern[],
  maxLanes: number = CLUSTER_CHART_TWAP_GANTT_MAX_LANES,
  minVolumePerMin: number = 0,
  nowMs: number = Date.now(),
): Array<{ pattern: MoexAlgoPattern; lane: number }> {
  const laneCap =
    Number.isFinite(maxLanes) && maxLanes > 0
      ? Math.min(CLUSTER_CHART_TWAP_GANTT_MAX_LANES, Math.floor(maxLanes))
      : CLUSTER_CHART_TWAP_GANTT_MAX_LANES;
  const valid = patterns.filter(
    (p) => p.startTime > 0 && p.lastTime >= p.startTime && p.count > 0,
  );
  if (!valid.length || !(laneCap > 0)) return [];

  const volumeFilter =
    Number.isFinite(minVolumePerMin) && minVolumePerMin > 0 ? minVolumePerMin : 0;

  const primary: MoexAlgoPattern[] = [];
  const secondary: MoexAlgoPattern[] = [];
  for (const pattern of valid) {
    const confirmed = isClusterChartTwapConfirmed(pattern);
    const passesVolume =
      !(volumeFilter > 0) || clusterChartTwapPassesVolumePerMinFilter(pattern, volumeFilter);
    if (confirmed && passesVolume) {
      primary.push(pattern);
    } else {
      secondary.push(pattern);
    }
  }

  const primaryPlaced = packClusterChartTwapGanttLanes(primary, 0, laneCap, nowMs);
  const primaryBand = primaryPlaced.length
    ? Math.max(...primaryPlaced.map((item) => item.lane)) + 1
    : 0;
  const secondaryPlaced = packClusterChartTwapGanttLanes(
    secondary,
    primaryBand,
    laneCap,
    nowMs,
  );
  return primaryPlaced.concat(secondaryPlaced);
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
    /** «Сейчас» для live / неподтверждённого клипа */
    nowMs?: number;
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
    nowMs = Date.now(),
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

  const volumeFilter =
    Number.isFinite(minVolumePerMin) && minVolumePerMin > 0 ? minVolumePerMin : 0;
  const placed = assignClusterChartTwapGanttLanes(
    patterns,
    maxLanes,
    volumeFilter,
    nowMs,
  );
  if (!placed.length) return;
  const laneCount = Math.max(1, ...placed.map((p) => p.lane + 1));
  // Слоты по вместимости панели — при ресайзе высота дорожки стабильна.
  const slotCount = Math.max(laneCount, Math.max(1, Math.floor(maxLanes)));
  const laneH = height / slotCount;

  for (const { pattern, lane } of placed) {
    const confirmedEndMs = resolveClusterChartTwapConfirmedEndMs(pattern);
    const unconfirmedEndMs = resolveClusterChartTwapUnconfirmedEndMs(pattern, nowMs);
    const x0 = resolveClusterChartTimeToX({
      timeMs: pattern.startTime,
      columns,
      startX,
      colW,
      bucketMs,
    });
    const xConfirmed = resolveClusterChartTimeToX({
      timeMs: confirmedEndMs,
      columns,
      startX,
      colW,
      bucketMs,
    });
    if (x0 == null || xConfirmed == null) continue;

    const y = top + lane * laneH + TWAP_GANTT_LANE_PAD_PX;
    const h = Math.max(2, laneH - TWAP_GANTT_LANE_PAD_PX * 2);
    // Цвет стороны только у подтверждённых (≥3 клипа, как cluster_tape.lua) и прошедших фильтр объёма/мин.
    // Ниже фильтра — серый.
    const confirmed = isClusterChartTwapConfirmed(pattern);
    const passesVolume = clusterChartTwapPassesVolumePerMinFilter(pattern, volumeFilter);
    const passes = confirmed && passesVolume;
    const color = passes
      ? pattern.side === 'buy'
        ? theme.success
        : theme.destructive
      : theme.scaleText;
    const confirmedAlpha = passes
      ? pattern.active || isServerTwapLive(pattern, nowMs)
        ? TWAP_CONFIRMED_ALPHA_LIVE
        : TWAP_CONFIRMED_ALPHA_DONE
      : TWAP_CONFIRMED_ALPHA_FAIL;

    const confBarLeft = Math.min(x0, xConfirmed);
    const confBarRight = Math.max(x0, xConfirmed);
    const confirmedLeft = Math.max(left, confBarLeft);
    const confirmedRight = Math.min(left + width, Math.max(confBarRight, confBarLeft + 2));

    // Неподтверждённый клип — отдельно, под confirmed (сначала), чтобы стык не перекрывал подпись.
    if (unconfirmedEndMs > confirmedEndMs) {
      const xUnconfirmed = resolveClusterChartTimeToX({
        timeMs: unconfirmedEndMs,
        columns,
        startX,
        colW,
        bucketMs,
      });
      if (xUnconfirmed != null) {
        const pendingLeft = Math.max(left, Math.min(xConfirmed, xUnconfirmed));
        const pendingRight = Math.min(left + width, Math.max(xConfirmed, xUnconfirmed));
        if (pendingRight > pendingLeft) {
          ctx.fillStyle = withAlpha(color, TWAP_UNCONFIRMED_ALPHA);
          ctx.fillRect(pendingLeft, y, pendingRight - pendingLeft, h);
          ctx.strokeStyle = withAlpha(color, 0.55);
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 2]);
          ctx.strokeRect(
            pendingLeft + 0.5,
            y + 0.5,
            Math.max(0, pendingRight - pendingLeft - 1),
            Math.max(0, h - 1),
          );
          ctx.setLineDash([]);
        }
      }
    }

    if (confirmedRight > confirmedLeft) {
      ctx.fillStyle = withAlpha(color, confirmedAlpha);
      ctx.fillRect(confirmedLeft, y, confirmedRight - confirmedLeft, h);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(
        confirmedLeft + 0.5,
        y + 0.5,
        Math.max(0, confirmedRight - confirmedLeft - 1),
        Math.max(0, h - 1),
      );

      const label = formatClusterChartTwapGanttLabel(pattern);
      if (confirmedRight - confirmedLeft >= 48) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(confirmedLeft + 2, y, Math.max(0, confirmedRight - confirmedLeft - 4), h);
        ctx.clip();
        ctx.fillStyle = passes ? '#ffffff' : withAlpha(theme.scaleText, 0.95);
        ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        // Без maxWidth у fillText — иначе canvas сжимает глифы; лишнее просто обрезается clip.
        ctx.fillText(label, confirmedLeft + 4, y + h / 2);
        ctx.restore();
      }
    }
  }
}
