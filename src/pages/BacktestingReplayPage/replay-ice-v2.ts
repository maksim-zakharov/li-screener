// @ts-nocheck
import type { AlorServerIceLevel } from '../../api/private-ws/alor-moex.ws-client';
import {
  findIceUntouchedGroups,
  formatChartIceGroupVolumeLabel,
  resolveChartIceEndMs,
  resolveChartIceLabelBackgroundColor,
  resolveChartIcePointSize,
  resolveChartIceSideColor,
  normalizeChartIceBarSec,
  type ChartIceEpisodeSpan,
  type ChartIceTouchBar,
} from '../../components/TWChart/modules/chart-ice-overlays/chart-ice-overlays';
import type { ReplayTimelineEvent } from './replay-api';
import { mapReplayOrderbookToScalping, replayEventTimeMs } from './replay-map';
import {
  moexTapeIceMinVolume,
  usesMoexTapeIceDetection,
} from '../ScalpingMoex/detection/moex-tape-ice-detection';

/** Мин. объём ice V2 — как на бэкенде (`ice.DefaultMinVolume`). */
export const REPLAY_ICE_V2_DEFAULT_MIN_VOLUME = 100;

/**
 * UI-фильтр ice для реплея: настройка «Айс V2» + floor tape-ice (TOM/TOD 10k, CNY-фьюч/CNYRUBF 20k).
 * 0 / невалид → дефолт бэка (100), для tape не ниже floor тикера.
 * Детект tape всегда от floor тикера; это значение только отсекает отображение по volume.
 */
export function resolveReplayIceMinVolume(
  symbol: string,
  settingsMinVolume: number,
): number {
  const setting =
    Number.isFinite(settingsMinVolume) && settingsMinVolume > 0
      ? settingsMinVolume
      : REPLAY_ICE_V2_DEFAULT_MIN_VOLUME;
  if (usesMoexTapeIceDetection(symbol)) {
    return Math.max(moexTapeIceMinVolume(symbol), setting);
  }
  return setting;
}

/** Уровень стакана для трекера. */
export interface ReplayIceV2BookLevel {
  /** Сторона bid|ask */
  side: 'bid' | 'ask';
  /** Цена */
  price: number;
  /** Объём */
  volume: number;
}

/** Эпизод ice V2 (паритет `AlorServerIceLevel`). */
export interface ReplayIceV2Level {
  /** Тикер */
  symbol: string;
  /** Сторона */
  side: 'bid' | 'ask';
  /** Цена */
  price: number;
  /** Объём на момент появления (подпись на графике; не меняется) */
  volume: number;
  /** Первое появление, ms */
  appearedAtMs: number;
  /** Последнее обновление, ms */
  updatedAtMs: number;
  /** Активна */
  active: boolean;
  /** Снята, ms */
  finishedAtMs?: number | null;
}

/** Карточка детекции «Айс V2». */
export interface ReplayIceV2Hit {
  /** Тип */
  kind: 'iceV2';
  /** Тикер */
  symbol: string;
  /** Сторона */
  side: 'bid' | 'ask';
  /** Цена */
  price: number;
  /** Объём на момент появления */
  volume: number;
  /** Появление, ms */
  appearedAtMs: number;
  /** Обновление, ms */
  updatedAtMs: number;
  /** Активна */
  active: boolean;
  /** Снята, ms */
  finishedAtMs?: number | null;
}

/** Сегмент ice V2 на LWC (как TV trend_line). */
export interface ReplayIceV2ChartSegment {
  /** Старт, sec */
  timeFrom: number;
  /** Конец, sec */
  timeTo: number;
  /** Цена */
  price: number;
  /** Сторона */
  side: 'bid' | 'ask';
  /** Цвет линии */
  color: string;
  /** Подпись у старта — размер; сторона цветом ячейки/линии */
  label: string;
  /** Фон ячейки размера (фон графика / фиолетовый по кратности порога) */
  labelBackgroundColor: string;
  /** Объём на момент появления */
  volume: number;
  /** Появление, ms */
  appearedAtMs: number;
  /** Конец события, ms */
  endMs: number;
  /** Ещё жив */
  active: boolean;
}

/** Кадр стакана для онлайн-прогона. */
export interface ReplayIceV2BookFrame {
  /** Время, ms */
  timeMs: number;
  /** Уровни */
  levels: ReplayIceV2BookLevel[];
}

/**
 * Стабильный ключ цены (как Go `ice.PriceKey`).
 */
export function replayIceV2PriceKey(price: number): string {
  if (!(price > 0) || !Number.isFinite(price)) return '';
  if (price === Math.trunc(price)) return String(Math.trunc(price));
  return String(price);
}

/**
 * Нормализует сторону стакана.
 */
export function normalizeReplayIceV2Side(side: string): 'bid' | 'ask' | '' {
  switch (side) {
    case 'bid':
    case 'BID':
    case 'b':
    case 'B':
    case 'Buy':
    case 'buy':
      return 'bid';
    case 'ask':
    case 'ASK':
    case 'a':
    case 'A':
    case 'Sell':
    case 'sell':
      return 'ask';
    default:
      return '';
  }
}

function levelKey(side: 'bid' | 'ask', price: number): string {
  return `${side}|${replayIceV2PriceKey(price)}`;
}

function parseLevelKey(key: string): { side: 'bid' | 'ask'; price: number } | null {
  const sep = key.indexOf('|');
  if (sep < 0) return null;
  const side = normalizeReplayIceV2Side(key.slice(0, sep));
  const price = Number(key.slice(sep + 1));
  if (!side || !(price > 0)) return null;
  return { side, price };
}

function levelsFingerprint(items: readonly ReplayIceV2Level[]): string {
  if (items.length === 0) return '';
  return items
    .map((item) => `${item.symbol}|${item.side}|${item.price}|${item.volume}|${item.appearedAtMs}`)
    .sort()
    .join(';');
}

/**
 * Каузальный трекер ice V2 — порт `golang-alor-server/internal/ice.Tracker`.
 *
 * Активна, пока цена есть в снимке и объём ≥ minVolume.
 * Volume фиксируется при появлении (подпись на графике / TV).
 * Повтор на той же цене после снятия — новый эпизод (архив по appearedAt).
 */
export class ReplayIceV2Tracker {
  private readonly _symbol: string;
  private readonly _minVolume: number;
  private _levels = new Map<string, ReplayIceV2Level>();

  constructor(symbol: string, minVolume: number = REPLAY_ICE_V2_DEFAULT_MIN_VOLUME) {
    this._symbol = symbol.trim();
    this._minVolume = minVolume > 0 ? minVolume : REPLAY_ICE_V2_DEFAULT_MIN_VOLUME;
  }

  /** Сброс (новый день / seek назад). */
  reset(): void {
    this._levels = new Map();
  }

  /**
   * Обновляет ice по полному снимку стакана.
   * @returns активные уровни и флаг изменения набора.
   */
  onBook(levels: readonly ReplayIceV2BookLevel[], nowMs: number): {
    items: ReplayIceV2Level[];
    changed: boolean;
  } {
    const before = levelsFingerprint(this.snapshotActive());

    const present = new Map<string, number>();
    for (const level of levels) {
      const side = normalizeReplayIceV2Side(level.side);
      if (!side || !(level.price > 0) || !(level.volume > 0)) continue;
      const key = levelKey(side, level.price);
      present.set(key, (present.get(key) ?? 0) + level.volume);
    }

    for (const [key, volume] of present) {
      const parsed = parseLevelKey(key);
      if (!parsed) continue;
      const existing = this._levels.get(key);
      if (volume >= this._minVolume) {
        if (!existing) {
          this._levels.set(key, this.newActiveLevel(parsed.side, parsed.price, volume, nowMs));
          continue;
        }
        if (existing.active) {
          // Volume не трогаем — на графике остаётся первоначальный размер.
          existing.updatedAtMs = nowMs;
          continue;
        }
        this.archiveFinished(key, existing);
        this._levels.set(key, this.newActiveLevel(parsed.side, parsed.price, volume, nowMs));
        continue;
      }
      if (existing?.active) {
        existing.updatedAtMs = nowMs;
        existing.active = false;
        existing.finishedAtMs = nowMs;
      }
    }

    for (const [key, existing] of this._levels) {
      if (!existing.active) continue;
      if (present.has(key)) continue;
      existing.updatedAtMs = nowMs;
      existing.active = false;
      existing.finishedAtMs = nowMs;
    }

    const items = this.snapshotActive();
    return { items, changed: levelsFingerprint(items) !== before };
  }

  /** Активные уровни. */
  active(): ReplayIceV2Level[] {
    return this.snapshotActive();
  }

  /** Активные + завершённые за день. */
  dayLevels(): ReplayIceV2Level[] {
    return [...this._levels.values()].map((level) => ({ ...level }));
  }

  private snapshotActive(): ReplayIceV2Level[] {
    const out: ReplayIceV2Level[] = [];
    for (const level of this._levels.values()) {
      if (!level.active) continue;
      out.push({ ...level });
    }
    return out;
  }

  private newActiveLevel(
    side: 'bid' | 'ask',
    price: number,
    volume: number,
    nowMs: number,
  ): ReplayIceV2Level {
    return {
      symbol: this._symbol,
      side,
      price,
      volume,
      appearedAtMs: nowMs,
      updatedAtMs: nowMs,
      active: true,
      finishedAtMs: null,
    };
  }

  private archiveFinished(activeKey: string, finished: ReplayIceV2Level): void {
    const archiveKey = `${activeKey}|${finished.appearedAtMs}`;
    this._levels.set(archiveKey, {
      ...finished,
      active: false,
    });
  }
}

/**
 * Собирает кадры стакана из timeline (ASC по времени).
 */
export function collectReplayIceV2BookFrames(
  events: readonly ReplayTimelineEvent[],
): ReplayIceV2BookFrame[] {
  const frames: ReplayIceV2BookFrame[] = [];
  for (const event of events) {
    // orderbook payload важен; kind иногда отсутствует / смешан с trade-полями.
    if (!(event.kind === 'orderbook' || event.orderbook) || !event.orderbook) continue;
    const timeMs = replayEventTimeMs(event);
    if (!(timeMs > 0)) continue;
    const book = mapReplayOrderbookToScalping(event.orderbook);
    if (!book) continue;
    const levels: ReplayIceV2BookLevel[] = [
      ...book.bids.map((row) => ({ side: 'bid' as const, price: row.price, volume: row.qty })),
      ...book.asks.map((row) => ({ side: 'ask' as const, price: row.price, volume: row.qty })),
    ];
    if (levels.length === 0) continue;
    frames.push({ timeMs, levels });
  }
  frames.sort((a, b) => a.timeMs - b.timeMs);
  return frames;
}

/** Движок онлайн-детекции ice V2 по playhead. */
export interface ReplayIceV2RealtimeEngine {
  /** Кадры стакана ASC */
  frames: ReplayIceV2BookFrame[];
  /** Индекс следующего кадра */
  nextIdx: number;
  /** Последний playhead, ms */
  lastPlayheadMs: number;
  /** Трекер */
  tracker: ReplayIceV2Tracker;
}

/**
 * Создаёт движок ice V2 по загруженным событиям дня.
 */
export function createReplayIceV2RealtimeEngine(
  events: readonly ReplayTimelineEvent[],
  symbol: string,
  minVolume: number = REPLAY_ICE_V2_DEFAULT_MIN_VOLUME,
): ReplayIceV2RealtimeEngine {
  return {
    frames: collectReplayIceV2BookFrames(events),
    nextIdx: 0,
    lastPlayheadMs: Number.NEGATIVE_INFINITY,
    tracker: new ReplayIceV2Tracker(symbol, minVolume),
  };
}

/**
 * Сбрасывает трекер (seek назад).
 */
export function resetReplayIceV2RealtimeEngine(engine: ReplayIceV2RealtimeEngine): void {
  engine.nextIdx = 0;
  engine.lastPlayheadMs = Number.NEGATIVE_INFINITY;
  engine.tracker.reset();
}

/**
 * Прогоняет стаканы до playhead (как live OnBook).
 * @returns dayLevels на момент playhead.
 */
export function advanceReplayIceV2(
  engine: ReplayIceV2RealtimeEngine,
  playheadMs: number,
): ReplayIceV2Level[] {
  if (!(playheadMs > 0)) {
    resetReplayIceV2RealtimeEngine(engine);
    return [];
  }
  if (playheadMs < engine.lastPlayheadMs) {
    resetReplayIceV2RealtimeEngine(engine);
  }
  while (engine.nextIdx < engine.frames.length) {
    const frame = engine.frames[engine.nextIdx];
    if (frame.timeMs > playheadMs) break;
    engine.tracker.onBook(frame.levels, frame.timeMs);
    engine.nextIdx += 1;
  }
  engine.lastPlayheadMs = playheadMs;
  return engine.tracker.dayLevels();
}

/** Сырая детекция из CH (минимум полей для ice). */
export interface ReplayStoredIceDetectionInput {
  /** ISO / ms появления */
  appearedAt: string | number;
  /** ISO / ms снятия */
  finishedAt?: string | number | null;
  /** Тикер */
  symbol?: string;
  /** bid|ask */
  side: string;
  /** Цена */
  price: number;
  /** Объём */
  volume: number;
}

function parseReplayTimeMs(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw > 1_000_000_000_000 ? raw : raw * 1000;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
  return null;
}

/**
 * CH-детекции → шаблоны ice V2 (finishedAt null = открытый эпизод).
 */
export function mapStoredDetectionsToReplayIceV2Levels(
  rows: readonly ReplayStoredIceDetectionInput[],
  fallbackSymbol: string,
): ReplayIceV2Level[] {
  const symbol = fallbackSymbol.trim();
  const out: ReplayIceV2Level[] = [];
  for (const row of rows) {
    const side = normalizeReplayIceV2Side(row.side);
    const appearedAtMs = parseReplayTimeMs(row.appearedAt);
    if (!side || !(row.price > 0) || !(row.volume > 0) || !(appearedAtMs != null && appearedAtMs > 0)) {
      continue;
    }
    const finishedAtMs = parseReplayTimeMs(row.finishedAt ?? null);
    out.push({
      symbol: (row.symbol ?? symbol).trim() || symbol,
      side,
      price: row.price,
      volume: row.volume,
      appearedAtMs,
      updatedAtMs: finishedAtMs ?? appearedAtMs,
      active: finishedAtMs == null,
      finishedAtMs: finishedAtMs,
    });
  }
  out.sort((a, b) => a.appearedAtMs - b.appearedAtMs || a.price - b.price);
  return out;
}

/**
 * Проекция сохранённых ice на playhead (без стакана).
 * Появившиеся ≤ playhead; active пока finishedAt отсутствует или > playhead.
 */
export function projectStoredReplayIceV2(
  levels: readonly ReplayIceV2Level[],
  playheadMs: number,
): ReplayIceV2Level[] {
  if (!(playheadMs > 0)) return [];
  const out: ReplayIceV2Level[] = [];
  for (const level of levels) {
    if (!(level.appearedAtMs > 0) || level.appearedAtMs > playheadMs) continue;
    const finished = level.finishedAtMs;
    const stillActive = finished == null || !(finished > 0) || finished > playheadMs;
    out.push({
      ...level,
      active: stillActive,
      updatedAtMs: stillActive ? playheadMs : (finished as number),
      finishedAtMs: stillActive ? null : finished,
    });
  }
  return out;
}

/**
 * Уровни → карточки панели детекций.
 */
export function mapReplayIceV2LevelsToHits(levels: readonly ReplayIceV2Level[]): ReplayIceV2Hit[] {
  return levels
    .map((level) => ({
      kind: 'iceV2' as const,
      symbol: level.symbol,
      side: level.side,
      price: level.price,
      volume: level.volume,
      appearedAtMs: level.appearedAtMs,
      updatedAtMs: level.updatedAtMs,
      active: level.active,
      finishedAtMs: level.finishedAtMs ?? null,
    }))
    .sort((a, b) => a.appearedAtMs - b.appearedAtMs || a.price - b.price);
}

/**
 * Уровень → формат серверного ice (для переиспользования chart-ice helpers).
 */
export function toAlorServerIceLevel(level: ReplayIceV2Level): AlorServerIceLevel {
  return {
    symbol: level.symbol,
    side: level.side,
    price: level.price,
    volume: level.volume,
    appearedAtMs: level.appearedAtMs,
    updatedAtMs: level.updatedAtMs,
    active: level.active,
    finishedAtMs: level.finishedAtMs ?? null,
  };
}

/**
 * Конец отрезка ice на реплее: не дальше бара playhead.
 * Свечи LWC только до playhead — pad/minSpan в будущее даёт timeToCoordinate=null
 * и линия появляется только после снятия уровня.
 */
export function resolveReplayIceTrendlineEndSec(params: {
  /** Старт, sec (open бара) */
  startSec: number;
  /** Конец события, ms */
  endMs: number;
  /** Playhead, ms */
  playheadMs: number;
  /** Длительность бара, сек */
  barSec: number;
}): number {
  const barSec = normalizeChartIceBarSec(params.barSec);
  const playheadBarSec =
    Math.floor(Math.floor(params.playheadMs / 1000) / barSec) * barSec;
  const endBarSec = Math.floor(Math.floor(params.endMs / 1000) / barSec) * barSec;
  const capped = Math.min(endBarSec, playheadBarSec);
  return Math.max(params.startSec, capped);
}

/**
 * Горизонтали ice V2 на графике реплея — с детекции до playhead/снятия (без pad вперёд).
 * При bars — одна общая линия на группу непробитых плотностей, лейбл min-max объёмов.
 */
export function buildReplayIceV2ChartSegments(params: {
  /** Эпизоды на playhead */
  levels: readonly ReplayIceV2Level[];
  /** Playhead = «сейчас» для живых */
  playheadMs: number;
  /** Шаг свечи графика, сек */
  barSec: number;
  /** Порог «1 объём» для цвета ячейки (по умолчанию как детект) */
  minVolume?: number;
  /** OHLC текущего ТФ — склейка только перекрывающихся эпизодов без пробоя */
  bars?: readonly ChartIceTouchBar[];
  /**
   * minstep инструмента (SI=1, CNYRUB≈0.0005).
   * Пробой перекрывающейся группы = 1 пункт; пауза после finished не склеивается.
   */
  pointSize?: number | null;
}): ReplayIceV2ChartSegment[] {
  const {
    levels,
    playheadMs,
    barSec,
    minVolume = REPLAY_ICE_V2_DEFAULT_MIN_VOLUME,
    bars,
    pointSize,
  } = params;
  const resolvedBarSec = normalizeChartIceBarSec(barSec);
  const zonePointSize = resolveChartIcePointSize(pointSize);
  const episodes: ChartIceEpisodeSpan[] = [];

  for (const level of levels) {
    if (!(level.price > 0) || !(level.appearedAtMs > 0)) continue;
    if (level.appearedAtMs > playheadMs) continue;
    /** Как live TWChart: порог настройки режет и CH, и realtime. */
    if (minVolume > 0 && !(level.volume >= minVolume)) continue;
    const server = toAlorServerIceLevel(level);
    const endMs = resolveChartIceEndMs(server, playheadMs);
    if (!(endMs >= level.appearedAtMs)) continue;

    const startSec =
      Math.floor(Math.floor(level.appearedAtMs / 1000) / resolvedBarSec) * resolvedBarSec;
    const active = level.active === true;
    const endSec = resolveReplayIceTrendlineEndSec({
      startSec,
      endMs,
      playheadMs,
      barSec: resolvedBarSec,
    });

    episodes.push({
      side: level.side,
      price: level.price,
      appearedAtMs: level.appearedAtMs,
      startSec,
      endSec,
      eventEndSec: Math.floor(endMs / 1000),
      volume: level.volume,
      active,
      endMs,
    });
  }

  const groups = findIceUntouchedGroups({
    episodes,
    bars,
    barSec: resolvedBarSec,
    tickSize: zonePointSize,
  });
  const out: ReplayIceV2ChartSegment[] = groups.map((group) => {
    const maxVolume = group.volumes.reduce((acc, volume) => Math.max(acc, volume), 0);
    return {
      timeFrom: group.startSec,
      timeTo: group.endSec,
      price: group.price,
      side: group.side,
      color: resolveChartIceSideColor(group.side),
      label: formatChartIceGroupVolumeLabel(group.volumes),
      labelBackgroundColor: resolveChartIceLabelBackgroundColor(maxVolume, minVolume),
      volume: maxVolume,
      appearedAtMs: group.appearedAtMs,
      endMs: group.endMs,
      active: group.active,
    };
  });

  out.sort((a, b) => a.timeFrom - b.timeFrom || a.price - b.price);
  return out;
}
