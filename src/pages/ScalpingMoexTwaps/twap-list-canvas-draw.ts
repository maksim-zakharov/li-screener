// @ts-nocheck
import type { AlorServerSizeHit, AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import { resolveOrderbookSideColors, type OrderbookSideColors } from '../Scalping/orderbook-side-colors';
import {
  formatMoexAlgoStartClock,
  resolveMoexAlgoIntervalProgress,
  resolveMoexAlgoNextHitSec,
} from '../ScalpingMoex/moex-algo-ui';
import { readCssVar } from '../../lib/css-color';
import { isServerTwapLive } from './server-twap-live';
import { serverTwapPatternKey } from './server-twap-telegram';
import type { TwapTransferPeer } from './twap-transfers';
import {
  prepareScalpingOrderbookCanvasContext,
  syncScalpingOrderbookCanvasSize,
} from '../Scalping/scalping-orderbook-draw';

/** Высота основной строки (как min-h-8 + py-1). */
export const TWAP_LIST_MAIN_ROW_H = 32;
/** Высота прогрессбара интервала. */
export const TWAP_LIST_PROGRESS_H = 2;
/** Высота строки «старт / след.». */
export const TWAP_LIST_TIMING_H = 22;
/** Зазор между строками (space-y-0.5). */
export const TWAP_LIST_ROW_GAP = 2;
/** Горизонтальный padding (px-2). */
export const TWAP_LIST_PAD_X = 8;
/** Зазор колонок (gap-x-2). */
export const TWAP_LIST_GAP_X = 8;
/** Толщина левого бордера стороны (как у позиций). */
export const TWAP_LIST_SIDE_BORDER_W = 3;

/** Тема списка TWAP/Sizes для canvas. */
export interface TwapListCanvasTheme {
  /** Цвета сторон */
  sides: OrderbookSideColors;
  /** Основной текст строки */
  white: string;
  /** Цена size (text-white/80) */
  whiteMuted: string;
  /** Приглушённый текст */
  muted: string;
  /** Live-бейдж */
  amber: string;
  /** Перелив */
  violet: string;
  /** Фон контейнера */
  card: string;
}

/** Подписи UI (уже с i18n). */
export interface TwapListCanvasLabels {
  /** «live» */
  live: string;
  /** «перелив ·» */
  transfer: string;
  /** Шаблон старта: time → «старт HH:mm:ss» */
  formatStartedAt: (time: string) => string;
  /** Шаблон countdown: sec → «след. Nс» */
  formatNextHit: (sec: string) => string;
  /** Idle countdown */
  nextHitIdle: string;
}

/** Hit-зона клика по тикеру перелива. */
export interface TwapListTransferHitZone {
  /** Ключ строки */
  rowKey: string;
  /** Тикер для перехода */
  symbol: string;
  /** X left */
  x: number;
  /** Y top */
  y: number;
  /** Ширина */
  w: number;
  /** Высота */
  h: number;
}

/** Раскладка одной строки TWAP. */
export interface TwapListTwapRowLayout {
  /** Тип */
  kind: 'twap';
  /** Ключ */
  key: string;
  /** Y верхнего края */
  y: number;
  /** Полная высота */
  h: number;
  /** Паттерн */
  item: AlorServerTwapPattern;
  /** Live */
  live: boolean;
  /** Перелив */
  transfer: TwapTransferPeer | null;
}

/** Раскладка одной строки Size. */
export interface TwapListSizeRowLayout {
  /** Тип */
  kind: 'size';
  /** Ключ */
  key: string;
  /** Y верхнего края */
  y: number;
  /** Полная высота */
  h: number;
  /** Hit */
  item: AlorServerSizeHit;
}

/** Результат раскладки списка. */
export interface TwapListLayout {
  /** Ширина CSS */
  width: number;
  /** Высота CSS */
  height: number;
  /** Строки */
  rows: Array<TwapListTwapRowLayout | TwapListSizeRowLayout>;
  /** Hit-зоны переливов */
  transferHits: TwapListTransferHitZone[];
}

/**
 * Форматирует часы HH:mm:ss (как в DOM-списке).
 */
export function formatTwapListClock(ms: number): string {
  if (!(ms > 0)) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Компактный объём (как в DOM-списке).
 */
export function formatTwapListVolume(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(value * 100) / 100);
}

/**
 * Volume в UI — номинал USDT (сервер прислал `notional` > 0).
 */
export function isTwapNotionalVolume(item: { notional?: number }): boolean {
  return typeof item.notional === 'number' && Number.isFinite(item.notional) && item.notional > 0;
}

/**
 * Компактный объём; при номинале — префикс `USDT`.
 */
export function formatTwapListVolumeLabel(value: number, notional?: boolean): string {
  const body = formatTwapListVolume(value);
  if (body === '—' || !notional) return body;
  return `USDT ${body}`;
}

/**
 * Интервал клипа.
 */
export function formatTwapListInterval(ms: number): string {
  if (!(ms > 0)) return '—';
  if (ms >= 10_000) return `${(ms / 1000).toFixed(1)}с`;
  return `${(ms / 1000).toFixed(2)}с`;
}

/**
 * Скорость TWAP в лотах за минуту: volume × 60_000 / intervalMs.
 */
export function twapSpeedPerMinute(volume: number, intervalMs: number): number {
  if (!(Number.isFinite(volume) && volume > 0) || !(Number.isFinite(intervalMs) && intervalMs > 0)) {
    return Number.NaN;
  }
  return (volume * 60_000) / intervalMs;
}

/**
 * Компактная скорость TWAP: `3.0k/мин` или `USDT 3.0k/мин`.
 */
export function formatTwapSpeedPerMin(volume: number, intervalMs: number, notional = false): string {
  const speed = twapSpeedPerMinute(volume, intervalMs);
  if (!Number.isFinite(speed)) return '—';
  const body = `${formatTwapListVolume(speed)}/мин`;
  return notional ? `USDT ${body}` : body;
}

/**
 * Основная строка плашки/списка: `12:00:00→12:01:00 · 100 / 2.0с · 3.0k/мин`
 * (при notional — `USDT 1.0k … · USDT 3.0k/мин`).
 */
export function formatTwapListMainLine(
  pattern: Pick<AlorServerTwapPattern, 'startTime' | 'lastTime' | 'volume' | 'intervalMs' | 'notional'>,
): string {
  const notional = isTwapNotionalVolume(pattern);
  const speed = formatTwapSpeedPerMin(pattern.volume, pattern.intervalMs, notional);
  return `${formatTwapListClock(pattern.startTime)}→${formatTwapListClock(pattern.lastTime)} · ${formatTwapListVolumeLabel(pattern.volume, notional)} / ${formatTwapListInterval(pattern.intervalMs)} · ${speed}`;
}

/**
 * Цена size.
 */
export function formatTwapListPrice(value: number): string {
  if (!(Number.isFinite(value) && value > 0)) return '—';
  if (value >= 1000) return value.toFixed(2);
  if (value >= 1) return value.toFixed(4);
  return value.toFixed(5);
}

/**
 * Высота TWAP-строки с учётом live-блока.
 */
export function resolveTwapListTwapRowHeight(live: boolean): number {
  if (!live) return TWAP_LIST_MAIN_ROW_H;
  return TWAP_LIST_MAIN_ROW_H + TWAP_LIST_PROGRESS_H + TWAP_LIST_TIMING_H;
}

/**
 * Читает тему списка из CSS.
 */
export function resolveTwapListCanvasTheme(el: Element | null = null): TwapListCanvasTheme {
  const root = el ?? (typeof document !== 'undefined' ? document.documentElement : null);
  return {
    sides: resolveOrderbookSideColors(root),
    /** DOM-список: `text-white` */
    white: '#ffffff',
    /** DOM-список: `text-white/80` */
    whiteMuted: 'rgba(255, 255, 255, 0.8)',
    muted: readCssVar('--muted-foreground', 'rgba(148, 163, 184, 0.9)', root),
    amber: readCssVar('--tmp-fbbf24', '#fbbf24'),
    violet: readCssVar('--tmp-c4b5fd', '#c4b5fd'),
    card: readCssVar('--card', '#0f172a', root),
  };
}

/**
 * Синхронизация canvas DPR (как у стакана).
 */
export function syncTwapListCanvasSize(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): { w: number; h: number; dpr: number } {
  return syncScalpingOrderbookCanvasSize(canvas, cssWidth, cssHeight);
}

/**
 * Подготовка 2D-контекста.
 */
export function prepareTwapListCanvasContext(ctx: CanvasRenderingContext2D, dpr: number): void {
  prepareScalpingOrderbookCanvasContext(ctx, dpr);
  ctx.imageSmoothingEnabled = true;
}

/**
 * Раскладка TWAP-строк.
 */
export function layoutTwapListTwapRows(
  items: readonly AlorServerTwapPattern[],
  width: number,
  nowMs: number,
  transferByKey: ReadonlyMap<string, TwapTransferPeer>,
  labels: TwapListCanvasLabels,
  measureCtx: CanvasRenderingContext2D | null,
): TwapListLayout {
  const rows: TwapListTwapRowLayout[] = [];
  const transferHits: TwapListTransferHitZone[] = [];
  let y = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const key = serverTwapPatternKey(item);
    const live = isServerTwapLive(item, nowMs);
    const transfer = transferByKey.get(key) ?? null;
    const h = resolveTwapListTwapRowHeight(live);
    rows.push({ kind: 'twap', key, y, h, item, live, transfer });

    if (transfer && measureCtx) {
      const hit = measureTwapTransferHitZone(measureCtx, {
        rowY: y,
        width,
        peerSymbol: transfer.symbol,
        transferLabel: labels.transfer,
        live,
        count: item.count,
      });
      if (hit) {
        transferHits.push({ ...hit, rowKey: key, symbol: transfer.symbol });
      }
    }

    y += h;
    if (i < items.length - 1) y += TWAP_LIST_ROW_GAP;
  }

  return { width, height: Math.max(1, y), rows, transferHits };
}

/**
 * Раскладка Size-строк.
 */
export function layoutTwapListSizeRows(
  items: readonly AlorServerSizeHit[],
  width: number,
  keyOf: (hit: AlorServerSizeHit) => string,
): TwapListLayout {
  const rows: TwapListSizeRowLayout[] = [];
  let y = 0;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const h = TWAP_LIST_MAIN_ROW_H;
    rows.push({ kind: 'size', key: keyOf(item), y, h, item });
    y += h;
    if (i < items.length - 1) y += TWAP_LIST_ROW_GAP;
  }
  return { width, height: Math.max(1, y), rows, transferHits: [] };
}

/**
 * Hit-test перелива.
 */
export function hitTestTwapListTransfer(
  hits: readonly TwapListTransferHitZone[],
  x: number,
  y: number,
): TwapListTransferHitZone | null {
  for (const hit of hits) {
    if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) {
      return hit;
    }
  }
  return null;
}

/**
 * Рисует весь список.
 */
export function drawTwapList(
  ctx: CanvasRenderingContext2D,
  layout: TwapListLayout,
  theme: TwapListCanvasTheme,
  labels: TwapListCanvasLabels,
  nowMs: number,
): void {
  ctx.clearRect(0, 0, layout.width, layout.height);
  for (const row of layout.rows) {
    if (row.kind === 'twap') {
      drawTwapRow(ctx, row, theme, labels, nowMs, layout.width);
    } else {
      drawSizeRow(ctx, row, theme, layout.width);
    }
  }
}

function measureTwapTransferHitZone(
  ctx: CanvasRenderingContext2D,
  opts: {
    rowY: number;
    width: number;
    peerSymbol: string;
    transferLabel: string;
    live: boolean;
    count: number;
  },
): Omit<TwapListTransferHitZone, 'rowKey' | 'symbol'> | null {
  const { rowY, width, peerSymbol, transferLabel, live, count } = opts;
  /** Золотая точка live вместо текста LIVE. */
  const liveDotW = live ? 6 : 0;
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  const countW = ctx.measureText(`×${count}`).width;
  ctx.font = '500 10px ui-sans-serif, system-ui, sans-serif';
  const labelW = ctx.measureText(`${transferLabel} `).width;
  const symbolW = Math.max(8, ctx.measureText(peerSymbol).width + 2);

  let rightX = width - TWAP_LIST_PAD_X;
  if (live) {
    rightX -= liveDotW + TWAP_LIST_GAP_X;
  }
  rightX -= countW + TWAP_LIST_GAP_X;
  rightX -= labelW + symbolW;
  return {
    x: rightX + labelW,
    y: rowY + 6,
    w: symbolW,
    h: 20,
  };
}

function drawTwapRow(
  ctx: CanvasRenderingContext2D,
  row: TwapListTwapRowLayout,
  theme: TwapListCanvasTheme,
  labels: TwapListCanvasLabels,
  nowMs: number,
  width: number,
): void {
  const buy = row.item.side === 'buy';
  const bg = buy ? theme.sides.buyBg : theme.sides.sellBg;
  const sideColor = buy ? theme.sides.buy : theme.sides.sell;
  const { y, h, item, live, transfer } = row;

  ctx.fillStyle = bg;
  ctx.fillRect(0, y, width, h);
  ctx.fillStyle = sideColor;
  ctx.fillRect(0, y, TWAP_LIST_SIDE_BORDER_W, h);

  const midY = y + TWAP_LIST_MAIN_ROW_H / 2;
  ctx.textBaseline = 'middle';

  const notional = isTwapNotionalVolume(item);
  const main = `${formatTwapListClock(item.startTime)}→${formatTwapListClock(item.lastTime)} · ${formatTwapListVolumeLabel(item.volume, notional)} / ${formatTwapListInterval(item.intervalMs)}`;
  const mainX = TWAP_LIST_PAD_X;
  const countText = `×${item.count}`;
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  const countW = ctx.measureText(countText).width;
  const liveDotR = 3;
  let transferW = 0;
  if (transfer) {
    ctx.font = '500 10px ui-sans-serif, system-ui, sans-serif';
    transferW = ctx.measureText(`${labels.transfer} ${transfer.symbol}`).width + TWAP_LIST_GAP_X;
  }

  let rightX = width - TWAP_LIST_PAD_X;
  if (live) {
    rightX -= liveDotR * 2;
    ctx.fillStyle = theme.amber;
    ctx.beginPath();
    ctx.arc(rightX + liveDotR, midY, liveDotR, 0, Math.PI * 2);
    ctx.fill();
    rightX -= TWAP_LIST_GAP_X;
  }
  rightX -= countW;
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = sideColor;
  ctx.fillText(countText, rightX, midY);
  rightX -= TWAP_LIST_GAP_X;

  if (transfer) {
    rightX -= transferW - TWAP_LIST_GAP_X;
    ctx.font = '500 10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = theme.violet;
    ctx.fillText(`${labels.transfer} `, rightX, midY);
    const prefixW = ctx.measureText(`${labels.transfer} `).width;
    ctx.fillText(transfer.symbol, rightX + prefixW, midY);
    rightX -= TWAP_LIST_GAP_X;
  }

  const mainMaxW = Math.max(20, rightX - mainX);
  ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = theme.white;
  fillTruncatedText(ctx, main, mainX, midY, mainMaxW);

  if (live) {
    const progressY = y + TWAP_LIST_MAIN_ROW_H;
    const progress = resolveMoexAlgoIntervalProgress(item.lastTime, item.intervalMs, nowMs);
    ctx.fillStyle = buy ? withAlpha(theme.sides.buy, 0.2) : withAlpha(theme.sides.sell, 0.2);
    ctx.fillRect(0, progressY, width, TWAP_LIST_PROGRESS_H);
    ctx.fillStyle = buy ? theme.sides.buy : theme.sides.sell;
    ctx.fillRect(0, progressY, width * progress, TWAP_LIST_PROGRESS_H);

    const timingY = progressY + TWAP_LIST_PROGRESS_H + TWAP_LIST_TIMING_H / 2;
    const nextSec = resolveMoexAlgoNextHitSec(item.lastTime, item.intervalMs, nowMs);
    const started = labels.formatStartedAt(formatMoexAlgoStartClock(item.startTime));
    const next = labels.formatNextHit(nextSec.toFixed(1));
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = theme.muted;
    ctx.textBaseline = 'middle';
    ctx.fillText(started, TWAP_LIST_PAD_X, timingY);
    const nextUrgent = nextSec <= 1.5;
    ctx.font = nextUrgent ? '600 10px ui-sans-serif, system-ui, sans-serif' : '10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = nextUrgent ? theme.amber : theme.muted;
    const nextW = ctx.measureText(next).width;
    ctx.fillText(next, width - TWAP_LIST_PAD_X - nextW, timingY);
  }
}

/**
 * Строка Size: левый бордер стороны + time · qty ×count + price.
 */
function drawSizeRow(
  ctx: CanvasRenderingContext2D,
  row: TwapListSizeRowLayout,
  theme: TwapListCanvasTheme,
  width: number,
): void {
  const buy = String(row.item.side).toLowerCase() !== 'sell';
  const bg = buy ? theme.sides.buyBg : theme.sides.sellBg;
  const sideColor = buy ? theme.sides.buy : theme.sides.sell;
  const { y, h, item } = row;

  ctx.fillStyle = bg;
  ctx.fillRect(0, y, width, h);
  ctx.fillStyle = sideColor;
  ctx.fillRect(0, y, TWAP_LIST_SIDE_BORDER_W, h);

  const midY = y + h / 2;
  ctx.textBaseline = 'middle';

  const samePrice = item.minPrice === item.maxPrice;
  const priceText = samePrice
    ? formatTwapListPrice(item.minPrice)
    : `${formatTwapListPrice(item.minPrice)}–${formatTwapListPrice(item.maxPrice)}`;
  ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = theme.whiteMuted;
  const priceW = ctx.measureText(priceText).width;
  const priceX = width - TWAP_LIST_PAD_X - priceW;
  ctx.fillText(priceText, priceX, midY);

  const mainX = TWAP_LIST_PAD_X;
  const main = `${formatTwapListClock(item.timeMs)} · ${formatTwapListVolume(item.qty)}`;
  const countText = item.count > 1 ? ` ×${item.count}` : '';
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  const countW = countText ? ctx.measureText(countText).width : 0;
  /** flex-1 truncate: место до цены с gap, минус ×count внутри той же колонки. */
  const mainMaxW = Math.max(20, priceX - TWAP_LIST_GAP_X - countW - mainX);

  ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = theme.white;
  const drawnMain = truncateToWidth(ctx, main, mainMaxW);
  ctx.fillText(drawnMain, mainX, midY);

  if (countText) {
    const baseW = ctx.measureText(drawnMain).width;
    ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = sideColor;
    ctx.fillText(countText, mainX + baseW, midY);
  }
}

function fillTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
): void {
  ctx.fillText(truncateToWidth(ctx, text, maxW), x, y);
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${text.slice(0, mid)}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return lo <= 0 ? ellipsis : `${text.slice(0, lo)}${ellipsis}`;
}

function withAlpha(color: string, alpha: number): string {
  const m = color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (m) {
    return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${alpha})`;
  }
  if (color.startsWith('#') && (color.length === 7 || color.length === 4)) {
    const hex = color.length === 4
      ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`
      : color;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}
