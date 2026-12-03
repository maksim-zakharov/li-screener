/**
 * Позиция по market-ice (айс с прострелом) и крупным сделкам.
 *
 * bid-айс / buy size → лонг, ask-айс / sell size → шорт.
 * Объём = целиковый Σ эпизода / qty size.
 * Добор той же стороны — VWAP; встречная сторона уменьшает объём и пересчитывает avg;
 * перевес — переворот по цене нового входа.
 */

import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types';
import { resolveTwChartThemeColors, withAlpha } from '@/ClusterChart/deps/components/tw-chart-theme';
import { CLUSTER_CHART_POSITION_H } from './cluster-chart-build';
import { resolveClusterChartTimeToX } from './cluster-chart-twap';
import type { ClusterChartIcebergLevel } from './use-cluster-chart-icebergs';

export { CLUSTER_CHART_POSITION_H };

/** Отступ бара внутри панели, px. */
const POSITION_BAR_PAD_PX = 3;

/**
 * Компактный объём для подписи Pos (без импорта draw — цикл).
 */
function formatPositionQty(qty: number): string {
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
 * Цена для подписи Pos.
 */
function formatPositionPrice(price: number): string {
  if (!(Number.isFinite(price) && price > 0)) return '';
  const abs = Math.abs(price);
  const decimals = abs >= 100 ? 2 : abs >= 1 ? 3 : abs >= 0.01 ? 4 : 6;
  return price.toFixed(decimals).replace(/\.?0+$/, '') || '0';
}

/** Событие входа в позицию из айса с прострелом. */
export interface ClusterChartPositionFill {
  /**
   * Момент фиксации позиции, ms.
   * Конец налива в айс (`toMs`), не якорь прострела — иначе поза рисуется рано.
   */
  timeMs: number;
  /** bid = лонг, ask = шорт */
  side: 'bid' | 'ask';
  /** Целиковый объём айса (Σ), лоты */
  volume: number;
  /** Цена айса */
  price: number;
}

/** Снимок позиции после события. */
export interface ClusterChartPositionSnapshot {
  /** Signed qty: >0 long, <0 short, 0 flat */
  qty: number;
  /** Средняя цена открытой позиции; 0 если flat */
  avgPrice: number;
  /** Накопленный реализованный PnL (в цене × лоты) */
  realizedPnl: number;
}

/** Масштаб PnL: minstep × стоимость шага (₽ на 1 лот). */
export interface ClusterChartPnlScale {
  /** Шаг цены (minstep) */
  priceStep: number;
  /** Стоимость одного шага на 1 лот, ₽ */
  stepPrice: number;
}

/** Строка таблицы позиции на playhead. */
export interface ClusterChartPositionRow {
  /** Тикер */
  ticker: string;
  /** Signed объём (>0 long) */
  qty: number;
  /** Средняя */
  avgPrice: number;
  /** Цена mark на playhead */
  markPrice: number;
  /** Реализованный PnL, ₽ (если есть scale) */
  realizedPnl: number;
  /** Нереализованный PnL, ₽ (если есть scale) */
  unrealizedPnl: number;
}

/**
 * (Δцены × лоты) → ₽ по minstep/pricestep.
 * Без scale возвращает исходный price×lots (fallback).
 */
export function scaleClusterChartPnlToRub(
  priceLotsProduct: number,
  scale: ClusterChartPnlScale | null | undefined,
): number {
  if (!Number.isFinite(priceLotsProduct)) return 0;
  if (
    scale != null &&
    Number.isFinite(scale.priceStep) &&
    scale.priceStep > 0 &&
    Number.isFinite(scale.stepPrice) &&
    scale.stepPrice > 0
  ) {
    return (priceLotsProduct / scale.priceStep) * scale.stepPrice;
  }
  return priceLotsProduct;
}

/** Сегмент позиции на таймлайне. */
export interface ClusterChartPositionSegment {
  /** Начало сегмента, ms */
  fromMs: number;
  /** Конец сегмента, ms */
  toMs: number;
  /** Состояние */
  side: 'long' | 'short' | 'flat';
  /** Абсолютный объём */
  qty: number;
  /** Средняя */
  avgPrice: number;
}

/**
 * Собирает fills из market-ice уровней (только с прострелом).
 * Время = конец эпизода (`toMs`): поза обновляется после полного налива в айс.
 */
export function collectClusterChartPositionFills(
  levels: readonly ClusterChartIcebergLevel[],
): ClusterChartPositionFill[] {
  const out: ClusterChartPositionFill[] = [];
  for (const level of levels) {
    if (!(level.price > 0) || !(level.volume > 0)) continue;
    if (!(level.sweepVolume != null && level.sweepVolume > 0)) continue;
    if (level.side !== 'bid' && level.side !== 'ask') continue;
    const fromMs = level.fromMs != null && level.fromMs > 0 ? level.fromMs : 0;
    const toMs = level.toMs != null && level.toMs > 0 ? level.toMs : 0;
    // Фиксация после налива; если to нет — не раньше якоря прострела.
    const timeMs = toMs > 0 ? Math.max(toMs, fromMs) : fromMs;
    if (!(timeMs > 0)) continue;
    out.push({
      timeMs,
      side: level.side,
      volume: level.volume,
      price: level.price,
    });
  }
  out.sort((a, b) => a.timeMs - b.timeMs || a.price - b.price);
  return out;
}

/**
 * Цена size-хита для позиции (середина min/max).
 */
function resolveClusterChartSizeHitPrice(
  hit: Pick<AlorServerSizeHit, 'minPrice' | 'maxPrice'>,
): number {
  const loRaw = hit.minPrice;
  const hiRaw = hit.maxPrice;
  const lo = typeof loRaw === 'number' && Number.isFinite(loRaw) ? loRaw : 0;
  const hi = typeof hiRaw === 'number' && Number.isFinite(hiRaw) ? hiRaw : 0;
  if (lo > 0 && hi > 0) return (lo + hi) / 2;
  if (hi > 0) return hi;
  if (lo > 0) return lo;
  return 0;
}

/**
 * Собирает fills из крупных сделок (buy → лонг, sell → шорт).
 */
export function collectClusterChartPositionFillsFromLargeTrades(
  sizes: readonly AlorServerSizeHit[],
): ClusterChartPositionFill[] {
  const out: ClusterChartPositionFill[] = [];
  for (const hit of sizes) {
    if (!(hit.timeMs > 0) || !(hit.qty > 0)) continue;
    const sideRaw = String(hit.side).toLowerCase();
    if (sideRaw !== 'buy' && sideRaw !== 'sell') continue;
    const price = resolveClusterChartSizeHitPrice(hit);
    if (!(price > 0)) continue;
    out.push({
      timeMs: hit.timeMs,
      side: sideRaw === 'buy' ? 'bid' : 'ask',
      volume: hit.qty,
      price,
    });
  }
  out.sort((a, b) => a.timeMs - b.timeMs || a.price - b.price);
  return out;
}

/**
 * Объединяет fills (айс + крупные) и сортирует по времени.
 */
export function mergeClusterChartPositionFills(
  ...groups: readonly (readonly ClusterChartPositionFill[])[]
): ClusterChartPositionFill[] {
  const out: ClusterChartPositionFill[] = [];
  for (const group of groups) {
    for (const fill of group) out.push(fill);
  }
  out.sort((a, b) => a.timeMs - b.timeMs || a.price - b.price);
  return out;
}

/**
 * PnL закрытия `closedQty` лотов по цене fill относительно avg.
 * Лонг: (exit − avg) × qty; шорт: (avg − exit) × qty.
 */
export function resolveClusterChartClosedPnl(
  positionQty: number,
  avgPrice: number,
  exitPrice: number,
  closedQty: number,
): number {
  if (!(closedQty > 0) || !(avgPrice > 0) || !(exitPrice > 0)) return 0;
  if (positionQty > 0) return (exitPrice - avgPrice) * closedQty;
  if (positionQty < 0) return (avgPrice - exitPrice) * closedQty;
  return 0;
}

/**
 * Нереализованный PnL по mark.
 */
export function resolveClusterChartUnrealizedPnl(
  qty: number,
  avgPrice: number,
  markPrice: number,
): number {
  if (!(qty !== 0) || !(avgPrice > 0) || !(markPrice > 0)) return 0;
  if (qty > 0) return (markPrice - avgPrice) * qty;
  return (avgPrice - markPrice) * Math.abs(qty);
}

/**
 * Применяет один fill к снимку позиции (с накоплением realized).
 */
export function applyClusterChartPositionFill(
  prev: ClusterChartPositionSnapshot,
  fill: ClusterChartPositionFill,
): ClusterChartPositionSnapshot {
  const vol = fill.volume;
  if (!(vol > 0) || !(fill.price > 0)) return prev;
  const realizedBase = Number.isFinite(prev.realizedPnl) ? prev.realizedPnl : 0;

  const signed = fill.side === 'bid' ? vol : -vol;
  if (prev.qty === 0) {
    return { qty: signed, avgPrice: fill.price, realizedPnl: realizedBase };
  }

  const sameDir =
    (prev.qty > 0 && signed > 0) || (prev.qty < 0 && signed < 0);
  if (sameDir) {
    const nextQty = prev.qty + signed;
    const absPrev = Math.abs(prev.qty);
    const absNext = Math.abs(nextQty);
    const avgPrice =
      absNext > 0 ? (absPrev * prev.avgPrice + vol * fill.price) / absNext : 0;
    return { qty: nextQty, avgPrice, realizedPnl: realizedBase };
  }

  const absPos = Math.abs(prev.qty);
  if (vol < absPos) {
    const rem = absPos - vol;
    const avgPrice = (absPos * prev.avgPrice - vol * fill.price) / rem;
    const realizedPnl =
      realizedBase +
      resolveClusterChartClosedPnl(prev.qty, prev.avgPrice, fill.price, vol);
    return { qty: Math.sign(prev.qty) * rem, avgPrice, realizedPnl };
  }
  if (vol === absPos) {
    const realizedPnl =
      realizedBase +
      resolveClusterChartClosedPnl(prev.qty, prev.avgPrice, fill.price, absPos);
    return { qty: 0, avgPrice: 0, realizedPnl };
  }
  // Переворот: закрываем всю текущую, остаток — новая сторона.
  const rem = vol - absPos;
  const realizedPnl =
    realizedBase +
    resolveClusterChartClosedPnl(prev.qty, prev.avgPrice, fill.price, absPos);
  return { qty: Math.sign(signed) * rem, avgPrice: fill.price, realizedPnl };
}

/**
 * Позиция на момент playhead (fills с timeMs ≤ playhead).
 */
export function resolveClusterChartPositionAt(
  fills: readonly ClusterChartPositionFill[],
  playheadMs: number,
): ClusterChartPositionSnapshot {
  let snap: ClusterChartPositionSnapshot = { qty: 0, avgPrice: 0, realizedPnl: 0 };
  if (!(playheadMs > 0) || !fills.length) return snap;
  for (const fill of fills) {
    if (fill.timeMs > playheadMs) break;
    snap = applyClusterChartPositionFill(snap, fill);
  }
  return snap;
}

/**
 * Последняя цена сделки ≤ playhead.
 */
export function resolveClusterChartMarkPriceAt(
  trades: readonly { timeMs: number; price: number }[],
  playheadMs: number,
): number {
  if (!(playheadMs > 0) || !trades.length) return 0;
  let best = 0;
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const trade of trades) {
    if (!(trade.timeMs > 0) || !(trade.price > 0)) continue;
    if (trade.timeMs > playheadMs) continue;
    if (trade.timeMs >= bestMs) {
      bestMs = trade.timeMs;
      best = trade.price;
    }
  }
  return best;
}

/**
 * Строка таблицы на playhead.
 * PnL в ₽ при переданном {@link ClusterChartPnlScale}.
 */
export function buildClusterChartPositionRow(opts: {
  ticker: string;
  fills: readonly ClusterChartPositionFill[];
  trades: readonly { timeMs: number; price: number }[];
  playheadMs: number;
  /** minstep / стоимость шага */
  pnlScale?: ClusterChartPnlScale | null;
}): ClusterChartPositionRow | null {
  const { ticker, fills, trades, playheadMs, pnlScale = null } = opts;
  if (!ticker) return null;
  const snap = resolveClusterChartPositionAt(fills, playheadMs);
  const markPrice = resolveClusterChartMarkPriceAt(trades, playheadMs);
  const unrealizedRaw = resolveClusterChartUnrealizedPnl(
    snap.qty,
    snap.avgPrice,
    markPrice,
  );
  const realizedPnl = scaleClusterChartPnlToRub(snap.realizedPnl, pnlScale);
  const unrealizedPnl = scaleClusterChartPnlToRub(unrealizedRaw, pnlScale);
  if (snap.qty === 0 && !(Math.abs(realizedPnl) > 0)) {
    return null;
  }
  return {
    ticker,
    qty: snap.qty,
    avgPrice: snap.avgPrice,
    markPrice,
    realizedPnl,
    unrealizedPnl,
  };
}

/**
 * Строит сегменты позиции по fills до endMs (конец видимого дня/окна).
 */
export function buildClusterChartPositionSegments(
  fills: readonly ClusterChartPositionFill[],
  endMs: number,
): ClusterChartPositionSegment[] {
  if (!fills.length) return [];
  const lastEnd = Number.isFinite(endMs) && endMs > 0 ? endMs : fills[fills.length - 1]!.timeMs;
  const segments: ClusterChartPositionSegment[] = [];
  let snap: ClusterChartPositionSnapshot = { qty: 0, avgPrice: 0, realizedPnl: 0 };

  for (let i = 0; i < fills.length; i++) {
    const fill = fills[i]!;
    snap = applyClusterChartPositionFill(snap, fill);
    const next = fills[i + 1];
    const toMs = next != null ? Math.max(fill.timeMs, next.timeMs) : Math.max(fill.timeMs, lastEnd);
    const side: ClusterChartPositionSegment['side'] =
      snap.qty > 0 ? 'long' : snap.qty < 0 ? 'short' : 'flat';
    segments.push({
      fromMs: fill.timeMs,
      toMs: Math.max(fill.timeMs, toMs),
      side,
      qty: Math.abs(snap.qty),
      avgPrice: snap.avgPrice,
    });
  }
  return segments;
}

/**
 * Подпись сегмента: `L 22.0K @ 11.05` / `S …` / пусто для flat.
 */
export function formatClusterChartPositionLabel(segment: ClusterChartPositionSegment): string {
  if (segment.side === 'flat' || !(segment.qty > 0)) return '';
  const sideLetter = segment.side === 'long' ? 'L' : 'S';
  const qty = formatPositionQty(segment.qty);
  const px = formatPositionPrice(segment.avgPrice);
  return `${sideLetter} ${qty} @ ${px}`;
}

const positionPnlFmt = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  maximumFractionDigits: 0,
  signDisplay: 'exceptZero',
});

/**
 * Компактная подпись PnL-строки для HUD: `L 22K @ 11.05 · uPnL +120 ₽`.
 */
export function formatClusterChartPositionHudLine(
  row: ClusterChartPositionRow | null | undefined,
): string {
  if (!row) return '';
  if (!(row.qty !== 0) && !(Math.abs(row.realizedPnl) > 0)) return '';
  const sideLetter = row.qty > 0 ? 'L' : row.qty < 0 ? 'S' : 'F';
  const qty = formatPositionQty(Math.abs(row.qty));
  const avg = row.qty !== 0 ? formatPositionPrice(row.avgPrice) : '';
  const head =
    row.qty !== 0 && qty && avg ? `${sideLetter} ${qty} @ ${avg}` : sideLetter;
  const u = Number.isFinite(row.unrealizedPnl) ? row.unrealizedPnl : 0;
  const r = Number.isFinite(row.realizedPnl) ? row.realizedPnl : 0;
  const parts = [head];
  if (row.qty !== 0) {
    parts.push(`uPnL ${positionPnlFmt.format(u)}`);
  }
  if (Math.abs(r) > 0) {
    parts.push(`rPnL ${positionPnlFmt.format(r)}`);
  }
  return parts.join(' · ');
}

/**
 * Рисует панель позиции (одна дорожка) под TWAP.
 */
export function drawClusterChartPositionPanel(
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
    segments: readonly ClusterChartPositionSegment[];
  },
): void {
  const { left, width, top, height, columns, startX, colW, bucketMs, segments } = opts;
  if (!(width > 0) || !(height > 0)) return;

  const theme = resolveTwChartThemeColors();
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, top + 0.5);
  ctx.lineTo(left + width, top + 0.5);
  ctx.stroke();

  if (!segments.length || !columns.length) return;

  const barTop = top + POSITION_BAR_PAD_PX;
  const barH = Math.max(2, height - POSITION_BAR_PAD_PX * 2);

  for (const segment of segments) {
    if (segment.side === 'flat' || !(segment.qty > 0)) continue;
    const x0 = resolveClusterChartTimeToX({
      timeMs: segment.fromMs,
      columns,
      startX,
      colW,
      bucketMs,
    });
    const x1 = resolveClusterChartTimeToX({
      timeMs: segment.toMs,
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

    const color = segment.side === 'long' ? theme.success : theme.destructive;
    ctx.fillStyle = withAlpha(color, 0.55);
    ctx.fillRect(clippedLeft, barTop, clippedRight - clippedLeft, barH);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(
      clippedLeft + 0.5,
      barTop + 0.5,
      Math.max(0, clippedRight - clippedLeft - 1),
      Math.max(0, barH - 1),
    );

    const label = formatClusterChartPositionLabel(segment);
    if (label && clippedRight - clippedLeft >= 40) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(clippedLeft + 2, barTop, Math.max(0, clippedRight - clippedLeft - 4), barH);
      ctx.clip();
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, clippedLeft + 4, barTop + barH / 2);
      ctx.restore();
    }
  }
}
