import { resolveCanvasChartPanFrac } from '@/ClusterChart/deps/canvas-chart';
import { TW_CHART_THEME_COLORS, withAlpha } from '@/ClusterChart/deps/components/tw-chart-theme';
import { readCssVar } from '@/ClusterChart/deps/lib/css-color';
import { resolveOrderbookSideColors } from '@/ClusterChart/deps/Scalping/orderbook-side-colors';
import {
  CLUSTER_CHART_BUCKET_MS,
  CLUSTER_CHART_CANDLE_STRIP_W,
  CLUSTER_CHART_COL_WIDTH,
  CLUSTER_CHART_TIME_AXIS_H,
  CLUSTER_CHART_TWAP_GANTT_H,
  resolveClusterChartColumnOiDelta,
  resolveClusterChartFooterStack,
  resolveClusterChartIndicatorOverlayTops,
  resolveClusterChartLadderHeight,
  resolveClusterChartMaxAbsOiDelta,
  resolveClusterChartPanelFocusValues,
  resolveClusterChartTwapLanesFromHeight,
  type ClusterChartColumn,
  type ClusterChartPanelFocusValues,
} from './cluster-chart-build';
import {
  CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT,
  type ClusterChartVolumeColorMode,
} from './cluster-chart-volume-settings';
import type { ClusterChartLadderRow } from './cluster-chart-types';
import {
  clampClusterChartTapeW,
  CLUSTER_CHART_PANE_DIVIDER,
  CLUSTER_CHART_TAPE_DIVIDER,
  CLUSTER_CHART_TAPE_W,
  drawClusterChartTapeBubbles,
  type ClusterChartTapeAnimState,
} from './cluster-chart-tape';
import type { ScalpingOrderbookQtyFormat } from '@/ClusterChart/deps/Scalping/scalping-orderbook-draw';
import type { ScalpingOrderbookTradeCluster } from '@/ClusterChart/deps/Scalping/scalping-orderbook-types';
import type { ReplayAlgoChartMarker } from '@/ClusterChart/replay-algo-types';
import type { LargestSizeZone } from '@/ClusterChart/deps/components/chart-large-size-zones';
import {
  drawClusterChartLargeTradeMarkers,
  drawClusterChartLargeTradeZones,
  type ClusterChartLargeTradePaintHit,
} from './cluster-chart-large-trades';
import { clusterChartColumnOverlapsIceEpisode } from './cluster-chart-market-ice';
import type { ClusterChartIcebergPaintHit } from './cluster-chart-iceberg-hit';
import type { ClusterChartPositionSegment } from './cluster-chart-position';
import { drawClusterChartTwapGantt } from './cluster-chart-twap';
import type { MoexAlgoPattern } from '@/ClusterChart/deps/ScalpingMoex/detection/moex-algo-detection';
import type { ClusterChartIcebergMark } from './use-cluster-chart-icebergs';

/** Подсветка айс при hover. */
const CLUSTER_CHART_ICEBERG_HOVER_BG = 'rgba(14, 165, 233, 0.72)';

/** Формат числа объёма: compact (1.5K) или точное целое. */
export type ClusterChartQtyFormat = 'compact' | 'exact';

/** Тема отрисовки кластерного графика (копия палитры стакана). */
export interface ClusterChartTheme {
  /** Фон */
  bg: string;
  /** Основной текст */
  fg: string;
  /** Приглушённый текст */
  muted: string;
  /** Линии/сетка */
  grid: string;
  /** Покупка / бид */
  bid: string;
  /** Продажа / аск */
  ask: string;
  /** Фон шарика покупки */
  tapeBuyBg: string;
  /** Фон шарика продажи */
  tapeSellBg: string;
  /** Золотистая заливка POC */
  volumeGold: string;
  /** Фон визуального уровня (Alt+H / L) */
  visualLevelBg: string;
  /** Фон ячейки с айсбергом (как в стакане) */
  icebergBg: string;
}

const SIDE_FALLBACK = resolveOrderbookSideColors(null);
const DEFAULT_FG = 'rgba(250, 250, 250, 0.92)';
const DEFAULT_MUTED = 'rgba(161, 161, 170, 0.9)';
const DEFAULT_GRID = 'rgba(63, 63, 70, 0.55)';
const DEFAULT_BG = 'rgba(24, 24, 27, 1)';
const DEFAULT_VOLUME_GOLD = 'rgba(234, 179, 8, 0.55)';
/** Визуальный уровень L / Alt+H — янтарный (как в стакане). */
const DEFAULT_VISUAL_LEVEL_BG = 'rgba(245, 158, 11, 0.38)';
/** Айсберг — sky, как DEFAULT_ICEBERG_BG в стакане. */
const DEFAULT_ICEBERG_BG = 'rgba(14, 165, 233, 0.42)';

/** Ширина колонки цены справа, px. */
export const CLUSTER_CHART_PRICE_AXIS_W = 52;

/** Горизонтальный отступ подписи внутри оси (слева = справа). */
export const CLUSTER_CHART_PRICE_AXIS_PAD_X = 6;

/** Шрифт шкалы цены / last — как TradingView (Trebuchet). */
export const CLUSTER_CHART_PRICE_AXIS_FONT =
  '11px "Trebuchet MS", "Segoe UI", Roboto, Ubuntu, sans-serif';

/** Шрифт бейджа last price. */
export const CLUSTER_CHART_LAST_PRICE_FONT =
  'bold 11px "Trebuchet MS", "Segoe UI", Roboto, Ubuntu, sans-serif';

/** Высота бейджа last price, px. */
export const CLUSTER_CHART_LAST_PRICE_LABEL_H = 18;

/** Цвет подписей шкалы (TV scalesProperties.textColor). */
export const CLUSTER_CHART_PRICE_AXIS_TEXT = 'rgb(178, 181, 190)';

/** Текст на бейдже last price. */
export const CLUSTER_CHART_LAST_PRICE_LABEL_FG = '#ffffff';

export {
  CLUSTER_CHART_TAPE_W,
  CLUSTER_CHART_PANE_DIVIDER,
  CLUSTER_CHART_TAPE_DIVIDER,
  clampClusterChartTapeW,
};

/**
 * Раскладка: [кластеры][лента][цена].
 */
export function resolveClusterChartPaneLayout(
  width: number,
  preferredTapeW: number = CLUSTER_CHART_TAPE_W,
): {
  /** Ширина зоны кластеров */
  clusterW: number;
  /** Ширина ленты */
  tapeW: number;
  /** Ширина оси цены */
  axisW: number;
  /** Левый край кластеров */
  clusterLeft: number;
  /** Левый край ленты */
  tapeLeft: number;
  /** Левый край оси цены */
  axisLeft: number;
} {
  const axisW = CLUSTER_CHART_PRICE_AXIS_W;
  const axisDivider = CLUSTER_CHART_PANE_DIVIDER;
  // preferredTapeW <= 0 — лента выключена.
  const tapeW =
    preferredTapeW > 0 ? clampClusterChartTapeW(preferredTapeW, width) : 0;
  // Разделители: кластеры|лента (если лента вкл.) и лента|цена.
  const tapeDivider = tapeW > 0 ? CLUSTER_CHART_TAPE_DIVIDER : 0;
  const clusterW = Math.max(0, width - tapeW - axisW - axisDivider - tapeDivider);
  const clusterLeft = 0;
  const tapeLeft = clusterW + tapeDivider;
  const axisLeft = tapeLeft + tapeW + axisDivider;
  return { clusterW, tapeW, axisW, clusterLeft, tapeLeft, axisLeft };
}

/** Мин. высота строки лестницы, px. */
export const CLUSTER_CHART_MIN_ROW_H = 14;

/** Доля ширины колонки под бар объёма (как body свечи на canvas). */
export const CLUSTER_CHART_VOLUME_BAR_RATIO = 0.88;

/** Прозрачность баров объёма (как volumeUp/Down на canvas). */
export const CLUSTER_CHART_VOLUME_BAR_ALPHA = 0.35;

/** Полоса над барами Vol под цифру объёма, px. */
export const CLUSTER_CHART_VOLUME_BAR_LABEL_H = 13;

/** Шрифт цифры объёма над баром гистограммы. */
const CLUSTER_CHART_VOLUME_BAR_LABEL_FONT =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

/** Прозрачность баров дельты OI. */
export const CLUSTER_CHART_OI_BAR_ALPHA = 0.5;

/** Целевой интервал между подписями шкалы, px (зависит от зума через rowH). */
export const CLUSTER_CHART_PRICE_AXIS_LABEL_TARGET_PX = 48;

/** Кандидаты «красивого» шага в тиках (как TV). */
const CLUSTER_CHART_PRICE_AXIS_NICE_STEPS = [
  1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000,
] as const;

/**
 * Округляет мин. шаг тиков вверх до «красивого» числа.
 */
export function niceClusterChartPriceAxisStepTicks(minStepTicks: number): number {
  const min = Math.max(1, Math.ceil(minStepTicks));
  for (const candidate of CLUSTER_CHART_PRICE_AXIS_NICE_STEPS) {
    if (candidate >= min) return candidate;
  }
  const mag = 10 ** Math.floor(Math.log10(min));
  const n = min / mag;
  if (n <= 1) return mag;
  if (n <= 2) return 2 * mag;
  if (n <= 5) return 5 * mag;
  return 10 * mag;
}

/**
 * Шаг подписей шкалы в тиках от высоты строки (зума по цене).
 */
export function resolveClusterChartPriceAxisLabelStepTicks(
  rowHeightPx: number,
  targetPx: number = CLUSTER_CHART_PRICE_AXIS_LABEL_TARGET_PX,
): number {
  const rowH = rowHeightPx > 0 && Number.isFinite(rowHeightPx) ? rowHeightPx : CLUSTER_CHART_MIN_ROW_H;
  const target = targetPx > 0 && Number.isFinite(targetPx) ? targetPx : CLUSTER_CHART_PRICE_AXIS_LABEL_TARGET_PX;
  return niceClusterChartPriceAxisStepTicks(target / rowH);
}

/**
 * Показывать ли цену на правой шкале (каждые stepTicks).
 */
export function shouldShowClusterChartPriceAxisLabel(
  price: number,
  tick: number,
  stepTicks: number,
): boolean {
  if (!(Number.isFinite(price) && price > 0)) return false;
  const t = tick > 0 && Number.isFinite(tick) ? tick : 1;
  const step = stepTicks > 0 ? Math.floor(stepTicks) : 1;
  const tickKey = Math.round(price / t);
  return tickKey % step === 0;
}

/**
 * Layout строк с непрерывным якорем по centerPrice (если задан).
 */
export function resolveClusterChartRowLayout(
  ladderHeight: number,
  ladder: readonly ClusterChartLadderRow[],
  rowHeightPx: number | undefined,
  centerPrice: number | null | undefined,
  displayTick: number,
): Array<{ y: number; h: number }> {
  const anchor =
    centerPrice != null &&
    Number.isFinite(centerPrice) &&
    centerPrice > 0 &&
    Number.isFinite(displayTick) &&
    displayTick > 0
      ? { centerPrice, displayTick, ladder }
      : null;
  return buildClusterChartRowLayout(ladderHeight, ladder.length, rowHeightPx, anchor);
}

/**
 * Горизонтальная сетка по тем же ценам, что подписи шкалы.
 * Линии всегда от left до right (до оси), независимо от сдвига колонок.
 */
export function drawClusterChartPriceLabelGrid(
  ctx: CanvasRenderingContext2D,
  opts: {
    /** Левый край (обычно 0) */
    left: number;
    /** Правый край (обычно axisLeft — до шкалы цены) */
    right: number;
    ladderHeight: number;
    ladder: readonly ClusterChartLadderRow[];
    tick: number;
    theme: ClusterChartTheme;
    /** Высота строки зума, px */
    rowHeightPx?: number;
    /** Центр цены для непрерывного якоря */
    centerPrice?: number | null;
  },
): void {
  const { left, right, ladderHeight, ladder, tick, theme, rowHeightPx, centerPrice } = opts;
  const width = right - left;
  if (!(width > 0) || !(ladderHeight > 0) || !ladder.length) return;
  const rowLayout = resolveClusterChartRowLayout(
    ladderHeight,
    ladder,
    rowHeightPx,
    centerPrice,
    tick,
  );
  const rowH =
    rowLayout[0]?.h ??
    (ladder.length > 0 ? ladderHeight / ladder.length : CLUSTER_CHART_MIN_ROW_H);
  const labelStepTicks = resolveClusterChartPriceAxisLabelStepTicks(rowH);
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i];
    const layout = rowLayout[i];
    if (!row || !layout) continue;
    if (!shouldShowClusterChartPriceAxisLabel(row.price, tick, labelStepTicks)) continue;
    const y = Math.round(layout.y + layout.h / 2) + 0.5;
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
  }
  ctx.stroke();
}

/**
 * Тема как у реплея/TradingView-стакана.
 */
export function resolveClusterChartTheme(): ClusterChartTheme {
  const colors = TW_CHART_THEME_COLORS;
  const side = resolveOrderbookSideColors(
    typeof document !== 'undefined' ? document.documentElement : null,
  );
  return {
    bg: colors.background,
    fg: colors.crosshair,
    muted: colors.scaleText,
    grid: colors.grid,
    bid: side.buy,
    ask: side.sell,
    tapeBuyBg: side.buySoft,
    tapeSellBg: side.sellSoft,
    volumeGold: withAlpha(colors.primary, 0.6),
    visualLevelBg: DEFAULT_VISUAL_LEVEL_BG,
    icebergBg: DEFAULT_ICEBERG_BG,
  };
}

/** Якорь непрерывного vertical zoom: цена в центре панели. */
export interface ClusterChartRowLayoutAnchor {
  /** Цена в центре панели */
  centerPrice: number;
  /** Шаг ряда (displayTick) */
  displayTick: number;
  /** Лестница цен (та же, что рисуем) */
  ladder: readonly ClusterChartLadderRow[];
}

/**
 * Layout строк лестницы (y/h).
 * С якорем — непрерывный зум вокруг centerPrice (цена→Y без скачков rowCount).
 * Без якоря — блок строк центрируется в панели.
 */
export function buildClusterChartRowLayout(
  height: number,
  rowCount: number,
  rowHeightPx?: number,
  anchor?: ClusterChartRowLayoutAnchor | null,
): Array<{ y: number; h: number }> {
  if (rowCount <= 0) return [];
  const panelH = Math.max(1, height);
  const rowH =
    rowHeightPx != null && Number.isFinite(rowHeightPx) && rowHeightPx > 0
      ? rowHeightPx
      : panelH / rowCount;

  if (
    anchor &&
    Number.isFinite(anchor.centerPrice) &&
    anchor.centerPrice > 0 &&
    Number.isFinite(anchor.displayTick) &&
    anchor.displayTick > 0 &&
    anchor.ladder.length > 0
  ) {
    const centerY = panelH / 2;
    const rows: Array<{ y: number; h: number }> = [];
    const n = Math.min(rowCount, anchor.ladder.length);
    for (let i = 0; i < n; i++) {
      const price = anchor.ladder[i]?.price;
      if (!(price != null && Number.isFinite(price))) {
        rows.push({ y: i * rowH, h: rowH });
        continue;
      }
      const yMid = centerY - ((price - anchor.centerPrice) / anchor.displayTick) * rowH;
      rows.push({ y: yMid - rowH / 2, h: rowH });
    }
    return rows;
  }

  const used = rowH * rowCount;
  const y0 = (panelH - used) / 2;
  const rows: Array<{ y: number; h: number }> = [];
  for (let i = 0; i < rowCount; i++) {
    rows.push({ y: y0 + i * rowH, h: rowH });
  }
  return rows;
}

/**
 * Знаков после запятой у числа.
 */
export function countClusterChartPriceDecimals(price: number): number {
  if (!Number.isFinite(price)) return 0;
  const s = price.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

/**
 * Шаг пустых уровней по знакам цены.
 */
export function inferClusterChartTick(prices: readonly number[]): number {
  if (!prices.length) return 1;
  let maxDec = 0;
  for (const p of prices) {
    maxDec = Math.max(maxDec, countClusterChartPriceDecimals(p));
  }
  const tick = 10 ** -maxDec;
  return Number.isFinite(tick) && tick > 0 ? tick : 1;
}

/**
 * Округление цены к шагу тика.
 */
export function roundClusterChartPriceToTick(price: number, tick: number): number {
  if (!(Number.isFinite(price) && Number.isFinite(tick) && tick > 0)) return price;
  const decimals = Math.min(
    10,
    Math.max(countClusterChartPriceDecimals(tick), countClusterChartPriceDecimals(price)),
  );
  const rounded = Math.round(price / tick) * tick;
  return Number(rounded.toFixed(decimals));
}

/**
 * Лестница цен вокруг center (ключи displayTick).
 * Дробная часть center учитывается в layout (якорь), здесь — покрытие панели.
 */
export function buildClusterChartLadder(
  centerPrice: number,
  tick: number,
  rowCount: number,
): ClusterChartLadderRow[] {
  if (!(rowCount > 0) || !(tick > 0) || !(Number.isFinite(centerPrice) && centerPrice > 0)) {
    return [];
  }
  const centerKey = centerPrice / tick;
  // floor: дробный сдвиг уходит в Y-якорь, без скачка Math.round при зуме.
  const topKey = Math.floor(centerKey + (rowCount - 1) / 2 + 1e-9);
  const out: ClusterChartLadderRow[] = [];
  for (let i = 0; i < rowCount; i++) {
    const key = topKey - i;
    out.push({ price: roundClusterChartPriceToTick(key * tick, tick) });
  }
  return out;
}

/** Мин. высота строки на экране при вертикальном сжатии. */
export const CLUSTER_CHART_PRICE_ROW_H_VISUAL_MIN = 8;

/**
 * Вертикальный зум → высота строки + агрегация.
 * `priceRowH` = px на базовый тик (непрерывно).
 * Ниже visual min: stepTicks = ceil(visualMin / px), visualRowH = stepTicks × px
 * (масштаб цена→Y остаётся непрерывным, без nice-скачков 1→2→5).
 */
export function resolveClusterChartPriceZoom(opts: {
  /** Высота панели цены, px */
  ladderHeight: number;
  /** Логический зум: px на базовый тик */
  priceRowH: number;
  /** Базовый тик инструмента */
  baseTick: number;
  /** Мин. высота строки на экране */
  visualMinRowH?: number;
  /** Абсолютный мин. логического зума */
  logicMinRowH?: number;
  /** Макс. логического зума */
  logicMaxRowH?: number;
}): {
  /** Высота строки на экране (stepTicks × px на базовый тик) */
  visualRowH: number;
  /** Число строк лестницы */
  rowCount: number;
  /** Сколько базовых тиков в одной строке */
  stepTicks: number;
  /** Шаг цены ряда (= baseTick × stepTicks) */
  displayTick: number;
  /** Px на базовый тик (тот же непрерывный зум) */
  pxPerBaseTick: number;
} {
  const visualMin =
    opts.visualMinRowH != null && opts.visualMinRowH > 0
      ? opts.visualMinRowH
      : CLUSTER_CHART_PRICE_ROW_H_VISUAL_MIN;
  const logicMin = opts.logicMinRowH != null && opts.logicMinRowH > 0 ? opts.logicMinRowH : 1;
  const logicMax = opts.logicMaxRowH != null && opts.logicMaxRowH > 0 ? opts.logicMaxRowH : 48;
  const baseTick = opts.baseTick > 0 && Number.isFinite(opts.baseTick) ? opts.baseTick : 1;
  const desired = Number.isFinite(opts.priceRowH) ? opts.priceRowH : visualMin;
  const pxPerBaseTick = Math.max(logicMin, Math.min(logicMax, desired));
  let stepTicks = 1;
  if (pxPerBaseTick < visualMin - 1e-9) {
    stepTicks = Math.max(1, Math.ceil(visualMin / pxPerBaseTick - 1e-9));
  }
  const visualRowH = stepTicks * pxPerBaseTick;
  const panelH = Math.max(1, opts.ladderHeight);
  // +2: запас на дробный якорь (частично видимые строки сверху/снизу).
  const rowCount = Math.max(8, Math.ceil(panelH / Math.max(1e-6, visualRowH)) + 2);
  return {
    visualRowH,
    rowCount,
    stepTicks,
    displayTick: baseTick * stepTicks,
    pxPerBaseTick,
  };
}

/**
 * Суммирует ячейки колонки в строки лестницы (агрегация при stepTicks &gt; 1).
 */
export function aggregateClusterChartCellsToLadder(opts: {
  /** Ячейки колонки: tickKey базового тика → объёмы */
  cells: ReadonlyMap<number, { buyQty: number; sellQty: number }>;
  /** Лестница (шаг = displayTick) */
  ladder: readonly ClusterChartLadderRow[];
  /** Базовый тик инструмента */
  baseTick: number;
  /** Шаг ряда на экране */
  displayTick: number;
}): Array<{ buyQty: number; sellQty: number } | null> {
  const { cells, ladder, baseTick, displayTick } = opts;
  const out: Array<{ buyQty: number; sellQty: number } | null> = ladder.map(() => null);
  if (!ladder.length || !(baseTick > 0) || !(displayTick > 0)) return out;

  const stepTicks = Math.max(1, Math.round(displayTick / baseTick));
  const rowByDisplayKey = new Map<number, number>();
  for (let r = 0; r < ladder.length; r++) {
    const row = ladder[r];
    if (!row) continue;
    rowByDisplayKey.set(Math.round(row.price / displayTick), r);
  }

  for (const [baseKey, cell] of cells) {
    // floor по stepTicks: 100 и 101 при step=2 → одна строка 100.
    const displayKey = Math.floor(baseKey / stepTicks);
    const r = rowByDisplayKey.get(displayKey);
    if (r == null) continue;
    const prev = out[r];
    if (!prev) {
      out[r] = { buyQty: cell.buyQty, sellQty: cell.sellQty };
    } else {
      prev.buyQty += cell.buyQty;
      prev.sellQty += cell.sellQty;
    }
  }
  return out;
}

/**
 * Компактный объём: 1.2K / 3.4M / 850.
 */
export function formatClusterChartQty(qty: number): string {
  if (!(Number.isFinite(qty) && qty > 0)) return '';
  const abs = Math.floor(Math.abs(qty));
  if (!(abs > 0)) return '';
  if (abs >= 1_000_000) {
    const n = abs / 1_000_000;
    const fixed = n >= 10 ? n.toFixed(0) : n.toFixed(1);
    return `${fixed.replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000) {
    const n = abs / 1_000;
    const fixed = n >= 10 ? n.toFixed(0) : n.toFixed(1);
    return `${fixed.replace(/\.0$/, '')}K`;
  }
  return String(abs);
}

/**
 * Объём без compact.
 */
export function formatClusterChartQtyExact(qty: number): string {
  if (!(Number.isFinite(qty) && qty > 0)) return '';
  const abs = Math.floor(Math.abs(qty));
  return abs > 0 ? String(abs) : '';
}

/**
 * Объём по выбранному формату.
 */
export function formatClusterChartQtyByMode(
  qty: number,
  mode: ClusterChartQtyFormat = 'exact',
): string {
  return mode === 'exact' ? formatClusterChartQtyExact(qty) : formatClusterChartQty(qty);
}

/**
 * Знаковое compact-число для лейбла ΔOI (+1.2K / −850 / 0).
 */
export function formatClusterChartSignedQty(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (value === 0) return '0';
  const body =
    formatClusterChartQty(Math.abs(value)) || String(Math.floor(Math.abs(value)));
  return value > 0 ? `+${body}` : `−${body}`;
}

/**
 * Кегль цифры объёма над баром: мельче на узких колонках.
 */
export function resolveClusterChartVolumeBarLabelFontPx(colW: number): number {
  return colW >= 32 ? 9 : 8;
}

/**
 * Высота баров Vol после полосы под цифру сверху.
 */
export function resolveClusterChartVolumeBarMaxHeight(volumeH: number): number {
  if (!(volumeH > CLUSTER_CHART_VOLUME_BAR_LABEL_H + 1)) {
    return Math.max(1, volumeH);
  }
  return Math.max(1, volumeH - CLUSTER_CHART_VOLUME_BAR_LABEL_H);
}

/**
 * Подпись объёма над баром: compact, чтобы цифра не наезжала на соседний столбик.
 * Точное число — только если колонка широкая и оно влезает целиком.
 */
export function resolveClusterChartVolumeBarLabel(
  vol: number,
  maxWidth: number,
  measureWidth: (text: string) => number,
): string {
  const compact = formatClusterChartQty(vol);
  if (!compact) return '';
  const exact = formatClusterChartQtyExact(vol);
  if (exact && maxWidth >= 48 && measureWidth(exact) <= maxWidth) return exact;
  return compact;
}

/**
 * Группирует целую часть тонким пробелом (как TradingView: 83 256).
 */
export function formatClusterChartPriceGroupedInteger(intPart: string): string {
  const raw = intPart.replace(/[^\d-]/g, '');
  const neg = raw.startsWith('-');
  const digits = neg ? raw.slice(1) : raw;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return neg ? `−${grouped}` : grouped;
}

/**
 * Подпись цены в стиле TradingView (тонкий пробел между тысячами).
 */
export function formatClusterChartPrice(price: number, decimals?: number): string {
  if (!(Number.isFinite(price))) return '—';
  if (price === 0) return '0';
  const dec =
    decimals != null && Number.isFinite(decimals) && decimals >= 0
      ? Math.max(0, Math.min(12, Math.floor(decimals)))
      : countClusterChartPriceDecimals(Math.abs(price));
  const fixed = Math.abs(price).toFixed(dec);
  const [intPart, frac] = fixed.split('.');
  const grouped = formatClusterChartPriceGroupedInteger(intPart ?? '0');
  const body = frac != null && dec > 0 ? `${grouped}.${frac}` : grouped;
  return price < 0 ? `−${body}` : body;
}

/**
 * Полоска open→close слева от ячеек кластера (только тело/тень OHLC в видимом диапазоне цен).
 */
function drawClusterCandleStrip(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    stripW: number;
    open: number;
    close: number;
    high: number;
    low: number;
    /** Макс. цена видимой лестницы */
    ladderMax: number;
    /** Мин. цена видимой лестницы */
    ladderMin: number;
    priceToRow: (price: number) => { y: number; h: number } | null;
    theme: ClusterChartTheme;
  },
): void {
  const { x, stripW, open, close, high, low, ladderMax, ladderMin, priceToRow, theme } = opts;
  if (!(open > 0 && close > 0)) return;
  if (!(ladderMax >= ladderMin)) return;
  // Полностью вне видимой области — не рисуем (иначе липнет к краю красным/зелёным).
  if (high < ladderMin || low > ladderMax) return;

  const clipPrice = (price: number): number =>
    Math.min(ladderMax, Math.max(ladderMin, price));

  const rowOpen = priceToRow(clipPrice(open));
  const rowClose = priceToRow(clipPrice(close));
  const rowHigh = priceToRow(clipPrice(high));
  const rowLow = priceToRow(clipPrice(low));
  if (!rowOpen || !rowClose) return;

  const bull = close >= open;
  const stripColor = bull ? theme.bid : theme.ask;

  if (rowHigh && rowLow) {
    const y1 = Math.min(rowHigh.y, rowLow.y);
    const y2 = Math.max(rowHigh.y + rowHigh.h, rowLow.y + rowLow.h);
    ctx.strokeStyle = stripColor;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + stripW / 2, y1);
    ctx.lineTo(x + stripW / 2, y2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const bodyTop = Math.min(rowOpen.y, rowClose.y);
  const bodyBot = Math.max(rowOpen.y + rowOpen.h, rowClose.y + rowClose.h);
  const bodyH = Math.max(2, bodyBot - bodyTop);
  ctx.fillStyle = stripColor;
  ctx.fillRect(x + 0.5, bodyTop, stripW - 1, bodyH);
}

/**
 * Подпись времени колонки.
 * ТФ < 1s — с миллисекундами (HH:mm:ss.SSS), иначе до секунд / минут.
 */
export function formatClusterChartColumnTime(bucketStartMs: number, bucketMs: number): string {
  const d = new Date(bucketStartMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  if (bucketMs < 1_000) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad3(d.getMilliseconds())}`;
  }
  if (bucketMs < 60_000) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Мин. ширина на одну подпись времени, px (как у TV / screener). */
const CLUSTER_CHART_TIME_LABEL_MIN_PX = 72;

/** Мин. ширина подписи с миллисекундами (HH:mm:ss.SSS). */
const CLUSTER_CHART_TIME_LABEL_MIN_PX_MS = 96;

/** «Круглые» шаги оси времени, мс. */
const CLUSTER_CHART_NICE_TIME_STEPS_MS = [
  200, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000,
  900_000, 1_800_000, 3_600_000, 7_200_000, 14_400_000, 43_200_000, 86_400_000,
] as const;

/**
 * Подбирает шаг времени под целевое число меток.
 */
function resolveClusterChartNiceTimeStepMs(spanMs: number, targetLabels: number): number {
  const raw = spanMs / Math.max(1, targetLabels - 1);
  for (const step of CLUSTER_CHART_NICE_TIME_STEPS_MS) {
    if (step >= raw) return step;
  }
  return CLUSTER_CHART_NICE_TIME_STEPS_MS[CLUSTER_CHART_NICE_TIME_STEPS_MS.length - 1]!;
}

/**
 * Индексы колонок для оси времени: не под каждой свечой, а с шагом как у TV.
 * @param bucketMs — ТФ колонки: для <1s шире мин. зазор под HH:mm:ss.SSS
 */
export function pickClusterChartTimeLabelIndices(
  columns: readonly { bucketStartMs: number }[],
  plotWidth: number,
  colW: number,
  bucketMs: number = 60_000,
): number[] {
  const n = columns.length;
  if (n <= 0 || !(plotWidth > 0)) return [];
  if (n === 1) return [0];

  const labelMinPx =
    bucketMs > 0 && bucketMs < 1_000
      ? CLUSTER_CHART_TIME_LABEL_MIN_PX_MS
      : CLUSTER_CHART_TIME_LABEL_MIN_PX;
  const maxLabels = Math.max(2, Math.min(8, Math.floor(plotWidth / labelMinPx)));
  if (n <= maxLabels) {
    return Array.from({ length: n }, (_, i) => i);
  }

  const first = columns[0]!.bucketStartMs;
  const last = columns[n - 1]!.bucketStartMs;
  const spanMs = Math.max(0, last - first);
  const stepMs = resolveClusterChartNiceTimeStepMs(spanMs, maxLabels);
  const minGapCols = Math.max(1, Math.ceil((labelMinPx * 0.85) / Math.max(1, colW)));

  const idxs: number[] = [];
  let lastIdx = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i += 1) {
    const t = columns[i]!.bucketStartMs;
    if (t % stepMs !== 0) continue;
    if (i - lastIdx < minGapCols) continue;
    idxs.push(i);
    lastIdx = i;
    if (idxs.length >= maxLabels) break;
  }
  if (idxs.length >= 2) return idxs;

  const even: number[] = [];
  for (let i = 0; i < maxLabels; i += 1) {
    even.push(Math.round((i * (n - 1)) / (maxLabels - 1)));
  }
  return [...new Set(even)];
}

/** Отметка таймлайна (слот колонки или экстраполяция в пустоту). */
export interface ClusterChartTimelineMark {
  /** Центр слота, css px */
  x: number;
  /** Время бакета, ms */
  timeMs: number;
}

/**
 * Слоты таймлайна на всю ширину панели: свечи + пустые слева/справа по bucketMs.
 */
export function buildClusterChartTimelineMarks(opts: {
  columns: readonly { bucketStartMs: number }[];
  startX: number;
  colW: number;
  bucketMs: number;
  timelineLeft: number;
  timelineWidth: number;
}): ClusterChartTimelineMark[] {
  const { columns, startX, colW, bucketMs, timelineLeft, timelineWidth } = opts;
  if (!(colW > 0) || !(timelineWidth > 0) || !(bucketMs > 0) || !columns.length) return [];
  const tlRight = timelineLeft + timelineWidth;
  const marks: ClusterChartTimelineMark[] = [];

  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i];
    if (!col || !(col.bucketStartMs > 0)) continue;
    marks.push({
      x: startX + i * colW + colW / 2,
      timeMs: col.bucketStartMs,
    });
  }
  if (!marks.length) return [];

  // Пустые слоты слева от первой свечи.
  let leftTime = marks[0]!.timeMs - bucketMs;
  let leftX = marks[0]!.x - colW;
  while (leftX >= timelineLeft) {
    marks.unshift({ x: leftX, timeMs: leftTime });
    leftTime -= bucketMs;
    leftX -= colW;
  }

  // Пустые слоты справа от последней свечи — до конца панели.
  let rightTime = marks[marks.length - 1]!.timeMs + bucketMs;
  let rightX = marks[marks.length - 1]!.x + colW;
  while (rightX <= tlRight) {
    marks.push({ x: rightX, timeMs: rightTime });
    rightTime += bucketMs;
    rightX += colW;
  }

  return marks;
}

/**
 * Панель объёма (гистограмма) + ось времени под колонками.
 */
/**
 * Макс. суммарный объём по колонкам (для шкалы Vol).
 */
export function resolveClusterChartMaxVolume(columns: readonly ClusterChartColumn[]): number {
  let maxVol = 0;
  for (const col of columns) {
    const vol = Math.floor(col.totalBuy + col.totalSell);
    if (vol > maxVol) maxVol = vol;
  }
  return maxVol;
}

/** Сторона бара Vol: лонг / шорт / равные объёмы. */
export type ClusterChartVolumeBarSide = 'bull' | 'bear' | 'flat';

/**
 * Сторона бара объёма: по свечке или по дельте buy−sell.
 */
export function resolveClusterChartVolumeBarSide(
  col: Pick<ClusterChartColumn, 'open' | 'close' | 'totalBuy' | 'totalSell'>,
  mode: ClusterChartVolumeColorMode = CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT,
): ClusterChartVolumeBarSide {
  if (mode === 'delta') {
    if (col.totalBuy > col.totalSell) return 'bull';
    if (col.totalSell > col.totalBuy) return 'bear';
    return 'flat';
  }
  return col.close >= col.open ? 'bull' : 'bear';
}

/**
 * Цвет бара / лейбла Vol по стороне.
 */
export function resolveClusterChartVolumeBarColor(
  theme: ClusterChartTheme,
  side: ClusterChartVolumeBarSide,
): string {
  if (side === 'bull') return theme.bid;
  if (side === 'bear') return theme.ask;
  return theme.muted;
}

/**
 * Панель объёма + ось времени под кластерами (бары как на canvas-свечах).
 */
function drawClusterChartVolumeAndTime(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    ladderHeight: number;
    columns: readonly ClusterChartColumn[];
    colW: number;
    startX: number;
    theme: ClusterChartTheme;
    bucketMs: number;
    /** Мин. объём: ниже — серый полупрозрачный */
    minVolumeFilter?: number;
    /**
     * Полоса таймлайна на всю ширину панели (до оси), не только по свечам.
     * По умолчанию — left/width колонок.
     */
    timelineLeft?: number;
    timelineWidth?: number;
    /** TWAP-паттерны для Gantt под объёмом */
    twapPatterns?: readonly MoexAlgoPattern[];
    /** Мин. объём TWAP в минуту; ниже — серый */
    twapMinVolumePerMin?: number;
    /** Высота панели TWAP, px (ресайз) */
    twapH?: number;
    /** Сегменты позиции (market-ice) под TWAP */
    positionSegments?: readonly ClusterChartPositionSegment[];
    /** Панель ΔOI (фьючерсы) */
    showOiPanel?: boolean;
    /** Высота панели Vol, px (ресайз) */
    volumePanelH?: number;
    /** Высота панели OI, px (ресайз) */
    oiPanelH?: number;
    /** Значения лейблов Vol / OI (hover или последняя колонка) */
    panelFocus?: ClusterChartPanelFocusValues | null;
    /** Цвет бара Vol: свечка или дельта */
    volumeColorMode?: ClusterChartVolumeColorMode;
  },
): number {
  const {
    left,
    width,
    ladderHeight,
    columns,
    colW,
    startX,
    theme,
    bucketMs,
    minVolumeFilter = 0,
    timelineLeft = left,
    timelineWidth = width,
    twapPatterns = [],
    twapMinVolumePerMin = 0,
    twapH: twapHOpt = CLUSTER_CHART_TWAP_GANTT_H,
    showOiPanel = true,
    volumePanelH,
    oiPanelH,
    panelFocus = null,
    volumeColorMode = CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT,
  } = opts;
  const volumeFilter =
    Number.isFinite(minVolumeFilter) && minVolumeFilter > 0 ? minVolumeFilter : 0;
  const stack = resolveClusterChartFooterStack(twapHOpt, {
    showOi: showOiPanel,
    volumeH: volumePanelH,
    oiH: oiPanelH,
  });
  const { volumeH, oiH, twapH, timeH } = stack;
  const twapMaxLanes = resolveClusterChartTwapLanesFromHeight(twapH);
  // Vol/OI/TWAP — оверлей внизу лестницы (ленту не ужимают).
  const { volumeTop, oiTop, twapTop, timeTop } = resolveClusterChartIndicatorOverlayTops(
    ladderHeight,
    stack,
  );
  const tlLeft = Number.isFinite(timelineLeft) ? timelineLeft : left;
  const tlWidth =
    Number.isFinite(timelineWidth) && timelineWidth > 0 ? timelineWidth : width;
  const focus = panelFocus ?? resolveClusterChartPanelFocusValues(columns);

  /**
   * Непрозрачный фон панелей — перекрывает footprint в зоне оверлея.
   * Таймлайн — на ширину timeline (обычно только кластеры, не лента).
   */
  ctx.fillStyle = theme.bg;
  ctx.fillRect(tlLeft, volumeTop, tlWidth, Math.max(0, timeTop + timeH - volumeTop));

  // Разделитель кластеры / Vol — отдельная панель, как у OI.
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = CLUSTER_CHART_TAPE_DIVIDER;
  ctx.beginPath();
  ctx.moveTo(tlLeft, volumeTop);
  ctx.lineTo(tlLeft + tlWidth, volumeTop);
  ctx.stroke();

  const maxVol = resolveClusterChartMaxVolume(columns);

  const barW = Math.max(1, Math.min(colW - 0.5, colW * CLUSTER_CHART_VOLUME_BAR_RATIO));
  const volumeBarMaxH = resolveClusterChartVolumeBarMaxHeight(volumeH);
  const volumeLabelFontPx = resolveClusterChartVolumeBarLabelFontPx(colW);
  const volumeLabelMaxW = Math.max(1, colW - 1);

  ctx.save();
  ctx.beginPath();
  ctx.rect(tlLeft, volumeTop, tlWidth, volumeH);
  ctx.clip();

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    if (!col) continue;
    const vol = Math.floor(col.totalBuy + col.totalSell);
    if (!(maxVol > 0 && vol > 0)) continue;
    const side = resolveClusterChartVolumeBarSide(col, volumeColorMode);
    const t = Math.min(1, vol / maxVol);
    const vh = Math.max(1, t * volumeBarMaxH);
    const yVolTop = volumeTop + volumeH - vh;
    const filtered = volumeFilter > 0 && vol < volumeFilter;
    const barColor = filtered ? theme.muted : resolveClusterChartVolumeBarColor(theme, side);
    ctx.fillStyle = filtered
      ? withAlpha(theme.muted, 0.28)
      : withAlpha(barColor, CLUSTER_CHART_VOLUME_BAR_ALPHA);
    const x = startX + i * colW + (colW - barW) / 2;
    ctx.fillRect(x, yVolTop, barW, vh);

    ctx.font = `${volumeLabelFontPx}px ${CLUSTER_CHART_VOLUME_BAR_LABEL_FONT}`;
    const volLabel = resolveClusterChartVolumeBarLabel(vol, volumeLabelMaxW, (text) =>
      ctx.measureText(text).width,
    );
    if (!volLabel) continue;
    ctx.fillStyle = filtered ? withAlpha(theme.muted, 0.75) : withAlpha(theme.fg, 0.95);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const labelY = Math.max(volumeTop + volumeLabelFontPx + 1, yVolTop - 1);
    ctx.fillText(volLabel, startX + i * colW + colW / 2, labelY, volumeLabelMaxW);
  }
  ctx.restore();

  const panelFont = '12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.font = panelFont;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const volTitle = 'Vol';
  const volValue =
    formatClusterChartQty(focus.volume) ||
    (focus.volume > 0 ? String(Math.floor(focus.volume)) : '0');
  const volTitleW = ctx.measureText(`${volTitle} `).width;
  const volValueW = ctx.measureText(volValue).width;
  ctx.fillStyle = theme.bg;
  ctx.fillRect(tlLeft, volumeTop, volTitleW + volValueW + 6, 16);
  ctx.fillStyle = withAlpha(theme.muted, 0.9);
  ctx.fillText(volTitle, tlLeft + 2, volumeTop + 2);
  const focusSide =
    volumeColorMode === 'delta'
      ? resolveClusterChartVolumeBarSide(
          { open: 0, close: 0, totalBuy: focus.buy, totalSell: focus.sell },
          'delta',
        )
      : focus.bull
        ? 'bull'
        : 'bear';
  ctx.fillStyle = withAlpha(resolveClusterChartVolumeBarColor(theme, focusSide), 0.95);
  ctx.fillText(volValue, tlLeft + 2 + volTitleW, volumeTop + 2);

  if (oiH > 0) {
    // Панель ΔOI: гистограмма от нулевой линии (рост вверх / падение вниз).
    const maxAbsOi = resolveClusterChartMaxAbsOiDelta(columns);
    const oiZeroY = oiTop + oiH / 2;
    // Разделитель Vol / OI.
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = CLUSTER_CHART_TAPE_DIVIDER;
    ctx.beginPath();
    ctx.moveTo(tlLeft, oiTop);
    ctx.lineTo(tlLeft + tlWidth, oiTop);
    ctx.stroke();
    ctx.strokeStyle = withAlpha(theme.grid, 0.85);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tlLeft, oiZeroY + 0.5);
    ctx.lineTo(tlLeft + tlWidth, oiZeroY + 0.5);
    ctx.stroke();
    if (maxAbsOi > 0) {
      for (let i = 0; i < columns.length; i++) {
        const delta = resolveClusterChartColumnOiDelta(columns, i);
        if (delta == null || delta === 0) continue;
        const t = Math.min(1, Math.abs(delta) / maxAbsOi);
        const barH = Math.max(1, t * (oiH / 2 - 1));
        const x = startX + i * colW + (colW - barW) / 2;
        if (delta > 0) {
          ctx.fillStyle = withAlpha(theme.bid, CLUSTER_CHART_OI_BAR_ALPHA);
          ctx.fillRect(x, oiZeroY - barH, barW, barH);
        } else {
          ctx.fillStyle = withAlpha(theme.ask, CLUSTER_CHART_OI_BAR_ALPHA);
          ctx.fillRect(x, oiZeroY, barW, barH);
        }
      }
    }
    ctx.font = panelFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const oiTitle = 'OI Δ';
    ctx.fillStyle = withAlpha(theme.muted, 0.9);
    ctx.fillText(oiTitle, tlLeft + 2, oiTop + 2);
    if (focus.oiDelta != null) {
      const oiValue = formatClusterChartSignedQty(focus.oiDelta);
      if (oiValue) {
        const oiTitleW = ctx.measureText(`${oiTitle} `).width;
        ctx.fillStyle = withAlpha(
          focus.oiDelta >= 0 ? theme.bid : theme.ask,
          0.95,
        );
        ctx.fillText(oiValue, tlLeft + 2 + oiTitleW, oiTop + 2);
      }
    }
  }

  // Разделитель Vol|OI / TWAP.
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = CLUSTER_CHART_TAPE_DIVIDER;
  ctx.beginPath();
  ctx.moveTo(tlLeft, twapTop);
  ctx.lineTo(tlLeft + tlWidth, twapTop);
  ctx.stroke();

  drawClusterChartTwapGantt(ctx, {
    left: tlLeft,
    width: tlWidth,
    top: twapTop,
    height: twapH,
    columns,
    startX,
    colW,
    bucketMs,
    patterns: twapPatterns,
    minVolumePerMin: twapMinVolumePerMin,
    maxLanes: twapMaxLanes,
  });

  // Подпись TWAP — как Vol/OI, в углу панели.
  ctx.font = panelFont;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = withAlpha(theme.muted, 0.9);
  ctx.fillText('TWAP', tlLeft + 2, twapTop + 2);

  // Позиция — в ClusterChartPositionDock (таймлайн + таблица), не canvas-гантт.

  // Разделитель TWAP / time.
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = CLUSTER_CHART_TAPE_DIVIDER;
  ctx.beginPath();
  ctx.moveTo(tlLeft, timeTop);
  ctx.lineTo(tlLeft + tlWidth, timeTop);
  ctx.stroke();

  const timelineMarks = buildClusterChartTimelineMarks({
    columns,
    startX,
    colW,
    bucketMs,
    timelineLeft: tlLeft,
    timelineWidth: tlWidth,
  });
  const timeLabelIdxs = pickClusterChartTimeLabelIndices(
    timelineMarks.map((m) => ({ bucketStartMs: m.timeMs })),
    tlWidth,
    colW,
    bucketMs,
  );
  ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.muted;
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  for (let li = 0; li < timeLabelIdxs.length; li += 1) {
    const mark = timelineMarks[timeLabelIdxs[li]!];
    if (!mark) continue;
    const x = mark.x;
    // Засечка на разделителе volume/time.
    ctx.beginPath();
    ctx.moveTo(x + 0.5, timeTop - 3);
    ctx.lineTo(x + 0.5, timeTop + 4);
    ctx.stroke();
    if (li === 0) ctx.textAlign = 'left';
    else if (li === timeLabelIdxs.length - 1) ctx.textAlign = 'right';
    else ctx.textAlign = 'center';
    ctx.fillText(formatClusterChartColumnTime(mark.timeMs, bucketMs), x, timeTop + timeH / 2);
  }

  return maxVol;
}

/**
 * Рисует столбики кластеров (footprint).
 * Скопировано из scalping-orderbook-draw.drawClusterColumns.
 */
export function drawClusterColumns(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    ladderHeight: number;
    footerH: number;
    columns: readonly ClusterChartColumn[];
    theme: ClusterChartTheme;
    ladder: readonly ClusterChartLadderRow[];
    /** Шаг ряда лестницы (displayTick) */
    tick: number;
    /** Базовый тик ячеек; по умолчанию = tick */
    baseTick?: number;
    /** ТФ бакета, мс */
    bucketMs?: number;
    /** Формат объёма */
    qtyFormat?: ClusterChartQtyFormat;
    /** Мин. объём: ниже — серый полупрозрачный */
    minVolumeFilter?: number;
    /** Высота строки зума, px (попиксельный vertical zoom) */
    rowHeightPx?: number;
    /** Центр цены для непрерывного якоря */
    centerPrice?: number | null;
    /** Цены айсбергов для подсветки ячеек */
    icebergPrices?: readonly number[];
    /**
     * Маркеры айсбергов с стороной (border: ask=шорт/красный, bid=лонг/зелёный).
     * Если заданы — имеют приоритет над icebergPrices.
     * sweepVolume + volume → полоска «удар / Σ» в ячейке.
     */
    icebergMarks?: readonly ClusterChartIcebergMark[];
    /** Левый край таймлайна (обычно 0) */
    timelineLeft?: number;
    /** Ширина таймлайна до оси цены */
    timelineWidth?: number;
    /** TWAP для Gantt */
    twapPatterns?: readonly MoexAlgoPattern[];
    /** Мин. объём TWAP в минуту; ниже — серый */
    twapMinVolumePerMin?: number;
    /** Высота панели TWAP, px */
    twapH?: number;
    /** Сегменты позиции под TWAP */
    positionSegments?: readonly ClusterChartPositionSegment[];
    /** Ключ айс-эпизода под курсором */
    hoveredIcebergEpisodeKey?: string | null;
    /** Сюда пишутся hit-rect айс после отрисовки */
    icebergHitsOut?: ClusterChartIcebergPaintHit[];
    /** Панель ΔOI (фьючерсы) */
    showOiPanel?: boolean;
    /** Высота панели Vol, px (ресайз) */
    volumePanelH?: number;
    /** Высота панели OI, px (ресайз) */
    oiPanelH?: number;
    /** Значения лейблов Vol / OI (hover или последняя колонка) */
    panelFocus?: ClusterChartPanelFocusValues | null;
    /** Цвет бара Vol: свечка или дельта */
    volumeColorMode?: ClusterChartVolumeColorMode;
  },
): number {
  const {
    left,
    width,
    ladderHeight,
    footerH,
    columns,
    theme,
    ladder,
    tick,
    bucketMs = CLUSTER_CHART_BUCKET_MS,
    qtyFormat = 'exact',
    minVolumeFilter = 0,
    rowHeightPx,
    timelineLeft,
    timelineWidth,
    twapPatterns = [],
    twapMinVolumePerMin = 0,
    twapH = CLUSTER_CHART_TWAP_GANTT_H,
    positionSegments = [],
    centerPrice,
    icebergPrices = [],
    icebergMarks = [],
    hoveredIcebergEpisodeKey = null,
    icebergHitsOut,
    showOiPanel = true,
    volumePanelH,
    oiPanelH,
    panelFocus = null,
    volumeColorMode = CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT,
  } = opts;
  if (icebergHitsOut) icebergHitsOut.length = 0;
  const volumeFilter =
    Number.isFinite(minVolumeFilter) && minVolumeFilter > 0 ? minVolumeFilter : 0;
  if (!(width > 0) || !columns.length || !ladder.length) return 0;

  const stripW = CLUSTER_CHART_CANDLE_STRIP_W;
  const visible = columns;
  const colW = Math.max(1, Math.floor(width / visible.length));
  if (!visible.length || !(colW > 0)) return 0;

  const displayTick = tick > 0 && Number.isFinite(tick) ? tick : 1;
  const baseTick =
    opts.baseTick != null && opts.baseTick > 0 && Number.isFinite(opts.baseTick)
      ? opts.baseTick
      : displayTick;

  const rowLayout = resolveClusterChartRowLayout(
    ladderHeight,
    ladder,
    rowHeightPx,
    centerPrice,
    displayTick,
  );
  const ladderMax = ladder[0]!.price;
  const ladderMin = ladder[ladder.length - 1]!.price;

  const priceToRow = (price: number): { y: number; h: number } | null => {
    if (!ladder.length) return null;
    let bestIdx = 0;
    let bestDist = Math.abs(ladder[0]!.price - price);
    for (let i = 1; i < ladder.length; i++) {
      const dist = Math.abs(ladder[i]!.price - price);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const row = rowLayout[bestIdx];
    if (!row) return null;
    return { y: row.y, h: row.h };
  };

  const font = '9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const startX = left + Math.max(0, width - visible.length * colW);

  const aggregatedByCol = visible.map((col) =>
    aggregateClusterChartCellsToLadder({
      cells: col.cells,
      ladder,
      baseTick,
      displayTick,
    }),
  );

  // Макс. объём агрегированной ячейки среди видимых колонок — шкала ширины заливки.
  let visibleMaxVol = 0;
  for (const rows of aggregatedByCol) {
    for (const cell of rows) {
      if (!cell) continue;
      const v = cell.buyQty + cell.sellQty;
      if (v > visibleMaxVol) visibleMaxVol = v;
    }
  }

  const priceEps = displayTick / 2;
  const icebergMarksEffective: readonly ClusterChartIcebergMark[] =
    icebergMarks.length > 0 ? icebergMarks : icebergPrices.map((price) => ({ price }));
  /** Мета айс-эпизода в ячейке (сторона + прострел/Σ). */
  interface IcebergCellMeta {
    /** Resting-сторона */
    side?: 'bid' | 'ask';
    /** Σ на айс */
    volume?: number;
    /** Объём прострела */
    sweepVolume?: number;
    /** Ключ эпизода для рамки (цена+время) */
    episodeKey: string;
    /** Маркер для тултипа / hover */
    mark: ClusterChartIcebergMark;
  }

  // Footprint только в зоне лестницы — иначе при скролле/зуме лезет в Vol/OI/TWAP.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-1e6, 0, 2e6, ladderHeight);
  ctx.clip();

  /**
   * Лучший айс-маркер для цены колонки с учётом окна from/to.
   * Эпизоды с from/to важнее sticky без окна (иначе заливка тянется после проедания).
   */
  const resolveIceMetaForColumn = (
    price: number,
    bucketStartMs: number,
  ): IcebergCellMeta | null => {
    let best: IcebergCellMeta | null = null;
    let bestVol = -1;
    let bestTimed = false;
    for (const mark of icebergMarksEffective) {
      if (Math.abs(mark.price - price) > priceEps) continue;
      if (!clusterChartColumnOverlapsIceEpisode(bucketStartMs, bucketMs, mark)) continue;
      const volume = mark.volume != null && mark.volume > 0 ? mark.volume : 0;
      const sweep = mark.sweepVolume != null && mark.sweepVolume > 0 ? mark.sweepVolume : 0;
      const score = volume > 0 ? volume : sweep;
      const timed =
        mark.fromMs != null && mark.fromMs > 0 && mark.toMs != null && mark.toMs > 0;
      if (bestTimed && !timed) continue;
      const bestIsInsertion = best?.mark.source === 'insertion';
      const nextIsInsertion = mark.source === 'insertion';
      // Вставка важнее tape/market на той же цене (тултип «Вставка», не «Айс»).
      if (
        timed === bestTimed &&
        score < bestVol &&
        !(nextIsInsertion && !bestIsInsertion && score >= bestVol * 0.5)
      ) {
        continue;
      }
      if (timed === bestTimed && score === bestVol && bestIsInsertion && !nextIsInsertion) {
        continue;
      }
      bestVol = score;
      bestTimed = timed;
      const fromKey = mark.fromMs != null && mark.fromMs > 0 ? String(mark.fromMs) : 'all';
      const toKey = mark.toMs != null && mark.toMs > 0 ? String(mark.toMs) : 'all';
      const episodeKey = `${price.toFixed(10)}|${mark.side ?? ''}|${fromKey}|${toKey}|${mark.source ?? ''}`;
      best = {
        ...(mark.side === 'ask' || mark.side === 'bid' ? { side: mark.side } : {}),
        ...(volume > 0 ? { volume } : {}),
        ...(sweep > 0 ? { sweepVolume: sweep } : {}),
        episodeKey,
        mark: {
          price: mark.price,
          ...(mark.side === 'ask' || mark.side === 'bid' ? { side: mark.side } : {}),
          ...(mark.source ? { source: mark.source } : {}),
          ...(volume > 0 ? { volume } : {}),
          ...(sweep > 0 ? { sweepVolume: sweep } : {}),
          ...(mark.sweepMinPrice != null && mark.sweepMinPrice > 0
            ? { sweepMinPrice: mark.sweepMinPrice }
            : {}),
          ...(mark.sweepMaxPrice != null && mark.sweepMaxPrice > 0
            ? { sweepMaxPrice: mark.sweepMaxPrice }
            : {}),
          ...(mark.fromMs != null && mark.fromMs > 0 ? { fromMs: mark.fromMs } : {}),
          ...(mark.toMs != null && mark.toMs > 0 ? { toMs: mark.toMs } : {}),
        },
      };
    }
    return best;
  };

  /**
   * Колонки эпизода для общей рамки.
   * episodeKey → индексы visible-колонок + row + meta.
   */
  const icebergEpisodeRuns = new Map<
    string,
    { rowIdx: number; cols: number[]; meta: IcebergCellMeta }
  >();

  for (let i = 0; i < visible.length; i++) {
    const col = visible[i];
    if (!col) continue;
    const x = startX + i * colW;
    const cellsLeft = x + stripW + 1;
    const cellsW = Math.max(1, colW - stripW - 2);
    const textInsetX = 3;
    const aggregated = aggregatedByCol[i] ?? [];

    drawClusterCandleStrip(ctx, {
      x,
      stripW,
      open: col.open,
      close: col.close,
      high: col.high,
      low: col.low,
      ladderMax,
      ladderMin,
      priceToRow,
      theme,
    });

    let colMaxVol = 0;
    for (const cell of aggregated) {
      if (!cell) continue;
      const v = cell.buyQty + cell.sellQty;
      if (v > colMaxVol) colMaxVol = v;
    }

    /** row → мета айс только для этой колонки (цена + время эпизода). */
    const colIceMeta = new Map<number, IcebergCellMeta>();
    if (icebergMarksEffective.length) {
      for (let r = 0; r < ladder.length; r++) {
        const row = ladder[r];
        if (!row) continue;
        const meta = resolveIceMetaForColumn(row.price, col.bucketStartMs);
        if (!meta) continue;
        colIceMeta.set(r, meta);
      }
    }

    // Айс — голубая заливка + рамка эпизода; цифры — обычный footprint (прострел/айс в тултипе).
    if (colIceMeta.size > 0) {
      for (let r = 0; r < aggregated.length; r++) {
        const meta = colIceMeta.get(r);
        if (!meta) continue;
        const cell = aggregated[r];
        const layout = rowLayout[r];
        if (!cell || !layout) continue;
        const cellVol = cell.buyQty + cell.sellQty;
        if (!(cellVol > 0)) continue;
        const hovered = hoveredIcebergEpisodeKey === meta.episodeKey;
        ctx.fillStyle = hovered ? CLUSTER_CHART_ICEBERG_HOVER_BG : theme.icebergBg;
        ctx.fillRect(cellsLeft, layout.y, cellsW, layout.h);
        const run = icebergEpisodeRuns.get(meta.episodeKey);
        if (run) run.cols.push(i);
        else icebergEpisodeRuns.set(meta.episodeKey, { rowIdx: r, cols: [i], meta });
      }
    }

    const maxVolRowIdx = new Set<number>();
    const maxFont = 'bold 9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    const scaleMax = visibleMaxVol > 0 ? visibleMaxVol : colMaxVol;

    for (let r = 0; r < aggregated.length; r++) {
      const cell = aggregated[r];
      if (!cell) continue;
      const buy = Math.floor(cell.buyQty);
      const sell = Math.floor(cell.sellQty);
      if (!(buy > 0 || sell > 0)) continue;
      const layout = rowLayout[r];
      if (!layout) continue;

      const vol = buy + sell;
      const filtered = volumeFilter > 0 && vol < volumeFilter;
      const iceMeta = colIceMeta.get(r);
      const isIcebergRow = iceMeta != null;
      const isMax = !filtered && !isIcebergRow && colMaxVol > 0 && vol >= colMaxVol;
      if (isMax) maxVolRowIdx.add(r);

      if (!isIcebergRow) {
        const heat = scaleMax > 0 ? Math.min(1, vol / scaleMax) : 0;
        const fillW = Math.max(1, Math.round(cellsW * heat));
        if (filtered) {
          ctx.fillStyle = withAlpha(theme.muted, 0.28);
          ctx.fillRect(cellsLeft, layout.y, fillW, layout.h);
        } else {
          const sideSoft = buy >= sell ? theme.tapeBuyBg : theme.tapeSellBg;
          const sideSolid = buy >= sell ? theme.bid : theme.ask;
          ctx.fillStyle = sideSoft;
          ctx.fillRect(cellsLeft, layout.y, fillW, layout.h);
          if (isMax) {
            ctx.fillStyle = withAlpha(sideSolid, 0.55);
            ctx.fillRect(cellsLeft, layout.y, fillW, layout.h);
            ctx.fillStyle = withAlpha(theme.volumeGold, 0.35);
            ctx.fillRect(cellsLeft, layout.y, fillW, layout.h);
          } else if (heat > 0.55) {
            ctx.fillStyle = withAlpha(sideSolid, (heat - 0.55) * 0.5);
            ctx.fillRect(cellsLeft, layout.y, fillW, layout.h);
          }
        }
      }

      /** Подпись — реальный footprint ячейки; прострел/айс только в тултипе A. */
      const label = formatClusterChartQtyByMode(vol, qtyFormat);
      if (!label) continue;
      ctx.fillStyle = filtered
        ? withAlpha(theme.muted, 0.55)
        : readCssVar('--bds-static-white', '#ffffff');
      ctx.font = isMax && !isIcebergRow ? maxFont : font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        label,
        Math.round(cellsLeft + textInsetX),
        Math.round(layout.y + layout.h / 2),
        Math.max(1, cellsW - textInsetX * 2),
      );
    }

    if (maxVolRowIdx.size > 0) {
      ctx.strokeStyle = theme.volumeGold;
      ctx.lineWidth = 1.5;
      for (const r of maxVolRowIdx) {
        const layout = rowLayout[r];
        if (!layout) continue;
        const pocCell = aggregated[r];
        const pocVol = pocCell ? pocCell.buyQty + pocCell.sellQty : colMaxVol;
        const pocHeat = scaleMax > 0 ? Math.min(1, pocVol / scaleMax) : 1;
        const pocW = Math.max(1, Math.round(cellsW * pocHeat));
        ctx.strokeRect(cellsLeft + 0.5, layout.y + 0.5, pocW - 1, layout.h - 1);
      }
    }
  }

  // Одна рамка на непрерывный прогон одного эпизода (цена + время) + hit-rect.
  if (icebergEpisodeRuns.size > 0) {
    const cellsInset = stripW + 1;
    for (const { rowIdx, cols, meta } of icebergEpisodeRuns.values()) {
      const layout = rowLayout[rowIdx];
      if (!layout || !cols.length) continue;
      const side = meta.side;
      const hovered = hoveredIcebergEpisodeKey === meta.episodeKey;
      const canStroke = side === 'ask' || side === 'bid' || hovered;
      if (canStroke) {
        ctx.strokeStyle =
          side === 'ask' ? theme.ask : side === 'bid' ? theme.bid : theme.icebergBg;
        ctx.lineWidth = hovered ? 2.5 : 1.5;
      }
      let runStart = cols[0]!;
      let prev = cols[0]!;
      for (let k = 1; k <= cols.length; k++) {
        const cur = cols[k];
        const broken = cur === undefined || cur !== prev + 1;
        if (!broken) {
          prev = cur;
          continue;
        }
        const firstLeft = startX + runStart * colW + cellsInset;
        const lastRight = startX + (prev + 1) * colW - 1;
        const frameW = Math.max(0, lastRight - firstLeft);
        if (canStroke && frameW > 0) {
          ctx.strokeRect(
            firstLeft + 0.75,
            layout.y + 0.75,
            Math.max(0, frameW - 1.5),
            Math.max(0, layout.h - 1.5),
          );
        }
        if (icebergHitsOut && frameW > 0 && layout.h > 0) {
          icebergHitsOut.push({
            episodeKey: meta.episodeKey,
            left: firstLeft,
            top: layout.y,
            width: frameW,
            height: layout.h,
            mark: meta.mark,
          });
        }
        if (cur === undefined) break;
        runStart = cur;
        prev = cur;
      }
    }
  }

  ctx.restore();

  if (footerH > 0) {
    return drawClusterChartVolumeAndTime(ctx, {
      left,
      width,
      ladderHeight,
      columns: visible,
      colW,
      startX,
      theme,
      bucketMs,
      minVolumeFilter: volumeFilter,
      timelineLeft,
      timelineWidth,
      twapPatterns,
      twapMinVolumePerMin,
      twapH,
      positionSegments,
      showOiPanel,
      volumePanelH,
      oiPanelH,
      panelFocus,
      volumeColorMode,
    });
  }
  return resolveClusterChartMaxVolume(visible);
}

/**
 * Колонка цен справа.
 */
export function drawClusterChartPriceAxis(
  ctx: CanvasRenderingContext2D,
  opts: {
    left: number;
    width: number;
    ladderHeight: number;
    ladder: readonly ClusterChartLadderRow[];
    theme: ClusterChartTheme;
    tick: number;
    /** Высота строки зума, px */
    rowHeightPx?: number;
    /** Центр цены для непрерывного якоря */
    centerPrice?: number | null;
    /** Высота панели TWAP, px */
    twapH?: number;
    /** Панель ΔOI (фьючерсы) */
    showOiPanel?: boolean;
    /** Высота панели Vol, px (ресайз) */
    volumePanelH?: number;
    /** Высота панели OI, px (ресайз) */
    oiPanelH?: number;
  },
): void {
  const {
    left,
    width,
    ladderHeight,
    ladder,
    theme,
    tick,
    rowHeightPx,
    centerPrice,
    twapH: twapHOpt = CLUSTER_CHART_TWAP_GANTT_H,
    showOiPanel = true,
    volumePanelH,
    oiPanelH,
  } = opts;
  if (!(width > 0) || !ladder.length) return;
  const stack = resolveClusterChartFooterStack(twapHOpt, {
    showOi: showOiPanel,
    volumeH: volumePanelH,
    oiH: oiPanelH,
  });
  const { timeH } = stack;
  const rowLayout = resolveClusterChartRowLayout(
    ladderHeight,
    ladder,
    rowHeightPx,
    centerPrice,
    tick,
  );
  const decimals = countClusterChartPriceDecimals(tick);
  const rowH =
    rowLayout[0]?.h ??
    (ladder.length > 0 ? ladderHeight / ladder.length : CLUSTER_CHART_MIN_ROW_H);
  const labelStepTicks = resolveClusterChartPriceAxisLabelStepTicks(rowH);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(left, 0, width, ladderHeight + timeH);
  ctx.strokeStyle = theme.grid;
  ctx.beginPath();
  ctx.moveTo(left + 0.5, 0);
  ctx.lineTo(left + 0.5, ladderHeight);
  ctx.stroke();
  ctx.font = CLUSTER_CHART_PRICE_AXIS_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = CLUSTER_CHART_PRICE_AXIS_TEXT;
  const labelX = left + width / 2;
  const labelMaxW = Math.max(8, width - CLUSTER_CHART_PRICE_AXIS_PAD_X * 2);
  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i];
    const layout = rowLayout[i];
    if (!row || !layout) continue;
    if (!shouldShowClusterChartPriceAxisLabel(row.price, tick, labelStepTicks)) continue;
    ctx.fillText(
      formatClusterChartPrice(row.price, decimals),
      labelX,
      Math.round(layout.y + layout.h / 2),
      labelMaxW,
    );
  }

  // Подпись Live на оси. Vol/OI/TWAP — оверлей слева; Pos — в доке.
  ctx.font = CLUSTER_CHART_PRICE_AXIS_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Live — кликабельно (см. hitTestClusterChartLiveLabel).
  ctx.fillStyle = theme.bid;
  ctx.fillText('Live', labelX, ladderHeight + timeH / 2, labelMaxW);
}

/**
 * Hit-тест подписи Live в углу оси цены / времени.
 */
export function hitTestClusterChartLiveLabel(opts: {
  /** X в css px относительно canvas */
  x: number;
  /** Y в css px */
  y: number;
  /** Ширина canvas */
  cssWidth: number;
  /** Высота canvas */
  cssHeight: number;
  /** Высота панели TWAP */
  twapH?: number;
  /** Панель ΔOI (фьючерсы) */
  showOiPanel?: boolean;
  /** Высота панели Vol, px */
  volumePanelH?: number;
  /** Высота панели OI, px */
  oiPanelH?: number;
}): boolean {
  const {
    x,
    y,
    cssWidth,
    cssHeight,
    twapH,
    showOiPanel = true,
    volumePanelH,
    oiPanelH,
  } = opts;
  if (!(cssWidth > 0) || !(cssHeight > 0)) return false;
  const stack = resolveClusterChartFooterStack(twapH, {
    showOi: showOiPanel,
    volumeH: volumePanelH,
    oiH: oiPanelH,
  });
  const axisLeft = cssWidth - CLUSTER_CHART_PRICE_AXIS_W;
  const timeTop = cssHeight - stack.timeH;
  if (x < axisLeft || x > cssWidth) return false;
  if (y < timeTop || y > cssHeight) return false;
  return true;
}

/**
 * Совпадает ли цена с одним из уровней (допуск = tick/2).
 */
export function isClusterChartMarkedPrice(
  price: number,
  marks: readonly number[],
  priceEps: number,
): boolean {
  if (!(Number.isFinite(price) && price > 0) || !marks.length) return false;
  const eps = priceEps > 0 ? priceEps : 1e-9;
  for (const mark of marks) {
    if (Number.isFinite(mark) && Math.abs(mark - price) <= eps) return true;
  }
  return false;
}

/** Цвет бейджа уровня на шкале (как TV showPrice у horzline). */
const CLUSTER_CHART_VISUAL_LEVEL_AXIS_BG = 'rgb(245, 158, 11)';

/**
 * Заливка строк визуальных уровней (Alt+H) на ширину кластеры+лента.
 */
export function drawClusterChartVisualLevels(
  ctx: CanvasRenderingContext2D,
  opts: {
    width: number;
    ladderHeight: number;
    ladder: readonly ClusterChartLadderRow[];
    tick: number;
    prices: readonly number[];
    theme: ClusterChartTheme;
    /** Высота строки зума, px */
    rowHeightPx?: number;
    /** Центр цены для непрерывного якоря */
    centerPrice?: number | null;
  },
): void {
  const { width, ladderHeight, ladder, tick, prices, theme, rowHeightPx, centerPrice } = opts;
  if (!(width > 0) || !(ladderHeight > 0) || !ladder.length || !prices.length) return;
  const priceEps = tick > 0 ? tick / 2 : 1e-9;
  const rowLayout = resolveClusterChartRowLayout(
    ladderHeight,
    ladder,
    rowHeightPx,
    centerPrice,
    tick,
  );

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, ladderHeight);
  ctx.clip();
  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i];
    const layout = rowLayout[i];
    if (!row || !layout) continue;
    if (!isClusterChartMarkedPrice(row.price, prices, priceEps)) continue;
    ctx.fillStyle = theme.visualLevelBg;
    ctx.fillRect(0, layout.y, width, layout.h);
    // Линия по центру строки — как горизонтальный уровень на графике.
    const y = Math.round(layout.y + layout.h / 2) + 0.5;
    ctx.strokeStyle = withAlpha(theme.visualLevelBg, 0.95);
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/**
 * Метки визуальных уровней на шкале цены (как showPrice у horzline на TV).
 */
export function drawClusterChartVisualLevelAxisLabels(
  ctx: CanvasRenderingContext2D,
  opts: {
    /** Левый край оси цены */
    left: number;
    /** Ширина оси */
    width: number;
    ladderHeight: number;
    ladder: readonly ClusterChartLadderRow[];
    tick: number;
    prices: readonly number[];
    /** Высота строки зума, px */
    rowHeightPx?: number;
    /** Центр цены для непрерывного якоря */
    centerPrice?: number | null;
  },
): void {
  const { left, width, ladderHeight, ladder, tick, prices, rowHeightPx, centerPrice } = opts;
  if (!(width > 0) || !(ladderHeight > 0) || !ladder.length || !prices.length) return;
  const priceEps = tick > 0 ? tick / 2 : 1e-9;
  const rowLayout = resolveClusterChartRowLayout(
    ladderHeight,
    ladder,
    rowHeightPx,
    centerPrice,
    tick,
  );
  const decimals = countClusterChartPriceDecimals(tick);
  const boxH = CLUSTER_CHART_LAST_PRICE_LABEL_H;
  const labelMaxW = Math.max(8, width - CLUSTER_CHART_PRICE_AXIS_PAD_X * 2);

  ctx.save();
  ctx.font = CLUSTER_CHART_LAST_PRICE_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i];
    const layout = rowLayout[i];
    if (!row || !layout) continue;
    if (!isClusterChartMarkedPrice(row.price, prices, priceEps)) continue;
    const yMid = layout.y + layout.h / 2;
    const boxY = Math.min(ladderHeight - boxH, Math.max(0, Math.round(yMid - boxH / 2)));
    ctx.fillStyle = CLUSTER_CHART_VISUAL_LEVEL_AXIS_BG;
    ctx.fillRect(left, boxY, width, boxH);
    ctx.fillStyle = CLUSTER_CHART_LAST_PRICE_LABEL_FG;
    ctx.fillText(
      formatClusterChartPrice(row.price, decimals),
      left + width / 2,
      boxY + boxH / 2,
      labelMaxW,
    );
  }
  ctx.restore();
}

/**
 * Пустые слоты справа от последней свечи (scrollFromEnd &lt; 0), целое для среза.
 */
export function resolveClusterChartRightPad(scrollFromEnd: number): number {
  return Math.max(0, -Math.floor(scrollFromEnd));
}

/**
 * Пустые слоты слева: pan ушёл дальше загруженной истории (ждём REST).
 */
export function resolveClusterChartLeftPad(
  scrollFromEnd: number,
  columnCount: number,
  visibleCount: number,
): number {
  if (!(scrollFromEnd > 0) || !(visibleCount > 0)) return 0;
  const rightPad = resolveClusterChartRightPad(scrollFromEnd);
  if (rightPad > 0) return 0;
  const dataSlots = Math.max(1, Math.floor(visibleCount));
  const loadedMax = Math.max(0, columnCount - dataSlots);
  const over = Math.max(0, Math.floor(scrollFromEnd) - loadedMax);
  if (!(over > 0)) return 0;
  // Хотя бы одна колонка данных на экране, если они есть.
  if (columnCount > 0) return Math.min(over, Math.max(0, dataSlots - 1));
  return Math.min(over, dataSlots);
}

/**
 * X левого края отрисовки колонок с учётом right/left pad и дробного пана.
 */
export function resolveClusterChartColumnsDrawLeft(opts: {
  clusterW: number;
  slotW: number;
  visibleSlotCount: number;
  drawnColumnCount: number;
  scrollFromEnd: number;
  columnCount: number;
}): number {
  const {
    clusterW,
    slotW,
    visibleSlotCount,
    drawnColumnCount,
    scrollFromEnd,
    columnCount,
  } = opts;
  const frac = resolveCanvasChartPanFrac(Math.max(0, scrollFromEnd));
  const extraLeft = Math.max(0, drawnColumnCount - visibleSlotCount);
  const logicalWidth = Math.max(slotW, visibleSlotCount * slotW);
  const rightPadPx = Math.max(0, -scrollFromEnd) * slotW;
  if (rightPadPx > 0) {
    // Дробная пустота справа: данные едут влево от правого края.
    return clusterW - rightPadPx - drawnColumnCount * slotW;
  }
  const leftPad = resolveClusterChartLeftPad(scrollFromEnd, columnCount, visibleSlotCount);
  if (leftPad > 0) {
    return leftPad * slotW + frac * slotW;
  }
  // Правое выравнивание логических слотов + пиксельный сдвиг (extra слева заглядывает).
  const baseLeft = Math.max(0, clusterW - logicalWidth);
  return baseLeft + (frac - extraLeft) * slotW;
}

/**
 * Срез видимых колонок.
 * scrollFromEnd&gt;0 — в прошлое; 0 — новые справа; &lt;0 — запас пустого места справа.
 * Дробный offset: +1 колонка слева для плавного пана (как screener).
 */
export function sliceClusterChartVisibleColumns(
  columns: readonly ClusterChartColumn[],
  visibleCount: number,
  scrollFromEnd = 0,
): ClusterChartColumn[] {
  if (!columns.length || !(visibleCount > 0)) return [];
  const rightPad = resolveClusterChartRightPad(scrollFromEnd);
  const leftPad = resolveClusterChartLeftPad(scrollFromEnd, columns.length, visibleCount);
  const dataCount = Math.max(0, visibleCount - rightPad - leftPad);
  if (!(dataCount > 0)) return [];
  const histScroll = Math.max(0, Math.floor(scrollFromEnd));
  const frac = resolveCanvasChartPanFrac(Math.max(0, scrollFromEnd));
  const maxScroll = Math.max(0, columns.length - dataCount);
  const scroll = Math.min(histScroll, maxScroll);
  const end = columns.length - scroll;
  const extraLeft = frac > 0 && end - dataCount > 0 && leftPad === 0 && rightPad === 0 ? 1 : 0;
  const start = Math.max(0, end - dataCount - extraLeft);
  return columns.slice(start, Math.max(start, end));
}

/**
 * Колонка под курсором в зоне кластеров (для OHLCV HUD).
 */
export function resolveClusterChartHoverColumn(opts: {
  /** X в css px относительно канваса */
  x: number;
  columns: readonly ClusterChartColumn[];
  /** Ширина зоны кластеров, px */
  clusterW: number;
  /** Ширина колонки, px */
  colWidth: number;
  scrollFromEnd: number;
}): ClusterChartColumn | null {
  const { x, columns, clusterW, colWidth, scrollFromEnd } = opts;
  if (!(clusterW > 0) || !columns.length || !(x >= 0) || !(x < clusterW)) return null;
  const slotCount = Math.max(1, Math.floor(clusterW / Math.max(1, colWidth)));
  const slotW = Math.max(1, Math.floor(clusterW / slotCount));
  const visible = sliceClusterChartVisibleColumns(columns, slotCount, scrollFromEnd);
  if (!visible.length) return null;
  const drawWidth = Math.max(slotW, visible.length * slotW);
  const drawLeft = resolveClusterChartColumnsDrawLeft({
    clusterW,
    slotW,
    visibleSlotCount: slotCount,
    drawnColumnCount: visible.length,
    scrollFromEnd,
    columnCount: columns.length,
  });
  const drawnColW = Math.max(1, Math.floor(drawWidth / visible.length));
  if (x < drawLeft || x >= drawLeft + drawWidth) return null;
  const colIdx = Math.min(
    visible.length - 1,
    Math.max(0, Math.floor((x - drawLeft) / drawnColW)),
  );
  return visible[colIdx] ?? null;
}

/**
 * Y-координата цены на лестнице (центр строки), либо null вне диапазона.
 */
export function resolveClusterChartPriceY(
  price: number,
  ladder: readonly ClusterChartLadderRow[],
  ladderHeight: number,
  rowHeightPx?: number,
  centerPrice?: number | null,
  displayTick?: number,
): number | null {
  if (!(Number.isFinite(price) && price > 0) || !ladder.length || !(ladderHeight > 0)) {
    return null;
  }
  const top = ladder[0]?.price;
  const bottom = ladder[ladder.length - 1]?.price;
  if (!(top != null && bottom != null)) return null;
  const hi = Math.max(top, bottom);
  const lo = Math.min(top, bottom);
  if (price > hi || price < lo) return null;
  const tick =
    displayTick != null && displayTick > 0
      ? displayTick
      : Math.abs(ladder.length > 1 ? (ladder[0]!.price - ladder[1]!.price) : 1) || 1;
  const rowLayout = resolveClusterChartRowLayout(
    ladderHeight,
    ladder,
    rowHeightPx,
    centerPrice,
    tick,
  );
  // Лестница сверху вниз: ищем ближайшую строку.
  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i];
    if (!row) continue;
    const dist = Math.abs(row.price - price);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  const layout = rowLayout[bestIdx];
  if (!layout) return null;
  return layout.y + layout.h / 2;
}

/**
 * Пунктир последней цены + метка на шкале (как screener canvas chart).
 */
export function drawClusterChartLastPriceLine(
  ctx: CanvasRenderingContext2D,
  opts: {
    /** Последняя цена */
    price: number;
    /** Цвет линии и бейджа */
    color: string;
    /** Лестница цен */
    ladder: readonly ClusterChartLadderRow[];
    /** Высота зоны кластеров */
    ladderHeight: number;
    /** Ширина зоны кластеров (до оси) */
    clusterW: number;
    /** Полная ширина канваса */
    width: number;
    /** Тема */
    theme: ClusterChartTheme;
    /** Шаг тика (для decimals) */
    tick: number;
    /** Высота строки зума, px */
    rowHeightPx?: number;
    /** Центр цены для непрерывного якоря */
    centerPrice?: number | null;
  },
): void {
  const { price, color, ladder, ladderHeight, width, tick, rowHeightPx, centerPrice } = opts;
  if (!(Number.isFinite(price) && price > 0) || !ladder.length || !(ladderHeight > 0)) return;

  const yRaw = resolveClusterChartPriceY(
    price,
    ladder,
    ladderHeight,
    rowHeightPx,
    centerPrice,
    tick,
  );
  // Вне видимой лестницы — прижимаем к краю панели (как screener).
  const top = ladder[0]?.price;
  const bottom = ladder[ladder.length - 1]?.price;
  let yLine: number;
  if (yRaw != null) {
    yLine = yRaw;
  } else if (top != null && bottom != null) {
    const hi = Math.max(top, bottom);
    const lo = Math.min(top, bottom);
    yLine = price >= hi ? 0.5 : price <= lo ? ladderHeight - 0.5 : ladderHeight / 2;
  } else {
    return;
  }

  const decimals = countClusterChartPriceDecimals(tick);
  const label = formatClusterChartPrice(price, decimals);
  const axisW = CLUSTER_CHART_PRICE_AXIS_W;
  const y = Math.round(yLine) + 0.5;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(width - axisW, y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Бейдж на всю ширину шкалы, белый текст — как TradingView.
  const boxW = axisW;
  const boxH = CLUSTER_CHART_LAST_PRICE_LABEL_H;
  const boxX = width - axisW;
  const boxY = Math.min(ladderHeight - boxH, Math.max(0, Math.round(yLine - boxH / 2)));
  ctx.fillStyle = color;
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.font = CLUSTER_CHART_LAST_PRICE_FONT;
  ctx.fillStyle = CLUSTER_CHART_LAST_PRICE_LABEL_FG;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    label,
    boxX + boxW / 2,
    boxY + boxH / 2,
    boxW - CLUSTER_CHART_PRICE_AXIS_PAD_X * 2,
  );
  ctx.restore();
}

/**
 * Перекрестие + подписи цены/времени.
 */
export function drawClusterChartCrosshair(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    width: number;
    height: number;
    ladderHeight: number;
    clusterW: number;
    theme: ClusterChartTheme;
    /** Подпись цены на оси */
    priceLabel?: string;
    /** Подпись времени внизу */
    timeLabel?: string;
  },
): void {
  const {
    x,
    y,
    width,
    height,
    ladderHeight,
    clusterW,
    theme,
    priceLabel,
    timeLabel,
  } = opts;
  if (!(x >= 0 && y >= 0 && x < width && y < height)) return;

  const axisW = CLUSTER_CHART_PRICE_AXIS_W;
  const crossColor = theme.fg;
  // Лестница уже включает оверлей индикаторов; time — сразу под ней.
  const lineBottom = ladderHeight;

  ctx.save();
  ctx.strokeStyle = crossColor;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);

  // Вертикаль — только в зоне кластеров/объёма/TWAP/pos.
  if (x < clusterW) {
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, lineBottom);
    ctx.stroke();
  }

  // Горизонталь — по лестнице до оси цены.
  if (y < ladderHeight) {
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(width, Math.round(y) + 0.5);
    ctx.stroke();
  }

  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  const labelFont = '10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.font = labelFont;

  if (priceLabel && y < ladderHeight) {
    const padX = 4;
    const textW = ctx.measureText(priceLabel).width;
    const boxW = Math.min(axisW - 4, textW + padX * 2);
    const boxH = 16;
    const boxX = width - axisW + 2;
    const boxY = Math.min(ladderHeight - boxH, Math.max(0, Math.round(y - boxH / 2)));
    ctx.fillStyle = theme.fg;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.fillStyle = theme.bg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(priceLabel, boxX + boxW / 2, boxY + boxH / 2, boxW - 2);
  }

  if (timeLabel && x < clusterW) {
    const padX = 4;
    const textW = ctx.measureText(timeLabel).width;
    const boxW = textW + padX * 2;
    const boxH = CLUSTER_CHART_TIME_AXIS_H - 2;
    const timeTop = ladderHeight;
    const boxX = Math.min(clusterW - boxW, Math.max(0, Math.round(x - boxW / 2)));
    const boxY = timeTop + 1;
    ctx.fillStyle = theme.fg;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.fillStyle = theme.bg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(timeLabel, boxX + boxW / 2, boxY + boxH / 2, boxW - 2);
  }

  ctx.restore();
}

/**
 * Полная отрисовка кластерного графика на канвасе.
 * @returns true — нужна следующая отрисовка (летящие шарики).
 */
export function paintClusterChart(
  ctx: CanvasRenderingContext2D,
  opts: {
    width: number;
    height: number;
    columns: readonly ClusterChartColumn[];
    ladder: readonly ClusterChartLadderRow[];
    /** Шаг ряда лестницы (displayTick) */
    tick: number;
    /** Базовый тик ячеек footprint; по умолчанию = tick */
    baseTick?: number;
    bucketMs: number;
    theme: ClusterChartTheme;
    /** Ширина одной колонки, px */
    colWidth?: number;
    /** Сдвиг окна в прошлое (0 = справа самые новые) */
    scrollFromEnd?: number;
    /** Перекрестие (css px относительно канваса) */
    crosshair?: { x: number; y: number } | null;
    /** Мин. объём: ниже — серый полупрозрачный; также фильтр ленты */
    minVolumeFilter?: number;
    /** Кластеры ленты принтов (как в стакане) */
    tapeClusters?: readonly ScalpingOrderbookTradeCluster[];
    /** Анимация сдвига шариков ленты */
    tapeAnim?: ClusterChartTapeAnimState;
    /** Желаемая ширина ленты, px */
    tapeW?: number;
    /** Формат объёма на ленте */
    tapeQtyFormat?: ScalpingOrderbookQtyFormat;
    /** Мин. объём шарика ленты */
    tapeMinVolumeFilter?: number;
    /** Скрывать тики ниже порога (false — кружок/овал без цифр) */
    tapeHideFilteredTicks?: boolean;
    /** Цены визуальных уровней (Alt+H) */
    visualLevelPrices?: readonly number[];
    /** Маркеры крупных сделок L/S (настройки TV) */
    largeTradeMarkers?: readonly ReplayAlgoChartMarker[];
    /** Зоны крупнейших sizes (groupLargestSizes) */
    largeTradeZones?: readonly LargestSizeZone[];
    /**
     * Сюда пишутся hit-targets L/S после отрисовки (для тултипа).
     * Массив очищается в начале paint.
     */
    largeTradeHitsOut?: ClusterChartLargeTradePaintHit[];
    /** Высота строки зума, px (попиксельный vertical zoom) */
    rowHeightPx?: number;
    /** Центр цены для непрерывного якоря зума */
    centerPrice?: number | null;
    /** Цены айсбергов (sticky) */
    icebergPrices?: readonly number[];
    /** Маркеры айсбергов со стороной (border) + окно эпизода */
    icebergMarks?: readonly ClusterChartIcebergMark[];
    /**
     * Показывать «Нет данных…» при пустом срезе.
     * false — только фон (поверх идёт CanvasChartLoadingOverlay).
     */
    showEmptyMessage?: boolean;
    /** TWAP-паттерны для Gantt под объёмом */
    twapPatterns?: readonly MoexAlgoPattern[];
    /** Мин. объём TWAP в минуту; ниже — серый */
    twapMinVolumePerMin?: number;
    /** Высота панели TWAP, px (ресайз) */
    twapH?: number;
    /** Сегменты позиции (market-ice) под TWAP */
    positionSegments?: readonly ClusterChartPositionSegment[];
    /** Ключ айс-эпизода под курсором */
    hoveredIcebergEpisodeKey?: string | null;
    /** Hit-rect айс-эпизодов */
    icebergHitsOut?: ClusterChartIcebergPaintHit[];
    /** Панель ΔOI (фьючерсы) */
    showOiPanel?: boolean;
    /** Высота панели Vol, px (ресайз) */
    volumePanelH?: number;
    /** Высота панели OI, px (ресайз) */
    oiPanelH?: number;
    /** Цвет бара Vol: свечка или дельта */
    volumeColorMode?: ClusterChartVolumeColorMode;
  },
): boolean {
  const {
    width,
    height,
    columns,
    ladder,
    tick,
    baseTick: baseTickOpt,
    bucketMs,
    theme,
    colWidth = CLUSTER_CHART_COL_WIDTH,
    scrollFromEnd = 0,
    crosshair = null,
    minVolumeFilter = 0,
    tapeClusters = [],
    tapeAnim,
    tapeW: preferredTapeW = CLUSTER_CHART_TAPE_W,
    tapeQtyFormat = 'exact',
    tapeMinVolumeFilter = 0,
    tapeHideFilteredTicks = false,
    visualLevelPrices = [],
    largeTradeMarkers = [],
    largeTradeZones = [],
    largeTradeHitsOut,
    rowHeightPx,
    centerPrice = null,
    icebergPrices = [],
    icebergMarks = [],
    showEmptyMessage = true,
    twapPatterns = [],
    twapMinVolumePerMin = 0,
    twapH: twapHOpt = CLUSTER_CHART_TWAP_GANTT_H,
    positionSegments = [],
    hoveredIcebergEpisodeKey = null,
    icebergHitsOut,
    showOiPanel = true,
    volumePanelH,
    oiPanelH,
    volumeColorMode = CLUSTER_CHART_VOLUME_COLOR_MODE_DEFAULT,
  } = opts;
  if (largeTradeHitsOut) largeTradeHitsOut.length = 0;
  if (icebergHitsOut) icebergHitsOut.length = 0;
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, width, height);

  const stack = resolveClusterChartFooterStack(twapHOpt, {
    showOi: showOiPanel,
    volumeH: volumePanelH,
    oiH: oiPanelH,
  });
  const { twapH } = stack;
  // Лестница + лента на всю высоту минус time; Vol/OI/TWAP — оверлей на кластерах.
  const ladderHeight = resolveClusterChartLadderHeight(height, stack);
  const pane = resolveClusterChartPaneLayout(width, preferredTapeW);
  const { clusterW, tapeW, axisW, tapeLeft, axisLeft } = pane;
  if (!(clusterW > 0) || !columns.length || !ladder.length || !(tick > 0)) {
    if (showEmptyMessage) {
      ctx.fillStyle = theme.muted;
      ctx.font = '13px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Нет данных для кластеров', width / 2, height / 2);
    }
    return false;
  }

  const displayTick = tick;
  const baseTick =
    baseTickOpt != null && baseTickOpt > 0 && Number.isFinite(baseTickOpt)
      ? baseTickOpt
      : displayTick;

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
  const drawnColW = visible.length > 0 ? Math.max(1, Math.floor(drawWidth / visible.length)) : slotW;

  const hoverColumn =
    crosshair != null
      ? resolveClusterChartHoverColumn({
          x: crosshair.x,
          columns,
          clusterW,
          colWidth: colW,
          scrollFromEnd,
        })
      : null;
  const panelFocus = resolveClusterChartPanelFocusValues(
    columns,
    hoverColumn?.bucketStartMs ?? null,
  );

  // Фон ленты на всю лестницу (не зависит от оверлея индикаторов).
  if (tapeW > 0) {
    ctx.fillStyle = theme.bg;
    ctx.fillRect(tapeLeft, 0, tapeW, ladderHeight);
  }

  // Сетка цен — через кластеры и ленту до оси (как раньше).
  drawClusterChartPriceLabelGrid(ctx, {
    left: 0,
    right: axisLeft,
    ladderHeight,
    ladder,
    tick,
    theme,
    rowHeightPx,
    centerPrice,
  });

  // Клип footprint: зона кластеров × лестница.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, clusterW, ladderHeight);
  ctx.clip();
  drawClusterColumns(ctx, {
    left: drawLeft,
    width: drawWidth,
    ladderHeight,
    footerH: 0,
    columns: visible,
    theme,
    ladder,
    tick: displayTick,
    baseTick,
    bucketMs,
    qtyFormat: 'exact',
    minVolumeFilter,
    rowHeightPx,
    centerPrice,
    icebergPrices,
    icebergMarks,
    hoveredIcebergEpisodeKey,
    icebergHitsOut,
  });
  ctx.restore();

  // Vol/OI/TWAP — оверлей только под кластерами; ленту не перекрываем.
  {
    const footerStartX =
      drawLeft + Math.max(0, drawWidth - visible.length * drawnColW);
    drawClusterChartVolumeAndTime(ctx, {
      left: drawLeft,
      width: drawWidth,
      ladderHeight,
      columns: visible,
      colW: drawnColW,
      startX: footerStartX,
      theme,
      bucketMs,
      minVolumeFilter,
      timelineLeft: 0,
      timelineWidth: clusterW,
      twapPatterns,
      twapMinVolumePerMin,
      twapH,
      positionSegments,
      showOiPanel,
      volumePanelH,
      oiPanelH,
      panelFocus,
      volumeColorMode,
    });
  }

  // Визуальные уровни Alt+H — в зоне кластеров.
  if (visualLevelPrices.length) {
    drawClusterChartVisualLevels(ctx, {
      width: clusterW,
      ladderHeight,
      ladder,
      tick,
      prices: visualLevelPrices,
      theme,
      rowHeightPx,
      centerPrice,
    });
  }

  const priceToY = (price: number) =>
    resolveClusterChartPriceY(price, ladder, ladderHeight, rowHeightPx, centerPrice, tick);

  // Зоны крупнейших sizes — под L/S маркерами.
  if (largeTradeZones.length && visible.length) {
    drawClusterChartLargeTradeZones(ctx, {
      zones: largeTradeZones,
      columns: visible,
      bucketMs,
      drawLeft,
      colW: drawnColW,
      clusterW,
      ladderHeight,
      priceToY,
    });
  }

  // Разделители на высоту лестницы (лента полная, time — ниже).
  if (tapeW > 0) {
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = CLUSTER_CHART_TAPE_DIVIDER;
    ctx.beginPath();
    ctx.moveTo(tapeLeft - CLUSTER_CHART_TAPE_DIVIDER / 2, 0);
    ctx.lineTo(tapeLeft - CLUSTER_CHART_TAPE_DIVIDER / 2, ladderHeight);
    ctx.stroke();
  }
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(axisLeft - 0.5, 0);
  ctx.lineTo(axisLeft - 0.5, ladderHeight);
  ctx.stroke();

  // Лента поверх разделителей: шарики на полной лестнице.
  let tapeAnimating = false;
  if (tapeW > 8 && tapeClusters.length) {
    tapeAnimating = drawClusterChartTapeBubbles(ctx, {
      left: tapeLeft,
      width: tapeW,
      ladderHeight,
      clusters: tapeClusters,
      ladder,
      theme,
      tapeAnim,
      rowHeightPx,
      centerPrice,
      displayTick: tick,
      qtyFormat: tapeQtyFormat,
      minVolumeFilter: tapeMinVolumeFilter,
      hideFilteredTicks: tapeHideFilteredTicks,
    });
  }

  drawClusterChartPriceAxis(ctx, {
    left: axisLeft,
    width: axisW,
    ladderHeight,
    ladder,
    theme,
    tick,
    rowHeightPx,
    centerPrice,
    twapH,
    showOiPanel,
    volumePanelH,
    oiPanelH,
  });

  // Уровни Alt+H на шкале цены (как showPrice у horzline на свечном графике).
  if (visualLevelPrices.length) {
    drawClusterChartVisualLevelAxisLabels(ctx, {
      left: axisLeft,
      width: axisW,
      ladderHeight,
      ladder,
      tick,
      prices: visualLevelPrices,
      rowHeightPx,
      centerPrice,
    });
  }

  // Последняя цена: close самого нового столбика (как last на canvas-графике).
  const lastCol = columns[columns.length - 1];
  const lastPrice = lastCol?.close;
  if (lastPrice != null && Number.isFinite(lastPrice) && lastPrice > 0) {
    const up = !(lastCol.open > 0) || lastPrice >= lastCol.open;
    drawClusterChartLastPriceLine(ctx, {
      price: lastPrice,
      color: up ? theme.bid : theme.ask,
      ladder,
      ladderHeight,
      clusterW: axisLeft,
      width,
      theme,
      tick,
      rowHeightPx,
      centerPrice,
    });
  }

  // L/S поверх кластеров (после last price / ленты — выше ячеек footprint).
  if (largeTradeMarkers.length && visible.length) {
    const hits = drawClusterChartLargeTradeMarkers(ctx, {
      markers: largeTradeMarkers,
      columns: visible,
      bucketMs,
      drawLeft,
      colW: drawnColW,
      clusterW,
      ladderHeight,
      priceToY,
    });
    if (largeTradeHitsOut) {
      for (const hit of hits) largeTradeHitsOut.push(hit);
    }
  }

  if (crosshair) {
    const { x, y } = crosshair;
    let priceLabel: string | undefined;
    let timeLabel: string | undefined;

    if (y >= 0 && y < ladderHeight && ladder.length) {
      const rowLayout = resolveClusterChartRowLayout(
        ladderHeight,
        ladder,
        rowHeightPx,
        centerPrice,
        tick,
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
      if (price != null) {
        priceLabel = formatClusterChartPrice(price, countClusterChartPriceDecimals(tick));
      }
    }

    if (x >= drawLeft && x < drawLeft + drawWidth && visible.length) {
      const colIdx = Math.min(
        visible.length - 1,
        Math.max(0, Math.floor((x - drawLeft) / drawnColW)),
      );
      const col = visible[colIdx];
      if (col) {
        timeLabel = formatClusterChartColumnTime(col.bucketStartMs, bucketMs);
      }
    }

    drawClusterChartCrosshair(ctx, {
      x,
      y,
      width,
      height,
      ladderHeight,
      clusterW: axisLeft,
      theme,
      priceLabel,
      timeLabel,
    });
  }

  return tapeAnimating;
}

/**
 * Fallback-тема без DOM.
 */
export function fallbackClusterChartTheme(): ClusterChartTheme {
  return {
    bg: DEFAULT_BG,
    fg: DEFAULT_FG,
    muted: DEFAULT_MUTED,
    grid: DEFAULT_GRID,
    bid: SIDE_FALLBACK.buy,
    ask: SIDE_FALLBACK.sell,
    tapeBuyBg: SIDE_FALLBACK.buySoft,
    tapeSellBg: SIDE_FALLBACK.sellSoft,
    volumeGold: DEFAULT_VOLUME_GOLD,
    visualLevelBg: DEFAULT_VISUAL_LEVEL_BG,
    icebergBg: DEFAULT_ICEBERG_BG,
  };
}
