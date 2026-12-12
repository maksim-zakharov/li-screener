// @ts-nocheck
import type {
  TradersDiariesPositionDealRow,
  TradersDiariesPositionRow,
} from '../../api/common/traders-diaries/traders-diaries.service';
import {
  countMoexPriceTickDecimals,
  roundMoexOrderbookPriceToTick,
} from './moex-scalping-fsr-orders';

/** Позиция для подсветки строки и футера стакана MOEX. */
export interface MoexScalpingBookPosition {
  /** Тикер (как в дневнике) */
  symbol: string;
  /** Сторона: buy = long, sell = short */
  side: 'buy' | 'sell';
  /** Объём в лотах (всегда > 0) */
  qty: number;
  /** Средняя цена входа (null — только футер без полосы) */
  avgPrice: number | null;
  /**
   * Шаг цены / стоимость шага из сделок дневника.
   * Нужен для корректного PnL фьючерсов; для спота может быть null.
   */
  moexScale: MoexScalpingPnlScale | null;
  /** Валюта PnL */
  asset: string;
}

/** Параметры пересчёта PnL MOEX (step / step_price). */
export interface MoexScalpingPnlScale {
  /** Шаг цены */
  priceStep: number;
  /** Стоимость одного шага на 1 контракт */
  stepPrice: number;
}

/** Ключ localStorage галочки «Показывать позиции». */
export const MOEX_SCALPING_SHOW_POSITIONS_KEY = 'scalping-moex-show-positions';

/** Ключ localStorage: PnL футера стакана — деньги или пункты. */
export const MOEX_SCALPING_PNL_UNIT_KEY = 'scalping-moex-position-pnl-unit';

/** Единица PnL в футере стакана. */
export type MoexScalpingPnlDisplayUnit = 'money' | 'points';

/** Ключ localStorage галочки «Компактный режим (без стакана)». */
export const MOEX_SCALPING_COMPACT_MODE_KEY = 'scalping-moex-compact-mode';

/** Ключ localStorage размера сетки карточек. */
export const MOEX_SCALPING_GRID_SIZE_KEY = 'scalping-moex-grid-size';

/** Размер сетки карточек скальпинга MOEX. */
export interface MoexScalpingGridSize {
  /** Число строк */
  rows: number;
  /** Число столбцов */
  cols: number;
}

/** Размер сетки по умолчанию (как прежняя раскладка 2×2). */
export const MOEX_SCALPING_DEFAULT_GRID_SIZE: MoexScalpingGridSize = { rows: 2, cols: 2 };

/**
 * Нормализует тикер для сравнения (верхний регистр, без префикса MOEX:).
 */
export function normalizeMoexScalpingSymbol(symbol: string): string {
  return symbol.replace(/^MOEX:/i, '').trim().toUpperCase();
}

/**
 * Совпадает ли позиция дневника с тикером вотчлиста.
 */
export function moexScalpingPositionMatchesSymbol(
  positionSymbol: string,
  watchSymbol: string,
): boolean {
  const a = normalizeMoexScalpingSymbol(positionSymbol);
  const b = normalizeMoexScalpingSymbol(watchSymbol);
  return Boolean(a && b && a === b);
}

/**
 * Читает галочку из localStorage.
 */
export function loadMoexScalpingShowPositions(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(MOEX_SCALPING_SHOW_POSITIONS_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Единица PnL футера стакана (`money` | `points`).
 */
export function loadMoexScalpingPnlDisplayUnit(): MoexScalpingPnlDisplayUnit {
  if (typeof localStorage === 'undefined') return 'money';
  try {
    const raw = localStorage.getItem(MOEX_SCALPING_PNL_UNIT_KEY)?.trim().toLowerCase();
    return raw === 'points' ? 'points' : 'money';
  } catch {
    return 'money';
  }
}

/**
 * Сохраняет единицу PnL футера стакана.
 */
export function saveMoexScalpingPnlDisplayUnit(unit: MoexScalpingPnlDisplayUnit): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MOEX_SCALPING_PNL_UNIT_KEY, unit === 'points' ? 'points' : 'money');
  } catch {
    // quota / private mode
  }
}

/**
 * Сохраняет галочку.
 */
export function saveMoexScalpingShowPositions(value: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MOEX_SCALPING_SHOW_POSITIONS_KEY, value ? 'true' : 'false');
  } catch {
    // quota / private mode
  }
}

/**
 * Читает галочку компактного режима (без стакана) из localStorage.
 */
export function loadMoexScalpingCompactMode(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(MOEX_SCALPING_COMPACT_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Сохраняет галочку компактного режима.
 */
export function saveMoexScalpingCompactMode(value: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MOEX_SCALPING_COMPACT_MODE_KEY, value ? 'true' : 'false');
  } catch {
    // quota / private mode
  }
}

/**
 * Нормализует размер сетки в допустимые границы 1..10.
 */
export function clampMoexScalpingGridSize(size: MoexScalpingGridSize): MoexScalpingGridSize {
  const rows = Math.min(10, Math.max(1, Math.floor(size.rows)));
  const cols = Math.min(10, Math.max(1, Math.floor(size.cols)));
  return {
    rows: Number.isFinite(rows) ? rows : MOEX_SCALPING_DEFAULT_GRID_SIZE.rows,
    cols: Number.isFinite(cols) ? cols : MOEX_SCALPING_DEFAULT_GRID_SIZE.cols,
  };
}

/**
 * Читает размер сетки из localStorage.
 */
export function loadMoexScalpingGridSize(): MoexScalpingGridSize {
  if (typeof localStorage === 'undefined') return { ...MOEX_SCALPING_DEFAULT_GRID_SIZE };
  try {
    const raw = localStorage.getItem(MOEX_SCALPING_GRID_SIZE_KEY);
    if (!raw) return { ...MOEX_SCALPING_DEFAULT_GRID_SIZE };
    const parsed = JSON.parse(raw) as { rows?: unknown; cols?: unknown };
    const rows = typeof parsed.rows === 'number' ? parsed.rows : MOEX_SCALPING_DEFAULT_GRID_SIZE.rows;
    const cols = typeof parsed.cols === 'number' ? parsed.cols : MOEX_SCALPING_DEFAULT_GRID_SIZE.cols;
    return clampMoexScalpingGridSize({ rows, cols });
  } catch {
    return { ...MOEX_SCALPING_DEFAULT_GRID_SIZE };
  }
}

/**
 * Сохраняет размер сетки.
 */
export function saveMoexScalpingGridSize(size: MoexScalpingGridSize): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MOEX_SCALPING_GRID_SIZE_KEY, JSON.stringify(clampMoexScalpingGridSize(size)));
  } catch {
    // quota / private mode
  }
}

/**
 * Оставляет позиции дневника, чьи тикеры есть в вотчлисте.
 */
export function filterDiaryPositionsForWatchlist(
  positions: readonly TradersDiariesPositionRow[],
  watchSymbols: readonly string[],
): TradersDiariesPositionRow[] {
  if (!watchSymbols.length) return [];
  const watchSet = new Set(watchSymbols.map(normalizeMoexScalpingSymbol).filter(Boolean));
  return positions.filter((row) => {
    const key = normalizeMoexScalpingSymbol(row.symbol);
    return key && watchSet.has(key);
  });
}

/**
 * Собирает карту тикер → позиция для стаканов (net one-way + avg по сделкам).
 */
export function buildMoexScalpingBookPositionsBySymbol(
  positions: readonly TradersDiariesPositionRow[],
  dealsByKey: Map<string, TradersDiariesPositionDealRow[]>,
): Map<string, MoexScalpingBookPosition> {
  const groups = new Map<string, TradersDiariesPositionRow[]>();
  for (const row of positions) {
    const key = normalizeMoexScalpingSymbol(row.symbol);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const out = new Map<string, MoexScalpingBookPosition>();
  for (const [symbolKey, rows] of groups) {
    const netPos = rows.reduce((sum, row) => sum + row.pos, 0);
    const qty = Math.abs(netPos);
    if (!(qty > 0)) continue;

    const representative = rows.reduce(
      (best, row) => (Math.abs(row.pos) > Math.abs(best.pos) ? row : best),
      rows[0]!,
    );
    const deals: TradersDiariesPositionDealRow[] = [];
    for (const row of rows) {
      const key = `${row.trader_guid}|${row.board}|${row.symbol}|${row.deal1_id}|${row.deal2_id}`;
      const list = dealsByKey.get(key);
      if (list?.length) deals.push(...list);
    }

    out.set(symbolKey, {
      symbol: representative.symbol,
      side: netPos >= 0 ? 'buy' : 'sell',
      qty,
      avgPrice: computeAvgPriceFromDeals(deals),
      moexScale: resolveMoexScalpingPnlScale(deals),
      asset: representative.asset || '',
    });
  }

  return out;
}

/**
 * Маркировочная цена из стакана: long → best bid, short → best ask.
 */
export function resolveMoexScalpingMarkPrice(
  side: 'buy' | 'sell',
  bestBid: number | null | undefined,
  bestAsk: number | null | undefined,
): number | null {
  const mark = side === 'buy' ? bestBid : bestAsk;
  if (mark == null || !Number.isFinite(mark) || !(mark > 0)) return null;
  return mark;
}

/** Тон подсветки PnL на стакане. */
export type MoexScalpingPositionPnlTone = 'profit' | 'loss';

/** Диапазон заливки стакана: от цены входа до mark. */
export interface MoexScalpingPositionPnlBand {
  /** Нижняя цена диапазона (min avg/mark) */
  lowPrice: number;
  /** Верхняя цена диапазона (max avg/mark) */
  highPrice: number;
  /** Зелёный (плюс) / красный (минус) */
  tone: MoexScalpingPositionPnlTone;
}

/**
 * Диапазон заливки от avg до mark; null если нет PnL или цен.
 */
export function buildMoexScalpingPositionPnlBand(
  side: 'buy' | 'sell',
  avgPrice: number | null,
  markPrice: number | null,
): MoexScalpingPositionPnlBand | null {
  if (avgPrice == null || !(avgPrice > 0) || markPrice == null || !(markPrice > 0)) {
    return null;
  }
  const priceDiff = side === 'buy' ? markPrice - avgPrice : avgPrice - markPrice;
  if (!Number.isFinite(priceDiff) || priceDiff === 0) return null;
  const lowPrice = Math.min(avgPrice, markPrice);
  const highPrice = Math.max(avgPrice, markPrice);
  if (!(highPrice > lowPrice)) return null;
  return {
    lowPrice,
    highPrice,
    tone: priceDiff > 0 ? 'profit' : 'loss',
  };
}

/**
 * Попадает ли цена уровня в диапазон PnL (с допуском тика).
 */
export function isPriceInMoexScalpingPositionPnlBand(
  price: number,
  band: MoexScalpingPositionPnlBand,
  eps: number,
): boolean {
  if (!Number.isFinite(price)) return false;
  const pad = Number.isFinite(eps) && eps > 0 ? eps : 0;
  return price >= band.lowPrice - pad && price <= band.highPrice + pad;
}

/**
 * Нереализованный PnL по средней и маркировочной цене стакана.
 * Long: mark = bid; short: mark = ask.
 */
export function computeMoexScalpingPositionPnl(
  side: 'buy' | 'sell',
  qty: number,
  avgPrice: number | null,
  markPrice: number | null,
  moexScale: MoexScalpingPnlScale | null = null,
): number | null {
  if (!(qty > 0) || avgPrice == null || !(avgPrice > 0) || markPrice == null || !(markPrice > 0)) {
    return null;
  }
  const priceDiff = side === 'buy' ? markPrice - avgPrice : avgPrice - markPrice;
  if (
    moexScale != null &&
    moexScale.priceStep > 0 &&
    moexScale.stepPrice > 0
  ) {
    return (priceDiff / moexScale.priceStep) * moexScale.stepPrice * qty;
  }
  return priceDiff * qty;
}

/**
 * Нереализованный PnL в пунктах (шаги priceStep), без × лоты — как CScalp/`п`.
 * `priceStep` — из moexScale или minstep инструмента.
 */
export function computeMoexScalpingPositionPnlPoints(
  side: 'buy' | 'sell',
  avgPrice: number | null,
  markPrice: number | null,
  priceStep: number | null,
): number | null {
  if (avgPrice == null || !(avgPrice > 0) || markPrice == null || !(markPrice > 0)) {
    return null;
  }
  if (priceStep == null || !(priceStep > 0)) return null;
  const priceDiff = side === 'buy' ? markPrice - avgPrice : avgPrice - markPrice;
  const steps = priceDiff / priceStep;
  if (!Number.isFinite(steps)) return null;
  return Math.round(steps);
}

/**
 * Позиция для конкретного тикера вотчлиста.
 */
export function resolveMoexScalpingBookPosition(
  bySymbol: Map<string, MoexScalpingBookPosition>,
  watchSymbol: string,
): MoexScalpingBookPosition | null {
  return bySymbol.get(normalizeMoexScalpingSymbol(watchSymbol)) ?? null;
}

/**
 * Формат объёма футера: `360л` (long) / `-360л` (short), без плюса у лонга.
 */
export function formatMoexScalpingPositionQty(side: 'buy' | 'sell', qty: number): string {
  const abs = Math.abs(qty);
  if (!(abs > 0)) return '0л';
  const lots = Number.isInteger(abs) ? String(abs) : String(Math.round(abs));
  if (side === 'sell') return `-${lots}л`;
  return `${lots}л`;
}

/** PnL в рублях через Intl (ru-RU, минус только у убытка). */
const moexScalpingPnlFormatter = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

/**
 * Формат PnL футера: полное число через Intl.NumberFormat (RUB), без compact/K.
 */
export function formatMoexScalpingPositionPnl(pnl: number | null): string {
  if (pnl == null || !Number.isFinite(pnl)) return '—';
  return moexScalpingPnlFormatter.format(pnl);
}

/**
 * Формат PnL в пунктах: `-7п` / `12п`.
 */
export function formatMoexScalpingPositionPnlPoints(points: number | null): string {
  if (points == null || !Number.isFinite(points)) return '—';
  return `${points}п`;
}

/**
 * Формат PnL футера по выбранной единице.
 */
export function formatMoexScalpingPositionPnlByUnit(
  unit: MoexScalpingPnlDisplayUnit,
  moneyPnl: number | null,
  pointsPnl: number | null,
): string {
  return unit === 'points'
    ? formatMoexScalpingPositionPnlPoints(pointsPnl)
    : formatMoexScalpingPositionPnl(moneyPnl);
}

/**
 * Формат средней цены для футера (округление к minstep инструмента).
 */
export function formatMoexScalpingPositionAvgPrice(
  avgPrice: number | null,
  priceTick?: number | null,
): string {
  if (avgPrice == null || !Number.isFinite(avgPrice) || !(avgPrice > 0)) return '—';
  const tick = priceTick != null && Number.isFinite(priceTick) && priceTick > 0 ? priceTick : null;
  const price =
    tick != null ? roundMoexOrderbookPriceToTick(avgPrice, tick) : avgPrice;
  const fractionDigits = tick != null ? countMoexPriceTickDecimals(tick) : 5;
  return price.toLocaleString('ru-RU', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

/**
 * Средневзвешенная цена по сделкам позиции.
 */
function computeAvgPriceFromDeals(deals: readonly TradersDiariesPositionDealRow[]): number | null {
  let totalQty = 0;
  let totalValue = 0;
  for (const deal of deals) {
    const qty = Math.abs(deal.amount);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(deal.price)) continue;
    totalQty += qty;
    totalValue += qty * deal.price;
  }
  if (!(totalQty > 0)) return null;
  return totalValue / totalQty;
}

/**
 * Берёт step / step_price из сделок дневника.
 */
function resolveMoexScalpingPnlScale(
  deals: readonly TradersDiariesPositionDealRow[],
): MoexScalpingPnlScale | null {
  if (!deals.length) return null;
  const deal =
    deals.find((row) => {
      const stepPrice = Number.parseFloat(row.step_price);
      return Number.isFinite(stepPrice) && stepPrice > 0;
    }) ?? deals[0];
  if (!deal) return null;
  const priceStep = Number.parseFloat(deal.step);
  const stepPrice = Number.parseFloat(deal.step_price);
  if (!Number.isFinite(priceStep) || priceStep <= 0 || !Number.isFinite(stepPrice) || stepPrice <= 0) {
    return null;
  }
  return { priceStep, stepPrice };
}
