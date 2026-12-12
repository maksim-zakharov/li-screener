// @ts-nocheck
import { ClearMarksMode, type Mark } from '@/ClusterChart/deps/assets/charting_library';
import { CHART_SESSION_TZ } from '@/ClusterChart/deps/api/common/chart-session';
import type { ReplayAlgoChartMarker } from '@/ClusterChart/replay-algo-types';
import { snapTradeTimeToResolution, type ChartInstrumentTrade } from './chart-instrument-trades';
import { TRADE_MARKER_BUY, TRADE_MARKER_SELL } from './instrument-trade-markers-overlay';
import { withAlpha } from './tw-chart-theme';

import { readCssVar } from '@/ClusterChart/deps/lib/css-color';
/** Прозрачность точки неактивного TWAP. */
export const TWAP_INACTIVE_DOT_OPACITY = 0.35;

/** Время сделки в тултипе — всегда Europe/Moscow, как ось TradingView. */
export function formatChartTradeTimeLabel(timeSec: number): string {
  if (!(timeSec > 0)) return '';
  return new Date(timeSec * 1000).toLocaleString('ru-RU', { timeZone: CHART_SESSION_TZ });
}

/** Слой реестра bar marks (не затирают друг друга). */
export type ChartBarMarksLayer = 'algo' | 'trades' | 'ta' | 'sizes';

/** Слои TWAP-точек и крупных сделок (private marks на графике). */
export const CHART_BAR_MARKS_PRIVATE_LAYERS: readonly ChartBarMarksLayer[] = ['algo', 'sizes'];

/**
 * Порядок слоёв в getMarks.
 * TV назначает `order` по мере обхода: больше order — дальше от свечи.
 * Крупные сделки (`sizes`) последними, чтобы лежать поверх точек TWAP.
 */
const CHART_BAR_MARKS_LAYER_ORDER: readonly ChartBarMarksLayer[] = ['trades', 'ta', 'algo', 'sizes'];

/** Маркер ложного пробоя наклонки для bar marks. */
export interface TrendlineFakeoutChartMarker {
  /** Стабильный id */
  id: string;
  /** Unix time свечи */
  time: number;
  /** high = сопротивление, low = поддержка */
  kind: 'high' | 'low';
  /** Id наклонки */
  trendlineId: string;
  /** Цвет наклонки (заливка/обводка маркера) */
  lineColor?: string;
  /** Тикер ячейки multi-chart */
  chartTicker?: string;
}

/** Реестр bar marks по тикеру и слою (для DataFeed.getMarks). */
const marksByTickerLayer = new Map<string, Map<ChartBarMarksLayer, ChartBarMark[]>>();

/**
 * Тултипы по id mark (text в Mark для TV оставляем пустым — иначе hover).
 * Показ только по клику через onMarkClick.
 */
const tooltipsByMarkId = new Map<string, string>();

/**
 * Нормализует тикер для ключа реестра (без префикса биржи; спред — по ногам).
 * `MOEX:SI-12.26/MOEX:CNY-12.26` → `SI-12.26/CNY-12.26`.
 */
export function normalizeChartMarksTicker(ticker: string): string {
  return ticker
    .split('/')
    .map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return '';
      const colon = trimmed.lastIndexOf(':');
      return (colon >= 0 ? trimmed.slice(colon + 1) : trimmed).toUpperCase();
    })
    .filter(Boolean)
    .join('/');
}

/**
 * SVG круга с буквой L/S (как в реплее).
 */
export function buildAlgoLetterMarkSvg(params: {
  /** Буква */
  letter: 'L' | 'S';
  /** Заливка круга */
  fillColor: string;
  /** Цвет обводки и буквы */
  textColor: string;
}): string {
  const { letter, fillColor, textColor } = params;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <circle cx="12" cy="12" r="10" fill="${fillColor}" stroke="${textColor}" stroke-width="1.5"/>
  <text x="12" y="16.5" text-anchor="middle" font-size="11" font-weight="700" font-family="sans-serif" fill="${textColor}">${letter}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * SVG точки buy/sell (TWAP на live-графике) — без буквы L/S.
 * @param opacity 1 = активный TWAP; меньше — неактивный (полупрозрачный).
 */
export function buildSideDotMarkSvg(color: string, opacity = 1): string {
  const base = color.trim() || '#24ae64';
  const clamped = Math.min(1, Math.max(0, opacity));
  const fill = clamped < 1 ? withAlpha(base, clamped) : base;
  const strokeAlpha = 0.35 * clamped;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <circle cx="12" cy="12" r="5.5" fill="${fill}" stroke="rgba(0,0,0,${strokeAlpha})" stroke-width="1"/>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * SVG круга с подписью FK (ложный пробой наклонки).
 */
export function buildFakeoutMarkSvg(params: {
  /** Заливка круга */
  fillColor: string;
  /** Цвет обводки и букв */
  textColor: string;
}): string {
  const { fillColor, textColor } = params;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <circle cx="12" cy="12" r="10" fill="${fillColor}" stroke="${textColor}" stroke-width="1.5"/>
  <text x="12" y="16" text-anchor="middle" font-size="9" font-weight="700" font-family="sans-serif" fill="${textColor}">FK</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Стрелка сделки без хвоста: только остриё (вогнутое основание), прямые углы на стыках.
 * Без cover-круга — фон mark прозрачный, не перекрывает другие marks/фигуры.
 * Buy — вверх (под баром), sell — вниз (над баром).
 */
export function buildTradeArrowMarkSvg(side: 'buy' | 'sell', color: string): string {
  /** Остриё без стержня: вогнутый задний край, miter-углы. */
  const arrowPath = side === 'buy' ? 'M12 1 L22 20 L12 14 L2 20 Z' : 'M12 23 L2 4 L12 10 L22 4 Z';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <path d="${arrowPath}" fill="${color}" stroke="rgba(0,0,0,0.35)" stroke-width="1" stroke-linejoin="miter"/>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Компактный объём для тултипа. */
export function formatMarkVolume(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(value * 100) / 100);
}

/** Компактный интервал TWAP. */
function formatMarkInterval(ms: number): string {
  if (!(ms > 0)) return '';
  if (ms >= 10_000) return `${(ms / 1000).toFixed(1)}с`;
  return `${(ms / 1000).toFixed(2)}с`;
}

/** Компактная цена. */
function formatMarkPrice(value: number): string {
  if (!(Number.isFinite(value) && value > 0)) return '';
  if (value >= 1000) return value.toFixed(2);
  if (value >= 1) return value.toFixed(4);
  return value.toFixed(5);
}

/**
 * Цена в карточке крупной сделки: без лишних нулей и без float-артефактов
 * (`12.405000000000001` → `12.405`, `84652` не `84652.00`).
 */
export function formatSizeTooltipPrice(value: number): string {
  if (!(Number.isFinite(value) && value > 0)) return '';
  if (Math.abs(value - Math.round(value)) < 1e-9) return String(Math.round(value));
  // toPrecision срезает хвост float64, затем убираем хвостовые нули.
  const cleaned = Number(value.toPrecision(12));
  if (!(Number.isFinite(cleaned) && cleaned > 0)) return '';
  if (Math.abs(cleaned - Math.round(cleaned)) < 1e-9) return String(Math.round(cleaned));
  return String(cleaned)
    .replace(/(\.\d*?[1-9])0+$/, '$1')
    .replace(/\.0+$/, '');
}

/** Карточка тултипа крупной сделки (Sizes). */
export interface ChartSizeTooltipCard {
  /** Сторона агрессора */
  side: 'buy' | 'sell';
  /** Цена старта движения (buy: min, sell: max) */
  priceFrom: number;
  /** Цена конца движения (buy: max, sell: min) */
  priceTo: number;
  /** Δ цены в пунктах (priceTo − priceFrom) */
  points: number;
  /** Суммарный объём */
  volume: number;
  /** Число принтов (если > 0) */
  printCount?: number;
  /** Время сделки (epoch ms) — для HH:mm:ss.SSS в тултипе */
  timeMs?: number;
  /** Σ эпизода (прострел + айс / вспышка вставки), лоты */
  iceTotalVolume?: number;
  /**
   * Прострел — агрессивный объём перед/в айс, лоты.
   * Фил айс = iceTotalVolume − iceSweepVolume.
   */
  iceSweepVolume?: number;
  /** Появление эпизода, ms */
  iceFromMs?: number;
  /** Окончание эпизода, ms */
  iceToMs?: number;
  /** Вставка (маркер I): тултип как айс + stop */
  kind?: 'insertion';
  /** Цена стопа (круглый упор вставки) */
  stopPrice?: number;
}

/** Маркер айс для обогащения Size-тултипа (прострел / Σ). */
export interface ChartSizeTooltipIceMark {
  /** Цена айс */
  price: number;
  /** Resting-сторона */
  side?: 'bid' | 'ask';
  /** Σ на айс */
  volume?: number;
  /** Объём прострела */
  sweepVolume?: number;
  /** Мин. цена прострела */
  sweepMinPrice?: number;
  /** Макс. цена прострела */
  sweepMaxPrice?: number;
  /** Начало эпизода, ms */
  fromMs?: number;
  /** Конец эпизода, ms */
  toMs?: number;
}

/**
 * Собирает карточку Size из hit маркера.
 */
export function buildChartSizeTooltipCard(hit: ReplayAlgoChartMarker['hits'][number]): ChartSizeTooltipCard {
  return buildChartSizeTooltipCardFromHits([hit]);
}

/**
 * Карточка Size по всем hits маркера: цена «от–до» по min/max, объём и принты суммируются.
 */
export function buildChartSizeTooltipCardFromHits(
  hits: readonly ReplayAlgoChartMarker['hits'][number][],
  sideHint?: 'buy' | 'sell',
): ChartSizeTooltipCard {
  const first = hits[0];
  const side =
    sideHint === 'buy' || sideHint === 'sell'
      ? sideHint
      : first?.side === 'sell'
        ? 'sell'
        : 'buy';
  if (!hits.length) {
    return { side, priceFrom: 0, priceTo: 0, points: 0, volume: 0 };
  }
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let volume = 0;
  let printCount = 0;
  let timeMs = 0;
  for (const hit of hits) {
    const lo =
      hit.minPrice != null && Number.isFinite(hit.minPrice) && hit.minPrice > 0 ? hit.minPrice : 0;
    const hi =
      hit.maxPrice != null && Number.isFinite(hit.maxPrice) && hit.maxPrice > 0 ? hit.maxPrice : lo;
    if (lo > 0) {
      min = Math.min(min, lo);
      max = Math.max(max, lo);
    }
    if (hi > 0) {
      min = Math.min(min, hi);
      max = Math.max(max, hi);
    }
    if (Number.isFinite(hit.volume) && hit.volume > 0) volume += hit.volume;
    printCount +=
      hit.printCount != null && Number.isFinite(hit.printCount) && hit.printCount > 0
        ? hit.printCount
        : 1;
    if (Number.isFinite(hit.timeMs) && hit.timeMs > 0) {
      if (!(timeMs > 0) || hit.timeMs < timeMs) timeMs = hit.timeMs;
    }
  }
  const timePart = timeMs > 0 ? { timeMs } : {};
  if (!(min < Number.POSITIVE_INFINITY && max > 0)) {
    return {
      side,
      priceFrom: 0,
      priceTo: 0,
      points: 0,
      volume,
      ...(printCount > 1 ? { printCount } : {}),
      ...timePart,
    };
  }
  const priceFrom = side === 'sell' ? max : min;
  const priceTo = side === 'sell' ? min : max;
  return {
    side,
    priceFrom,
    priceTo,
    points: priceTo - priceFrom,
    volume,
    ...(printCount > 1 ? { printCount } : {}),
    ...timePart,
  };
}

/**
 * Подпись цены в карточке Size: одна цена или «от – до».
 * Порядок сохраняем: buy min→max, sell max→min (направление проедания).
 */
export function formatSizeTooltipPriceRange(priceFrom: number, priceTo: number): string {
  const fromLabel = formatSizeTooltipPrice(priceFrom);
  if (!(priceTo > 0) || !(priceFrom > 0)) return fromLabel;
  const toLabel = formatSizeTooltipPrice(priceTo);
  if (!fromLabel) return toLabel;
  if (!toLabel || fromLabel === toLabel) return fromLabel;
  return `${fromLabel} – ${toLabel}`;
}

/**
 * Сериализует карточку Size в строку секции (для merge/registry).
 * Формат: `SIZE sell … [timeMs [iceTotal iceSweep [iceFrom iceTo] [ins [stopPrice]]]]`
 */
export function formatChartSizeTooltipCardLine(card: ChartSizeTooltipCard): string {
  const prints = card.printCount != null && card.printCount > 0 ? card.printCount : 0;
  const base = `SIZE ${card.side} ${card.volume} ${prints} ${card.priceFrom} ${card.priceTo}`;
  const hasIce =
    card.iceTotalVolume != null &&
    Number.isFinite(card.iceTotalVolume) &&
    card.iceTotalVolume > 0;
  const hasTime = card.timeMs != null && Number.isFinite(card.timeMs) && card.timeMs > 0;
  const isInsertion = card.kind === 'insertion';
  const hasStop =
    card.stopPrice != null && Number.isFinite(card.stopPrice) && card.stopPrice > 0;
  const hasIceWindow =
    card.iceFromMs != null &&
    Number.isFinite(card.iceFromMs) &&
    card.iceFromMs > 0 &&
    card.iceToMs != null &&
    Number.isFinite(card.iceToMs) &&
    card.iceToMs > 0;
  if (!hasTime && !hasIce && !isInsertion) return base;
  const timePart = hasTime ? Math.round(card.timeMs!) : 0;
  if (!hasIce) {
    if (!isInsertion) return `${base} ${timePart}`;
    return hasStop
      ? `${base} ${timePart} 0 0 ins ${card.stopPrice}`
      : `${base} ${timePart} 0 0 ins`;
  }
  const iceSweep =
    card.iceSweepVolume != null && Number.isFinite(card.iceSweepVolume) && card.iceSweepVolume > 0
      ? Math.round(card.iceSweepVolume)
      : 0;
  let core = `${base} ${timePart} ${Math.round(card.iceTotalVolume!)} ${iceSweep}`;
  if (hasIceWindow) {
    core = `${core} ${Math.round(card.iceFromMs!)} ${Math.round(card.iceToMs!)}`;
  }
  if (!isInsertion) return core;
  return hasStop ? `${core} ins ${card.stopPrice}` : `${core} ins`;
}

/**
 * Время карточки Size: `HH:mm:ss.SSS` (локальная TZ).
 */
export function formatSizeTooltipTime(timeMs: number): string {
  if (!(Number.isFinite(timeMs) && timeMs > 0)) return '';
  const d = new Date(timeMs);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}`;
}

/**
 * Парсит строку Size (новый и legacy формат).
 */
export function parseChartSizeTooltipCardLine(line: string): ChartSizeTooltipCard | null {
  const trimmed = line.trim();
  const encoded = /^SIZE (buy|sell) (\S+) (\S+) (\S+) (\S+)(?: (.+))?$/i.exec(trimmed);
  if (encoded) {
    const side = encoded[1]!.toLowerCase() === 'sell' ? 'sell' : 'buy';
    const volume = Number(encoded[2]);
    const prints = Number(encoded[3]);
    const priceFrom = Number(encoded[4]);
    const priceTo = Number(encoded[5]);
    if (![volume, priceFrom, priceTo].every((n) => Number.isFinite(n))) return null;
    const rest = encoded[6] != null ? encoded[6].trim().split(/\s+/).filter(Boolean) : [];
    const timeMsRaw = rest[0] != null ? Number(rest[0]) : NaN;
    const iceTotalRaw = rest[1] != null ? Number(rest[1]) : NaN;
    const iceSweepRaw = rest[2] != null ? Number(rest[2]) : NaN;
    const tail = rest.slice(3);
    const insIdx = tail.findIndex((t) => t.toLowerCase() === 'ins');
    const isInsertion = insIdx >= 0;
    const beforeIns = (isInsertion ? tail.slice(0, insIdx) : tail).map(Number);
    const afterIns = isInsertion ? tail.slice(insIdx + 1).map(Number) : [];
    const iceFromRaw = beforeIns[0];
    const iceToRaw = beforeIns[1];
    const stopRaw = afterIns[0];
    return {
      side,
      volume,
      priceFrom,
      priceTo,
      points: priceTo - priceFrom,
      ...(Number.isFinite(prints) && prints > 0 ? { printCount: prints } : {}),
      ...(Number.isFinite(timeMsRaw) && timeMsRaw > 0 ? { timeMs: timeMsRaw } : {}),
      ...(Number.isFinite(iceTotalRaw) && iceTotalRaw > 0 ? { iceTotalVolume: iceTotalRaw } : {}),
      ...(Number.isFinite(iceSweepRaw) && iceSweepRaw > 0 ? { iceSweepVolume: iceSweepRaw } : {}),
      ...(iceFromRaw != null && Number.isFinite(iceFromRaw) && iceFromRaw > 0
        ? { iceFromMs: iceFromRaw }
        : {}),
      ...(iceToRaw != null && Number.isFinite(iceToRaw) && iceToRaw > 0 ? { iceToMs: iceToRaw } : {}),
      ...(isInsertion ? { kind: 'insertion' as const } : {}),
      ...(stopRaw != null && Number.isFinite(stopRaw) && stopRaw > 0 ? { stopPrice: stopRaw } : {}),
    };
  }
  /** Legacy: `SELL · 752 · ×39 · 84642–84652` */
  const legacy = /^(BUY|SELL) · (\S+)(?: · ×(\d+))?(?: · (.+))?$/i.exec(trimmed);
  if (!legacy) return null;
  const side = legacy[1]!.toUpperCase() === 'SELL' ? 'sell' : 'buy';
  const volumeRaw = legacy[2]!;
  const volume = volumeRaw.endsWith('k') ? Number.parseFloat(volumeRaw.slice(0, -1)) * 1000 : Number(volumeRaw);
  if (!Number.isFinite(volume)) return null;
  const prints = legacy[3] != null ? Number(legacy[3]) : undefined;
  let min = 0;
  let max = 0;
  const pricePart = legacy[4]?.trim();
  if (pricePart) {
    const range = /^(.+?)[–-](.+)$/.exec(pricePart);
    if (range) {
      min = Number(range[1]);
      max = Number(range[2]);
    } else {
      min = Number(pricePart);
      max = min;
    }
  }
  if (!(min > 0)) {
    return {
      side,
      volume,
      priceFrom: 0,
      priceTo: 0,
      points: 0,
      ...(prints != null && prints > 0 ? { printCount: prints } : {}),
    };
  }
  if (!(max > 0)) max = min;
  const priceFrom = side === 'sell' ? max : min;
  const priceTo = side === 'sell' ? min : max;
  return {
    side,
    volume,
    priceFrom,
    priceTo,
    points: priceTo - priceFrom,
    ...(prints != null && prints > 0 ? { printCount: prints } : {}),
  };
}

/**
 * Подпись пунктов: `-10 pt`, `+3 pt`, `0 pt`.
 */
export function formatSizeTooltipPoints(points: number): string {
  if (!Number.isFinite(points)) return '0 pt';
  const rounded = Math.round(points * 1e8) / 1e8;
  if (Math.abs(rounded) < 1e-12) return '0 pt';
  const body =
    Math.abs(rounded - Math.round(rounded)) < 1e-9
      ? String(Math.round(rounded))
      : String(rounded)
          .replace(/(\.\d*?[1-9])0+$/, '$1')
          .replace(/\.0+$/, '');
  if (rounded > 0) return `+${body} pt`;
  return `${body} pt`;
}

/**
 * Компактная строка TWAP: BUY · 100 / 2.0с · ×4
 */
/** Сторона маркера: L/S по букве, A (айс) — по hit/position. */
function resolveAlgoMarkerTradeSide(marker: ReplayAlgoChartMarker): 'buy' | 'sell' {
  if (marker.letter === 'L') return 'buy';
  if (marker.letter === 'S') return 'sell';
  const hitSide = marker.hits[0]?.side;
  if (hitSide === 'buy' || hitSide === 'sell') return hitSide;
  return marker.position === 'belowBar' ? 'buy' : 'sell';
}

function formatTwapTooltipLine(marker: ReplayAlgoChartMarker): string {
  const side = resolveAlgoMarkerTradeSide(marker) === 'buy' ? 'BUY' : 'SELL';
  const vols = marker.hits.map((h) => h.volume).filter((v) => Number.isFinite(v) && v > 0);
  const vol = vols[0] ?? 0;
  const count = marker.hits.length || 1;
  let intervalMs = 0;
  if (marker.hits.length >= 2) {
    intervalMs = marker.hits[1]!.timeMs - marker.hits[0]!.timeMs;
  }
  const interval = intervalMs > 0 ? ` / ${formatMarkInterval(intervalMs)}` : '';
  return `${side} · ${formatMarkVolume(vol)}${interval} · ×${count}`;
}

/** Разобранный sectioned-тултип для UI. */
export interface ParsedSectionedMarkTooltip {
  /** Строки TWAP (без шапки) */
  twapLines: string[];
  /** Карточки крупных сделок */
  sizeCards: ChartSizeTooltipCard[];
}

/**
 * Разбирает текст sectioned-тултипа на TWAP-строки и карточки Size.
 */
export function parseSectionedMarkTooltip(text: string): ParsedSectionedMarkTooltip {
  const twapLines: string[] = [];
  const sizeCards: ChartSizeTooltipCard[] = [];
  let section: 'twap' | 'sizes' | null = null;
  for (const raw of text.split('\n')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed === 'TWAP') {
      section = 'twap';
      continue;
    }
    if (trimmed === 'Sizes') {
      section = 'sizes';
      continue;
    }
    if (section === 'sizes') {
      const card = parseChartSizeTooltipCardLine(trimmed);
      if (card) sizeCards.push(card);
      continue;
    }
    const asSize = parseChartSizeTooltipCardLine(trimmed);
    if (asSize && (section == null || trimmed.startsWith('SIZE '))) {
      sizeCards.push(asSize);
      continue;
    }
    if (!twapLines.includes(trimmed)) twapLines.push(trimmed);
    if (section == null) section = 'twap';
  }
  return { twapLines, sizeCards };
}

/**
 * Тултип маркера: ровно одна секция TWAP и/или одна Sizes.
 * Крупные на одном ТФ-баре не склеиваем в одну карточку — по SIZE на каждый hit
 * (на 1м две сделки → две карточки, на 15с обычно по одной).
 */
export function formatGroupedAlgoMarksTooltip(markers: readonly ReplayAlgoChartMarker[]): string {
  const twapLines: string[] = [];
  const sizeLines: string[] = [];
  for (const marker of markers) {
    if (marker.source === 'largeTrade' || marker.source === 'squeeze') {
      if (!marker.hits.length) continue;
      const side = resolveAlgoMarkerTradeSide(marker);
      const isInsertion = marker.letter === 'I';
      const isIceLetter = marker.letter === 'A' || isInsertion;
      if (isIceLetter) {
        // Один эпизод A/I → одна карточка с Σ с маркера (не сырой Size).
        const card = buildChartSizeTooltipCardFromHits(marker.hits, side);
        const iceTotal =
          marker.iceTotalVolume != null && marker.iceTotalVolume > 0
            ? marker.iceTotalVolume
            : 0;
        const iceSweep =
          marker.iceSweepVolume != null && marker.iceSweepVolume > 0
            ? marker.iceSweepVolume
            : 0;
        const fromMs = marker.hits[0]?.timeMs ?? 0;
        const toMs =
          marker.episodeToMs != null && marker.episodeToMs > 0 ? marker.episodeToMs : fromMs;
        const stopPrice =
          isInsertion && marker.price > 0 ? marker.price : 0;
        sizeLines.push(
          formatChartSizeTooltipCardLine({
            ...card,
            ...(iceTotal > 0 ? { iceTotalVolume: iceTotal } : {}),
            ...(iceSweep > 0 ? { iceSweepVolume: iceSweep } : {}),
            ...(fromMs > 0 ? { iceFromMs: fromMs, timeMs: fromMs } : {}),
            ...(toMs > 0 ? { iceToMs: toMs } : {}),
            ...(isInsertion ? { kind: 'insertion' as const } : {}),
            ...(stopPrice > 0 ? { stopPrice } : {}),
          }),
        );
        continue;
      }
      for (const hit of marker.hits) {
        const line = formatChartSizeTooltipCardLine(buildChartSizeTooltipCardFromHits([hit], side));
        sizeLines.push(line);
      }
      continue;
    }
    const line = formatTwapTooltipLine(marker);
    if (!twapLines.includes(line)) twapLines.push(line);
  }
  return buildSectionedMarkTooltip(twapLines, sizeLines);
}

/**
 * Ищет айс, связанный с карточкой Size (sell→ask, buy→bid, цена внутри диапазона).
 */
export function matchSizeTooltipIceMark(
  card: Pick<ChartSizeTooltipCard, 'side' | 'priceFrom' | 'priceTo' | 'volume' | 'timeMs'>,
  iceMarks: readonly ChartSizeTooltipIceMark[],
  priceEps = 1e-9,
): ChartSizeTooltipIceMark | null {
  if (!iceMarks.length) return null;
  const lo = Math.min(card.priceFrom, card.priceTo);
  const hi = Math.max(card.priceFrom, card.priceTo);
  if (!(hi > 0)) return null;
  const wantSide: 'bid' | 'ask' = card.side === 'sell' ? 'ask' : 'bid';
  const hitTime = card.timeMs != null && card.timeMs > 0 ? card.timeMs : 0;
  let best: ChartSizeTooltipIceMark | null = null;
  let bestVol = 0;
  let bestTimeFit = false;
  for (const ice of iceMarks) {
    if (!(ice.price > 0)) continue;
    if (ice.side != null && ice.side !== wantSide) continue;
    const sweepLo =
      ice.sweepMinPrice != null && ice.sweepMinPrice > 0 ? ice.sweepMinPrice : ice.price;
    const sweepHi =
      ice.sweepMaxPrice != null && ice.sweepMaxPrice > 0 ? ice.sweepMaxPrice : ice.price;
    const priceHit =
      (ice.price >= lo - priceEps && ice.price <= hi + priceEps) ||
      !(sweepHi < lo - priceEps || sweepLo > hi + priceEps);
    if (!priceHit) continue;
    const hasWindow =
      ice.fromMs != null && ice.fromMs > 0 && ice.toMs != null && ice.toMs > 0;
    const timeFit = !hasWindow || (hitTime > 0 && hitTime >= ice.fromMs! && hitTime <= ice.toMs!);
    // При наличии timeMs предпочитаем эпизоды, попадающие во время удара.
    if (hitTime > 0 && hasWindow && !timeFit) continue;
    const total =
      ice.volume != null && ice.volume > 0
        ? ice.volume
        : ice.sweepVolume != null && ice.sweepVolume > 0
          ? ice.sweepVolume
          : 0;
    if (timeFit && hasWindow && !bestTimeFit) {
      bestTimeFit = true;
      bestVol = total;
      best = ice;
      continue;
    }
    if (bestTimeFit && !(timeFit && hasWindow)) continue;
    if (!(total > bestVol)) continue;
    bestVol = total;
    best = ice;
  }
  return best;
}

/**
 * Обогащает Size-карточки тултипа связкой с айс (прострел / айс / Σ).
 */
export function enrichGroupedAlgoMarksTooltipWithIce(
  text: string,
  iceMarks: readonly ChartSizeTooltipIceMark[],
  priceEps = 1e-9,
): string {
  if (!text.trim() || !iceMarks.length) return text;
  const parsed = parseSectionedMarkTooltip(text);
  if (!parsed.sizeCards.length) return text;
  let changed = false;
  const sizeLines = parsed.sizeCards.map((card) => {
    if (card.iceTotalVolume != null && card.iceTotalVolume > 0) {
      return formatChartSizeTooltipCardLine(card);
    }
    const ice = matchSizeTooltipIceMark(card, iceMarks, priceEps);
    if (!ice) return formatChartSizeTooltipCardLine(card);
    const iceSweep =
      ice.sweepVolume != null && ice.sweepVolume > 0 ? ice.sweepVolume : 0;
    const iceTotal =
      ice.volume != null && ice.volume > 0
        ? ice.volume
        : iceSweep > 0
          ? iceSweep
          : 0;
    if (!(iceTotal > 0)) return formatChartSizeTooltipCardLine(card);
    const sweepLo =
      ice.sweepMinPrice != null && ice.sweepMinPrice > 0 ? ice.sweepMinPrice : 0;
    const sweepHi =
      ice.sweepMaxPrice != null && ice.sweepMaxPrice > 0 ? ice.sweepMaxPrice : 0;
    let priceFrom = card.priceFrom;
    let priceTo = card.priceTo;
    let points = card.points;
    if (sweepLo > 0 && sweepHi > 0) {
      // Направление как у Size: sell max→min, buy min→max.
      priceFrom = card.side === 'sell' ? sweepHi : sweepLo;
      priceTo = card.side === 'sell' ? sweepLo : sweepHi;
      points = priceTo - priceFrom;
    }
    changed = true;
    return formatChartSizeTooltipCardLine({
      ...card,
      priceFrom,
      priceTo,
      points,
      iceTotalVolume: iceTotal,
      ...(iceSweep > 0 ? { iceSweepVolume: iceSweep } : {}),
    });
  });
  if (!changed) return text;
  return buildSectionedMarkTooltip(parsed.twapLines, sizeLines);
}

/**
 * Собирает текст тултипа с одной шапкой TWAP и одной Sizes.
 */
export function buildSectionedMarkTooltip(twapLines: readonly string[], sizeLines: readonly string[]): string {
  const parts: string[] = [];
  if (twapLines.length > 0) {
    parts.push('TWAP');
    for (const line of twapLines) {
      parts.push(`  ${line.replace(/^\s+/, '')}`);
    }
  }
  if (sizeLines.length > 0) {
    parts.push('Sizes');
    for (const line of sizeLines) {
      parts.push(`  ${line.replace(/^\s+/, '')}`);
    }
  }
  return parts.join('\n');
}

/**
 * Склеивает несколько sectioned-тултипов без дубля шапок TWAP/Sizes.
 */
export function mergeSectionedMarkTooltips(texts: readonly string[]): string {
  const twapLines: string[] = [];
  const sizeLines: string[] = [];
  let section: 'twap' | 'sizes' | null = null;
  for (const text of texts) {
    for (const raw of text.split('\n')) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (trimmed === 'TWAP') {
        section = 'twap';
        continue;
      }
      if (trimmed === 'Sizes') {
        section = 'sizes';
        continue;
      }
      if (section === 'sizes') {
        if (!sizeLines.includes(trimmed)) sizeLines.push(trimmed);
        continue;
      }
      /** TWAP или legacy-строка без секции. */
      if (!twapLines.includes(trimmed)) twapLines.push(trimmed);
      if (section == null) section = 'twap';
    }
  }
  return buildSectionedMarkTooltip(twapLines, sizeLines);
}

/**
 * Тултип одного маркера (совместимость).
 */
export function formatAlgoMarkTooltip(marker: ReplayAlgoChartMarker): string {
  return formatGroupedAlgoMarksTooltip([marker]);
}

/** Формат PnL для тултипа маркера сделки. */
function formatTradeMarkPnl(value: number): string {
  const formatted = value.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return value > 0 ? `+${formatted}` : formatted;
}

/**
 * Тултип сделок на одном баре (одна стрелка).
 */
export function formatTradeMarkTooltip(trades: readonly ChartInstrumentTrade[]): string {
  if (!trades.length) return '';
  const buyCount = trades.filter((trade) => trade.side === 'buy').length;
  const sellCount = trades.length - buyCount;
  let header: string;
  if (buyCount > 0 && sellCount > 0) header = `Смешанные (${trades.length})`;
  else if (buyCount > 1) header = `BUY ×${buyCount}`;
  else if (sellCount > 1) header = `SELL ×${sellCount}`;
  else header = buyCount > 0 ? 'BUY' : 'SELL';
  const lines = trades.map((trade) => {
    const side = trade.side === 'buy' ? 'B' : 'S';
    const timeLabel = formatChartTradeTimeLabel(trade.time);
    const symbolPart = trade.symbol ? `${trade.symbol}  ` : '';
    const pnlPart = trade.pnl != null && Number.isFinite(trade.pnl) ? `  PnL: ${formatTradeMarkPnl(trade.pnl)}` : '';
    return `${side}  ${symbolPart}${trade.price} × ${trade.qty}  ${timeLabel}${pnlPart}`;
  });
  return [header, ...lines].join('\n');
}

/**
 * Mark с полем direction для позиции (транспорт CL копирует его в markDirection).
 * В layout CL: 1 / "down" → под low, иначе над high.
 */
export type ChartBarMark = Mark & {
  /**
   * Позиция бара: транспорт делает `markDirection = direction`, затем direction ← код цвета.
   * Для лонгов — 1 (down). Число надёжнее строки: custom color иначе даёт layout "up".
   */
  direction?: 'up' | 'down' | number;
  /** TWAP-точка неактивной серии (полупрозрачная) */
  inactive?: boolean;
};

/**
 * Конвертирует маркеры реплея в Mark[] для TradingView getMarks.
 * TWAP и Size на одном баре — два mark: точка и буква.
 * Буква идёт после точки, TV ставит её дальше от свечи (поверх TWAP).
 * Лонги (belowBar) → direction 1 (под свечой), шорты — 0 (сверху).
 */
export function replayAlgoMarkersToChartMarks(markers: readonly ReplayAlgoChartMarker[]): ChartBarMark[] {
  const filtered = markers.filter((m) => m.time > 0 && (m.letter === 'L' || m.letter === 'S'));
  const groups = new Map<string, ReplayAlgoChartMarker[]>();
  for (const marker of filtered) {
    const kind = marker.source === 'largeTrade' ? 'size' : 'algo';
    const key = `${marker.time}|${marker.letter}|${kind}`;
    const list = groups.get(key);
    if (list) list.push(marker);
    else groups.set(key, [marker]);
  }

  const marks = [...groups.values()].map((group) => {
    const primary = group.find((m) => m.source !== 'largeTrade') ?? group[0]!;
    const sizeOnly = group.every((m) => m.source === 'largeTrade');
    /** TWAP (algo) — точка; крупные сделки (sizes) — L/S как раньше. */
    const useDot = !sizeOnly;
    const border = primary.textColor;
    const twapActive = group.some((m) => m.source !== 'largeTrade' && m.active !== false);
    const inactive = useDot && !twapActive;
    /**
     * У sizes/точек заливка в SVG; TV-background прозрачный,
     * иначе круг библиотеки перекрывает полупрозрачность.
     */
    const background = sizeOnly || useDot ? 'rgba(0,0,0,0)' : primary.fillColor;
    return {
      id: `${sizeOnly ? 'size' : 'twap'}-${primary.time}-${primary.letter}`,
      time: primary.time,
      color: {
        border: sizeOnly || useDot ? 'rgba(0,0,0,0)' : border,
        background,
      },
      text: formatGroupedAlgoMarksTooltip(group),
      label: useDot ? '' : primary.letter,
      labelFontColor: primary.textColor,
      minSize: useDot ? 10 : 18,
      /** Без кольца в покое; на hover TV рисует обводку (cursor pointer у источника marks). */
      borderWidth: 0,
      hoveredBorderWidth: useDot ? 2 : 4,
      /**
       * CL transport: `markDirection = t.direction`, затем direction ← код цвета.
       * 1 = down (под баром), 0 = up. Без direction оба сверху (layout default).
       */
      direction: primary.position === 'belowBar' ? 1 : 0,
      inactive: inactive || undefined,
      imageUrl: useDot
        ? buildSideDotMarkSvg(
            primary.textColor,
            inactive ? TWAP_INACTIVE_DOT_OPACITY : 1,
          )
        : buildAlgoLetterMarkSvg({
            letter: primary.letter,
            fillColor: primary.fillColor,
            textColor: primary.textColor,
          }),
      showLabelWhenImageLoaded: false,
    } satisfies ChartBarMark;
  });
  /**
   * На одном баре TV кладёт более поздний mark дальше от свечи.
   * Крупные сделки — после точек TWAP, чтобы буква была поверх точки.
   */
  return marks.sort((a, b) => {
    if (a.time !== b.time) return a.time - b.time;
    const aSize = String(a.label ?? '') ? 1 : 0;
    const bSize = String(b.label ?? '') ? 1 : 0;
    return aSize - bSize;
  });
}

/**
 * Темнее / светлее hex-цвета для заливки и текста маркера FK.
 */
function shadeHexColor(hex: string, factor: number): string {
  const raw = hex.trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) {
    return hex;
  }
  const channel = (start: number) => {
    const value = Number.parseInt(raw.slice(start, start + 2), 16);
    const next = Math.min(255, Math.max(0, Math.round(value * factor)));
    return next.toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

/**
 * Конвертирует ложные пробои наклонок в Mark[] для getMarks.
 * Цвет маркера = цвет наклонки; сопротивление — над баром, поддержка — под.
 * label R/B — не пересекаются с L/S (TWAP) и T (сделки).
 */
export function trendlineFakeoutsToChartMarks(fakeouts: readonly TrendlineFakeoutChartMarker[]): ChartBarMark[] {
  return fakeouts
    .filter((item) => item.time > 0 && (item.kind === 'high' || item.kind === 'low'))
    .map((item) => {
      const isHigh = item.kind === 'high';
      const base = item.lineColor?.trim() || (isHigh ? readCssVar('--tmp-c084fc', '#c084fc') : readCssVar('--tmp-facc15', '#facc15'));
      const fillColor = shadeHexColor(base, 0.45);
      const textColor = base;
      const sideLabel = isHigh ? 'сопротивления' : 'поддержки';
      return {
        id: item.id,
        time: item.time,
        color: { border: textColor, background: fillColor },
        text: `Ложный пробой ${sideLabel}\n${item.trendlineId}`,
        /** R = resistance FK, B = bounce/support FK */
        label: isHigh ? 'R' : 'B',
        labelFontColor: textColor,
        minSize: 18,
        borderWidth: 0,
        hoveredBorderWidth: 4,
        direction: isHigh ? 0 : 1,
        imageUrl: buildFakeoutMarkSvg({ fillColor, textColor }),
        showLabelWhenImageLoaded: false,
      } satisfies ChartBarMark;
    });
}

/**
 * Отпечаток набора FK-маркеров.
 */
export function fingerprintTrendlineFakeouts(fakeouts: readonly TrendlineFakeoutChartMarker[] | undefined): string {
  if (!fakeouts?.length) return '';
  return fakeouts.map((item) => `${item.chartTicker ?? ''}:${item.id}:${item.time}:${item.kind}:${item.lineColor ?? ''}`).join('|');
}

/**
 * Конвертирует сделки в bar marks — одна SVG-стрелка на бар ТФ (как L/S у TWAP).
 * Buy под баром, sell над баром; смешанный бар — сторона с большим числом сделок.
 */
export function instrumentTradesToChartMarks(trades: readonly ChartInstrumentTrade[], resolution = '1'): ChartBarMark[] {
  const byBar = new Map<number, ChartInstrumentTrade[]>();
  for (const trade of trades) {
    if (!(trade.time > 0) || !(trade.price > 0)) continue;
    const barTime = snapTradeTimeToResolution(trade.time, resolution);
    const list = byBar.get(barTime);
    if (list) list.push(trade);
    else byBar.set(barTime, [trade]);
  }

  const marks: ChartBarMark[] = [];
  for (const [barTime, group] of byBar) {
    const buyCount = group.filter((trade) => trade.side === 'buy').length;
    const sellCount = group.length - buyCount;
    const side: 'buy' | 'sell' = sellCount > buyCount ? 'sell' : 'buy';
    const color = side === 'buy' ? TRADE_MARKER_BUY : TRADE_MARKER_SELL;
    marks.push({
      id: `trade-${barTime}`,
      time: barTime,
      /** Круг TV полностью прозрачный; видна только SVG-стрелка. */
      color: { border: 'rgba(0,0,0,0)', background: 'rgba(0,0,0,0)' },
      text: formatTradeMarkTooltip(group),
      /** Один ключ на бар — getChartBarMarksForRange не размножит B+S. */
      label: 'T',
      labelFontColor: 'rgba(0,0,0,0)',
      minSize: 22,
      borderWidth: 0,
      hoveredBorderWidth: 0,
      direction: side === 'buy' ? 1 : 0,
      imageUrl: buildTradeArrowMarkSvg(side, color),
      showLabelWhenImageLoaded: false,
    });
  }
  return marks.sort((a, b) => a.time - b.time);
}

/**
 * Сохраняет bar marks слоя для тикера.
 */
export function setChartBarMarksLayer(ticker: string, layer: ChartBarMarksLayer, marks: readonly ChartBarMark[]): void {
  const key = normalizeChartMarksTicker(ticker);
  if (!key) return;
  let layers = marksByTickerLayer.get(key);
  if (!layers) {
    layers = new Map();
    marksByTickerLayer.set(key, layers);
  }
  if (!marks.length) {
    layers.delete(layer);
    if (layers.size === 0) marksByTickerLayer.delete(key);
    return;
  }
  layers.set(layer, [...marks]);
}

/**
 * Очищает один слой marks тикера.
 */
export function clearChartBarMarksLayer(ticker: string, layer: ChartBarMarksLayer): void {
  setChartBarMarksLayer(ticker, layer, []);
}

/**
 * Есть ли хоть один слой marks у тикера.
 */
export function hasChartBarMarks(ticker: string): boolean {
  const key = normalizeChartMarksTicker(ticker);
  const layers = marksByTickerLayer.get(key);
  if (!layers) return false;
  for (const marks of layers.values()) {
    if (marks.length > 0) return true;
  }
  return false;
}

/**
 * Как синхронизировать TV после изменения слоя bar marks.
 * При опустошении слоя одного refreshMarks недостаточно — нужен clearMarks.
 */
export type ChartBarMarksSyncAction = 'refresh' | 'clear' | 'clearAndRefresh';

/**
 * Выбирает clearMarks / refreshMarks после обновления реестра.
 * @param layerHasMarks — остались ли marks в изменённом слое
 * @param cellTickers — тикеры ячеек для проверки других слоёв
 */
export function resolveChartBarMarksSyncAction(layerHasMarks: boolean, cellTickers: readonly string[]): ChartBarMarksSyncAction {
  if (layerHasMarks) return 'refresh';
  return cellTickers.some((cellTicker) => hasChartBarMarks(cellTicker)) ? 'clearAndRefresh' : 'clear';
}

/**
 * Id marks указанных слоёв: `TICKER:id` (multi-chart без коллизий).
 */
export function collectChartBarMarkIds(
  tickers: readonly string[],
  layers: readonly ChartBarMarksLayer[],
): Set<string> {
  const out = new Set<string>();
  for (const ticker of tickers) {
    const key = normalizeChartMarksTicker(ticker);
    if (!key) continue;
    const layerMap = marksByTickerLayer.get(key);
    if (!layerMap) continue;
    for (const layer of layers) {
      const marks = layerMap.get(layer);
      if (!marks?.length) continue;
      for (const mark of marks) {
        out.add(`${key}:${String(mark.id)}`);
      }
    }
  }
  return out;
}

/**
 * Инкрементальный синк TV: clear только при удалениях id.
 * refreshMarks не снимает исчезнувшие bar marks — без clear они залипают (quick-hide).
 * Append / update без удалений — только refresh (без полного blank+rebuild).
 */
export function resolveChartBarMarksIncrementalSyncAction(
  previousIds: ReadonlySet<string>,
  nextIds: ReadonlySet<string>,
  cellTickers: readonly string[],
): ChartBarMarksSyncAction {
  if (nextIds.size === 0) {
    return cellTickers.some((cellTicker) => hasChartBarMarks(cellTicker))
      ? 'clearAndRefresh'
      : 'clear';
  }
  for (const id of previousIds) {
    if (!nextIds.has(id)) return 'clearAndRefresh';
  }
  return 'refresh';
}

/** Минимум API графика для sync bar marks. */
export interface ChartBarMarksSyncTarget {
  clearMarks: (mode?: ClearMarksMode) => void;
  refreshMarks: () => void;
}

/**
 * Применяет clearMarks / refreshMarks по выбранному действию.
 */
export function applyChartBarMarksSyncAction(
  chart: ChartBarMarksSyncTarget,
  action: ChartBarMarksSyncAction,
): void {
  try {
    if (action === 'clear') {
      chart.clearMarks(ClearMarksMode.BarMarks);
      return;
    }
    if (action === 'clearAndRefresh') {
      chart.clearMarks(ClearMarksMode.BarMarks);
      chart.refreshMarks();
      return;
    }
    chart.refreshMarks();
  } catch {
    // ignore
  }
}

/**
 * Сохраняет bar marks слоя algo (совместимость с TWAP / прежним API).
 */
export function setChartBarMarks(ticker: string, marks: readonly ChartBarMark[]): void {
  setChartBarMarksLayer(ticker, 'algo', marks);
}

/**
 * Очищает все слои bar marks тикера.
 */
export function clearChartBarMarks(ticker: string): void {
  const key = normalizeChartMarksTicker(ticker);
  if (!key) return;
  marksByTickerLayer.delete(key);
}

/**
 * Текст тултипа mark по id (для onMarkClick).
 */
export function getChartBarMarkTooltip(markId: string | number): string | undefined {
  return tooltipsByMarkId.get(String(markId));
}

/**
 * Ключ склейки marks на одном баре.
 * Буквенные L/S/B/… — как есть; пустой label (TWAP-точки) — `·L`/`·S` по direction,
 * чтобы клипы на свече схлопывались, но не смешивались с крупными сделками L/S.
 */
export function resolveChartBarMarkAggregateLabel(mark: ChartBarMark): string {
  const raw = String(mark.label ?? '')
    .slice(0, 1)
    .toUpperCase();
  if (raw) return raw;
  if (mark.direction === 1 || mark.direction === 'down') return '·L';
  if (mark.direction === 0 || mark.direction === 'up') return '·S';
  return '·';
}

/**
 * Marks для видимого диапазона и ТФ графика.
 * Время снапится к бару resolution (требование TV: time должен совпасть со свечой).
 * На одном баре — не больше одного mark на сторону (L/S/B/S / TWAP-точка).
 * text отдаём пустым в TV (иначе тултип на hover); полный текст — в getChartBarMarkTooltip.
 */
export function getChartBarMarksForRange(ticker: string, fromSec: number, toSec: number, resolution: string): Mark[] {
  const key = normalizeChartMarksTicker(ticker);
  const layers = marksByTickerLayer.get(key);
  if (!layers?.size) return [];

  const all: ChartBarMark[] = [];
  for (const layer of CHART_BAR_MARKS_LAYER_ORDER) {
    const marks = layers.get(layer);
    if (!marks) continue;
    for (const mark of marks) all.push(mark);
  }
  if (!all.length) return [];

  const byBar = new Map<string, ChartBarMark>();
  for (const mark of all) {
    const barMark = mark as ChartBarMark;
    const barTime = snapTradeTimeToResolution(barMark.time, resolution);
    if (barTime < fromSec || barTime > toSec) continue;
    const label = resolveChartBarMarkAggregateLabel(barMark);
    const mapKey = `${barTime}:${label}`;
    const existing = byBar.get(mapKey);
    if (!existing) {
      byBar.set(mapKey, {
        ...barMark,
        id: `${barMark.id}-${barTime}`,
        time: barTime,
        direction: barMark.direction,
      });
      continue;
    }
    /** Склеиваем тултипы на одном баре ТФ без дубля шапок TWAP/Sizes. */
    const mergedInactive = Boolean(existing.inactive) && Boolean(barMark.inactive);
    const preferIncomingVisual = Boolean(existing.inactive) && !barMark.inactive;
    byBar.set(mapKey, {
      ...existing,
      text: mergeSectionedMarkTooltips([String(existing.text ?? ''), String(barMark.text ?? '')]),
      direction: existing.direction ?? barMark.direction,
      inactive: mergedInactive || undefined,
      imageUrl: preferIncomingVisual
        ? (barMark.imageUrl ?? existing.imageUrl)
        : (existing.imageUrl ?? barMark.imageUrl),
    });
  }

  return [...byBar.values()]
    .sort((a, b) => a.time - b.time)
    .map((mark) => {
      const tip = mergeSectionedMarkTooltips([String(mark.text ?? '').trim()]).trim();
      if (tip) {
        tooltipsByMarkId.set(String(mark.id), tip);
      }
      return { ...mark, text: '', direction: mark.direction };
    });
}
