// @ts-nocheck
import type { TWChartTrendlineOverlay } from '../../types';
import type { AlorServerIceLevel } from '../../../../api/private-ws/alor-moex.ws-client';
import { TW_CHART_THEME_COLORS, withAlpha } from '../../../tw-chart-theme';
import { resolveChartIceBareSymbol, usesStockNotionalRUB } from '../chart-ice-constants/chart-ice-constants';
import { stockLotSize } from '../../../../pages/ScalpingMoexTwaps/stock-lotsizes';
import {
  DEFAULT_CHART_ICE_ZONE_POINTS,
  isChartIceSettingActive,
  resolveChartIceZonePoints,
  type ChartIceSetting,
} from '../chart-ice-settings/chart-ice-settings';

import { readCssVar } from '../../../../lib/css-color';
export { resolveChartIceZonePoints };

/** Bid ice — зелёный как крупные sizes / `--success`. */
export const CHART_ICE_BID_COLOR = TW_CHART_THEME_COLORS.success;

/** Ask ice — красный как крупные sizes / `--destructive`. */
export const CHART_ICE_ASK_COLOR = TW_CHART_THEME_COLORS.destructive;

/**
 * Высота полупрозрачной зоны ice в пунктах инструмента (шаги minstep).
 * Ask — полоса под линией; bid — над линией.
 * В цене: N × minstep (SI minstep = 1, CNY-12.26 — из API).
 */
export const CHART_ICE_ZONE_POINTS = DEFAULT_CHART_ICE_ZONE_POINTS;

/** TV rectangle.transparency (0–100; выше = прозрачнее). */
export const CHART_ICE_ZONE_TRANSPARENCY = 72;

/** Alpha заливки зоны для LWC canvas. */
export const CHART_ICE_ZONE_FILL_ALPHA = 0.22;

/** Фон ячейки размера — как фон графика (1–2× порога). */
export const CHART_ICE_LABEL_BACKGROUND_COLOR = TW_CHART_THEME_COLORS.background;

/** Фон ячейки: ≥2× порога (фиолетовый). */
export const CHART_ICE_LABEL_BG_PURPLE = readCssVar('--tmp-7c3aed', '#7c3aed');

/** Текст в ячейке размера. */
export const CHART_ICE_LABEL_TEXT_COLOR = '#ffffff';

/** Размер шрифта ячейки ice (TV text / LWC canvas). */
export const CHART_ICE_LABEL_FONT_SIZE = 9;

/**
 * Цвет линии и ячейки ice по стороне стакана.
 */
export function resolveChartIceSideColor(side: 'bid' | 'ask'): string {
  return side === 'ask' ? CHART_ICE_ASK_COLOR : CHART_ICE_BID_COLOR;
}

/**
 * Шаг пункта: положительный minstep с API, иначе 1 (как у SI).
 */
export function resolveChartIcePointSize(pointSize: number | null | undefined): number {
  return pointSize != null && pointSize > 0 && Number.isFinite(pointSize) ? pointSize : 1;
}

/**
 * Сдвиг зоны в цене: пункты × размер пункта (minstep).
 */
export function resolveChartIceZonePriceDelta(
  points: number = CHART_ICE_ZONE_POINTS,
  pointSize: number = 1,
): number {
  return points * resolveChartIcePointSize(pointSize);
}

/**
 * Вторая цена полосы зоны: ask ниже линии, bid выше.
 * `pointSize` — minstep инструмента (1 пункт SI = 1, у CNY — шаг с API).
 */
export function resolveChartIceZoneEndPrice(
  price: number,
  side: 'bid' | 'ask',
  points: number = CHART_ICE_ZONE_POINTS,
  pointSize: number = 1,
): number {
  const delta = resolveChartIceZonePriceDelta(points, pointSize);
  return side === 'ask' ? price - delta : price + delta;
}

/**
 * Цвет заливки зоны (rgba) для LWC / CSS.
 */
export function resolveChartIceZoneFillColor(side: 'bid' | 'ask'): string {
  return withAlpha(resolveChartIceSideColor(side), CHART_ICE_ZONE_FILL_ALPHA);
}

/**
 * Фон ячейки размера по кратности порога:
 * 1–2 объёма (&lt; 2× minVolume) — фон графика; 2 и более (≥ 2×) — фиолетовый.
 */
export function resolveChartIceLabelBackgroundColor(volume: number, minVolume: number): string {
  if (!(volume > 0) || !(minVolume > 0)) {
    return CHART_ICE_LABEL_BACKGROUND_COLOR;
  }
  if (volume >= minVolume * 2) {
    return CHART_ICE_LABEL_BG_PURPLE;
  }
  return CHART_ICE_LABEL_BACKGROUND_COLOR;
}

/** @deprecated единый sky; используйте {@link resolveChartIceSideColor}. */
export const CHART_ICE_LINE_COLOR = readCssVar('--tmp-38bdf8', '#38bdf8');

/**
 * Мин. длина отрезка в барах текущего ТФ.
 * TV снапит точки к барам — при span &lt; 1 свечи trend_line схлопывается (текст остаётся).
 */
export const CHART_ICE_MIN_SPAN_BARS = 1;

/**
 * Запас вправо для живого ice (бары ТФ) — «чуть правее» текущего бара, без бесконечного extendRight.
 */
export const CHART_ICE_ACTIVE_PAD_BARS = 3;

/** @deprecated используйте CHART_ICE_MIN_SPAN_BARS * barSec; оставлено для тестов на 1m. */
export const CHART_ICE_MIN_SPAN_SEC = 60;

/** @deprecated используйте CHART_ICE_ACTIVE_PAD_BARS * barSec; оставлено для тестов на 1m. */
export const CHART_ICE_ACTIVE_PAD_SEC = 180;

/** Дефолтный ТФ (сек), если resolution ещё не готов. */
export const CHART_ICE_DEFAULT_BAR_SEC = 60;

/**
 * Нормализует длительность бара.
 * Субсекундные ТФ (0.5с) оставляем как есть; иначе ≥1с, сверху — час (ice на дневках редки).
 */
export function normalizeChartIceBarSec(barSec: number): number {
  if (!(barSec > 0) || !Number.isFinite(barSec)) {
    return CHART_ICE_DEFAULT_BAR_SEC;
  }
  if (barSec < 1) {
    return barSec;
  }
  return Math.min(Math.max(Math.floor(barSec), 1), 3_600);
}

/**
 * Возраст ice для подписи.
 */
export function formatChartIceAge(appearedAtMs: number, nowMs: number = Date.now()): string {
  if (!(appearedAtMs > 0) || !(nowMs >= appearedAtMs)) return '';
  const sec = Math.floor((nowMs - appearedAtMs) / 1000);
  if (sec < 60) return `${sec}с`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}м`;
  return `${Math.floor(min / 60)}ч`;
}

/**
 * Конец отрезка ice: сейчас (живой) или finishedAt (умер).
 */
export function resolveChartIceEndMs(item: AlorServerIceLevel, nowMs: number): number {
  if (item.active) {
    return nowMs;
  }
  const finished = item.finishedAtMs;
  if (typeof finished === 'number' && finished > 0) {
    return finished;
  }
  if (item.updatedAtMs > 0) {
    return item.updatedAtMs;
  }
  return nowMs;
}

/**
 * Unix-sec конца trend_line.
 * Живой — now, выровненный по бару ТФ, + pad вправо; мёртвый — finished; всегда ≥ start+minSpan.
 */
export function resolveChartIceTrendlineEndSec(params: {
  /** Старт, sec */
  startSec: number;
  /** Конец события, ms */
  endMs: number;
  /** Ещё не проели */
  active: boolean;
  /** Длительность бара текущего ТФ, сек */
  barSec?: number;
}): number {
  const barSec = normalizeChartIceBarSec(params.barSec ?? CHART_ICE_DEFAULT_BAR_SEC);
  const { startSec, endMs, active } = params;
  const endSec = Math.floor(endMs / 1000);
  const minEnd = startSec + barSec * CHART_ICE_MIN_SPAN_BARS;
  if (!active) {
    return Math.max(minEnd, endSec);
  }
  /** Стабильный бар ТФ — иначе тик чаще бара пересоздаёт все линии. */
  const nowAlignedSec = Math.floor(endSec / barSec) * barSec;
  return Math.max(minEnd, nowAlignedSec + barSec * CHART_ICE_ACTIVE_PAD_BARS);
}

/** Бар high/low для проверки касания цены ice. */
export interface ChartIceTouchBar {
  /** Open time, unix sec */
  time: number;
  /** High (включая wick) */
  high: number;
  /** Low (включая wick) */
  low: number;
}

/** Эпизод ice с границами на графике (для склейки). */
export interface ChartIceEpisodeSpan {
  /** Сторона стакана */
  side: 'bid' | 'ask';
  /** Цена уровня */
  price: number;
  /** Появление, ms */
  appearedAtMs: number;
  /** Старт линии, sec */
  startSec: number;
  /** Конец линии на графике, sec */
  endSec: number;
  /**
   * Фактический конец события без pad, sec.
   * Gap для склейки считается отсюда — pad живого ice не расширяет «дыру».
   */
  eventEndSec: number;
  /** Объём на появление (лоты) */
  volume: number;
  /** Ещё жив */
  active: boolean;
  /** Конец события, ms */
  endMs: number;
}

/** Группа эпизодов одной цены без касания свечами между ними. */
export interface ChartIceUntouchedGroup {
  /** Сторона */
  side: 'bid' | 'ask';
  /** Цена */
  price: number;
  /** Старт первой плотности, sec */
  startSec: number;
  /** Конец последней плотности на графике, sec */
  endSec: number;
  /** Появление первой, ms */
  appearedAtMs: number;
  /** Появление последней, ms */
  lastAppearedAtMs: number;
  /** Объёмы эпизодов в группе (порядок по времени) */
  volumes: number[];
  /** Есть ли ещё живой эпизод в группе */
  active: boolean;
  /** Конец последнего события, ms */
  endMs: number;
}

/**
 * Ключ цены ice для группировки (как у dens).
 */
export function normalizeChartIcePriceKey(price: number): number {
  if (!Number.isFinite(price)) return NaN;
  return Math.round(price * 1e8) / 1e8;
}

/** Мин. пробой за уровень ice, чтобы разорвать группу (1 пункт). */
export const CHART_ICE_GROUP_BREAK_TICK = 1;

/**
 * Свеча касается цены ice (включая равенство wick == price).
 * Касание без пробоя группу не рвёт — см. {@link candleBreaksIceLevel}.
 */
export function candleTouchesIcePrice(
  bar: Pick<ChartIceTouchBar, 'high' | 'low'>,
  price: number,
): boolean {
  if (!Number.isFinite(bar.high) || !Number.isFinite(bar.low) || !Number.isFinite(price)) {
    return false;
  }
  return bar.low <= price && bar.high >= price;
}

/**
 * Свеча пробила уровень ice хотя бы на `tickSize` пунктов.
 * — bid: low ≤ price − tick (ушли ниже);
 * — ask: high ≥ price + tick (ушли выше).
 * Касание ровно price — не пробой.
 */
export function candleBreaksIceLevel(
  bar: Pick<ChartIceTouchBar, 'high' | 'low'>,
  price: number,
  side: 'bid' | 'ask',
  tickSize: number = CHART_ICE_GROUP_BREAK_TICK,
): boolean {
  if (!Number.isFinite(bar.high) || !Number.isFinite(bar.low) || !Number.isFinite(price)) {
    return false;
  }
  const tick = tickSize > 0 && Number.isFinite(tickSize) ? tickSize : CHART_ICE_GROUP_BREAK_TICK;
  if (side === 'bid') {
    return bar.low <= price - tick;
  }
  return bar.high >= price + tick;
}

/**
 * Есть ли в зазоре между эпизодами свеча с пробоем уровня (≥1 пункт).
 * Учитываются бары, пересекающие (fromSec, toSec) по времени — не только open внутри.
 */
export function iceGapHasCandleBreak(
  bars: readonly ChartIceTouchBar[],
  fromSec: number,
  toSec: number,
  price: number,
  side: 'bid' | 'ask',
  barSec: number = CHART_ICE_DEFAULT_BAR_SEC,
  tickSize: number = CHART_ICE_GROUP_BREAK_TICK,
): boolean {
  if (!(toSec > fromSec) || !bars.length) {
    return false;
  }
  const duration = normalizeChartIceBarSec(barSec);
  for (const bar of bars) {
    if (!Number.isFinite(bar.time)) continue;
    /** Бар пересекает открытый интервал (fromSec, toSec). */
    if (!(bar.time < toSec && bar.time + duration > fromSec)) continue;
    if (candleBreaksIceLevel(bar, price, side, tickSize)) {
      return true;
    }
  }
  return false;
}

/**
 * @deprecated используйте {@link iceGapHasCandleBreak}.
 */
export function iceGapHasCandleTouch(
  bars: readonly ChartIceTouchBar[],
  fromSec: number,
  toSec: number,
  price: number,
): boolean {
  return iceGapHasCandleBreak(bars, fromSec, toSec, price, 'ask');
}

/**
 * Компактный объём для ice-лейбла (1.2K / 3M).
 */
function formatChartIceVolumeCompact(volume: number): string {
  const abs = Math.round(Math.abs(volume));
  if (!(abs > 0)) return '';
  if (abs >= 1_000_000) {
    const n = abs / 1_000_000;
    const text = n >= 10 ? n.toFixed(0) : n.toFixed(1);
    return `${text.replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000) {
    const n = abs / 1_000;
    const text = n >= 10 ? n.toFixed(0) : n.toFixed(1);
    return `${text.replace(/\.0$/, '')}K`;
  }
  return String(abs);
}

/**
 * Подпись группы: один объём или min-max (`1050-1055` / `1.1K-1.2K`).
 */
export function formatChartIceGroupVolumeLabel(
  volumes: readonly number[],
  format: 'exact' | 'compact' = 'exact',
): string {
  const rounded = volumes
    .map((volume) => Math.round(volume))
    .filter((volume) => Number.isFinite(volume) && volume > 0);
  if (!rounded.length) return '';
  let min = rounded[0]!;
  let max = rounded[0]!;
  for (let i = 1; i < rounded.length; i += 1) {
    const value = rounded[i]!;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (format === 'compact') {
    const minLabel = formatChartIceVolumeCompact(min);
    const maxLabel = formatChartIceVolumeCompact(max);
    return min === max ? minLabel : `${minLabel}-${maxLabel}`;
  }
  return min === max ? String(min) : `${min}-${max}`;
}

/**
 * Часы:минуты:секунды локального времени для тултипа плотности.
 */
export function formatChartIceClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Текст pinned-тултипа: цена, начало/конец, объём (одна плотность или группа).
 */
export function formatChartIceClickTooltip(
  group: {
    /** Сторона стакана */
    side: 'bid' | 'ask';
    /** Цена */
    price: number;
    /** Появление первой, ms */
    appearedAtMs: number;
    /** Конец последней, ms */
    endMs: number;
    /** Объёмы эпизодов */
    volumes: readonly number[];
    /** Есть ли живой эпизод */
    active: boolean;
  },
  /** Опциональный бейдж биржи (crypto density). */
  venueBadge?: string,
): string {
  const side = group.side === 'ask' ? 'ASK' : 'BID';
  const live = group.active ? ' · live' : '';
  const venue = venueBadge?.trim() ? ` · ${venueBadge.trim()}` : '';
  const start = formatChartIceClock(group.appearedAtMs);
  const end = formatChartIceClock(group.endMs);
  const timeLine =
    group.endMs !== group.appearedAtMs && Number.isFinite(group.endMs) && group.endMs > 0
      ? `${start} → ${end}`
      : start;
  const volumeLabel = formatChartIceGroupVolumeLabel(group.volumes);
  const lines = [`Плотность · ${side}${live}${venue}`, `Цена ${group.price}`, `Время ${timeLine}`];
  if (volumeLabel) {
    lines.push(`Объём ${volumeLabel}`);
  }
  return lines.join('\n');
}

/**
 * Можно ли склеить два соседних эпизода одной цены в одну группу.
 * Касание уровня ок; пробой ≥1 пункта — разрыв.
 * Реальный зазор после конца левого (appearedAt > endMs) — не склеиваем:
 * «проели» и новый ice по той же цене → две линии (snap бара не маскирует паузу).
 * Без bars — нет (нельзя подтвердить отсутствие пробоя).
 */
export function canMergeIceEpisodes(
  left: ChartIceEpisodeSpan,
  right: ChartIceEpisodeSpan,
  bars: readonly ChartIceTouchBar[] | null | undefined,
  barSec: number = CHART_ICE_DEFAULT_BAR_SEC,
  tickSize: number = CHART_ICE_GROUP_BREAK_TICK,
): boolean {
  if (!bars?.length) {
    return false;
  }
  /** Пауза без ice по event-time — новый эпизод, не продление группы. */
  if (right.appearedAtMs > left.endMs) {
    return false;
  }
  const fromSec = left.eventEndSec;
  const toSec = right.startSec;
  if (!(toSec > fromSec)) {
    /** Нет зазора по барам и нет паузы по ms — непрерывное присутствие. */
    return true;
  }
  return !iceGapHasCandleBreak(bars, fromSec, toSec, left.price, left.side, barSec, tickSize);
}

/**
 * Группы одной цены/стороны: склейка перекрывающихся эпизодов, пока нет пробоя ≥1 пункта.
 * Finished → новый ice после паузы — отдельные группы.
 * Без bars каждый эпизод — отдельная группа.
 */
export function findIceUntouchedGroups(params: {
  /** Эпизоды с границами */
  episodes: readonly ChartIceEpisodeSpan[];
  /** OHLC бары текущего ТФ (для склейки) */
  bars?: readonly ChartIceTouchBar[] | null;
  /** Длительность бара ТФ, сек */
  barSec?: number;
  /** Мин. пробой в пунктах (дефолт 1) */
  tickSize?: number;
}): ChartIceUntouchedGroup[] {
  const {
    episodes,
    bars,
    barSec = CHART_ICE_DEFAULT_BAR_SEC,
    tickSize = CHART_ICE_GROUP_BREAK_TICK,
  } = params;
  if (!episodes.length) {
    return [];
  }

  const byKey = new Map<string, ChartIceEpisodeSpan[]>();
  for (const episode of episodes) {
    const priceKey = normalizeChartIcePriceKey(episode.price);
    if (!Number.isFinite(priceKey)) continue;
    const key = `${episode.side}:${priceKey}`;
    const list = byKey.get(key);
    if (list) {
      list.push(episode);
    } else {
      byKey.set(key, [episode]);
    }
  }

  const resolvedBarSec = normalizeChartIceBarSec(barSec);
  const groups: ChartIceUntouchedGroup[] = [];
  for (const list of byKey.values()) {
    list.sort((a, b) => a.appearedAtMs - b.appearedAtMs || a.startSec - b.startSec);
    let chain: ChartIceEpisodeSpan[] = [list[0]!];
    for (let i = 1; i < list.length; i += 1) {
      const next = list[i]!;
      const prev = chain[chain.length - 1]!;
      if (canMergeIceEpisodes(prev, next, bars, resolvedBarSec, tickSize)) {
        chain.push(next);
        continue;
      }
      groups.push(buildIceUntouchedGroup(chain));
      chain = [next];
    }
    groups.push(buildIceUntouchedGroup(chain));
  }
  return groups;
}

/**
 * Собирает группу из цепочки эпизодов.
 */
function buildIceUntouchedGroup(chain: readonly ChartIceEpisodeSpan[]): ChartIceUntouchedGroup {
  const first = chain[0]!;
  const last = chain[chain.length - 1]!;
  let endSec = first.endSec;
  let active = false;
  let endMs = first.endMs;
  const volumes: number[] = [];
  for (const episode of chain) {
    volumes.push(episode.volume);
    if (episode.endSec > endSec) endSec = episode.endSec;
    if (episode.active) active = true;
    if (episode.endMs > endMs) endMs = episode.endMs;
  }
  return {
    side: first.side,
    price: first.price,
    startSec: first.startSec,
    endSec,
    appearedAtMs: first.appearedAtMs,
    lastAppearedAtMs: last.appearedAtMs,
    volumes,
    active,
    endMs,
  };
}

/**
 * Нормализует сторону ice из серверного снимка.
 */
export function resolveChartIceSide(side: string | undefined): 'bid' | 'ask' {
  return side === 'ask' ? 'ask' : 'bid';
}

/**
 * Строит отрезки ice для TWChart (trend_line).
 * При bars — одна общая линия на группу непробитых плотностей одной цены,
 * лейбл min-max объёмов (`1050-1055`).
 */
export function buildChartIceOverlays(params: {
  /** Уровни с сервера (active + finished за день) */
  items: readonly AlorServerIceLevel[];
  /** Настройка тикера графика */
  setting: ChartIceSetting;
  /** Тикер ячейки графика */
  chartTicker: string;
  /** Сейчас, ms */
  nowMs?: number;
  /** Длительность бара текущего ТФ, сек (15S → 15, 1 → 60) */
  barSec?: number;
  /**
   * Бары текущего ТФ (exportData) — для склейки непробитых уровней.
   * Пусто / нет — каждый эпизод отдельной линией.
   */
  bars?: readonly ChartIceTouchBar[];
  /**
   * Размер пункта (minstep) с API.
   * Зона = zonePoints × pointSize. Нет значения — 1, как у SI.
   */
  pointSize?: number;
  /**
   * Рисовать полупрозрачную зону вокруг линии.
   * Для CEX crypto density пока выкл.
   */
  drawZone?: boolean;
  /**
   * Префикс слева от объёма (биржа + F/S для crypto density).
   * Пример: `Bb F`.
   */
  labelPrefix?: string;
  /**
   * Стабильный сегмент id (venue), чтобы линии разных бирж не схлопывались.
   */
  idPrefix?: string;
  /**
   * Формат подписи объёма (crypto density: exact / compact).
   */
  volumeFormat?: 'exact' | 'compact';
}): TWChartTrendlineOverlay[] {
  const {
    items,
    setting,
    chartTicker,
    nowMs = Date.now(),
    barSec,
    bars,
    pointSize,
    drawZone = true,
    labelPrefix,
    idPrefix,
    volumeFormat = 'exact',
  } = params;
  const zonePointSize = resolveChartIcePointSize(pointSize);
  const zonePoints = resolveChartIceZonePoints(setting.zonePoints);
  if (!isChartIceSettingActive(setting)) return [];
  const iceSymbol = resolveChartIceBareSymbol(chartTicker);
  if (!iceSymbol) return [];
  const resolvedBarSec = normalizeChartIceBarSec(barSec ?? CHART_ICE_DEFAULT_BAR_SEC);

  const episodes: ChartIceEpisodeSpan[] = [];
  for (const item of items) {
    if (String(item.symbol ?? '')
      .trim()
      .toUpperCase() !== iceSymbol) {
      continue;
    }
    const iceValue =
      typeof item.price === 'number' && item.price > 0 && usesStockNotionalRUB(iceSymbol)
        ? item.volume * stockLotSize(iceSymbol) * item.price
        : item.volume;
    if (!(iceValue >= setting.minVolume)) continue;
    if (!(item.price > 0)) continue;
    if (!(item.appearedAtMs > 0)) continue;

    const endMs = resolveChartIceEndMs(item, nowMs);
    if (!(endMs >= item.appearedAtMs)) continue;

    /** Старт на открытии бара текущего ТФ — TV снапит к свечам (в т.ч. 15S). */
    const startSec =
      Math.floor(Math.floor(item.appearedAtMs / 1000) / resolvedBarSec) * resolvedBarSec;
    const active = item.active === true;
    const endSec = resolveChartIceTrendlineEndSec({
      startSec,
      endMs,
      active,
      barSec: resolvedBarSec,
    });
    const side = resolveChartIceSide(item.side);

    episodes.push({
      side,
      price: item.price,
      appearedAtMs: item.appearedAtMs,
      startSec,
      endSec,
      eventEndSec: Math.floor(endMs / 1000),
      volume: item.volume,
      active,
      endMs,
    });
  }

  /**
   * Пробой группы = 1 пункт инструмента (minstep), не «1 рубль».
   * Иначе на CNYRUB_TOM (шаг 0.0005) склейка не рвётся при реальных пробоях.
   */
  const groups = findIceUntouchedGroups({
    episodes,
    bars,
    barSec: resolvedBarSec,
    tickSize: zonePointSize,
  });
  const out: TWChartTrendlineOverlay[] = [];
  for (const group of groups) {
    const sideColor = resolveChartIceSideColor(group.side);
    const maxVolume = group.volumes.reduce((acc, volume) => Math.max(acc, volume), 0);
    const labelMetric = usesStockNotionalRUB(iceSymbol)
      ? group.volumes.reduce(
          (acc, volume) => Math.max(acc, volume * stockLotSize(iceSymbol) * group.price),
          0,
        )
      : maxVolume;
    const zoneEndPrice = resolveChartIceZoneEndPrice(
      group.price,
      group.side,
      zonePoints,
      zonePointSize,
    );
    const volumeLabel = formatChartIceGroupVolumeLabel(group.volumes, volumeFormat);
    const prefix = labelPrefix?.trim() ?? '';
    const text = prefix && volumeLabel ? `${prefix} ${volumeLabel}` : prefix || volumeLabel;
    const idHead = idPrefix?.trim() ? `ice:${idPrefix.trim()}` : 'ice';
    out.push({
      id: `${idHead}:${group.side}:${group.price}:${group.appearedAtMs}`,
      points: [
        { time: group.startSec, price: group.price },
        { time: group.endSec, price: group.price },
      ],
      /** min-max объёмов группы; сторона — обводкой ячейки и цветом линии. */
      text,
      lineColor: sideColor,
      labelBackgroundColor: resolveChartIceLabelBackgroundColor(labelMetric, setting.minVolume),
      labelBorderColor: sideColor,
      labelTextColor: CHART_ICE_LABEL_TEXT_COLOR,
      labelFontSize: CHART_ICE_LABEL_FONT_SIZE,
      /** Без labelSide — якорь ровно на цене ice (без px-сдвига). */
      lineWidth: 2,
      /** 1 = Dotted в TradingView (мелкий пунктир). */
      lineStyle: 1,
      /** Pad в points, без бесконечного луча. */
      extendRight: false,
      labelAt: 'start',
      chartTicker,
      /** Полупрозрачная полоса: ask под линией, bid над. */
      ...(drawZone
        ? {
            zone: {
              endPrice: zoneEndPrice,
              fillColor: sideColor,
              transparency: CHART_ICE_ZONE_TRANSPARENCY,
            },
          }
        : {}),
      clickTooltip: formatChartIceClickTooltip(group, prefix || undefined),
    });
  }

  return out;
}
