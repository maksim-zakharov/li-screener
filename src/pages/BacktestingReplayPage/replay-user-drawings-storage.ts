// @ts-nocheck
import type {
  UserDrawingCurve,
  UserDrawingLevel,
  UserDrawingRectangle,
} from '../../lwc-plugins/user-drawings';

/** Ключ localStorage пользовательских рисунков реплея. */
export const REPLAY_USER_DRAWINGS_STORAGE_KEY = 'replay-user-drawings-v1';

/** Набор пользовательских фигур (якоря — unix sec + цена). */
export interface ReplayUserDrawingsState {
  /** Прямоугольники */
  rectangles: UserDrawingRectangle[];
  /** Линии (два якоря) */
  curves: UserDrawingCurve[];
  /** Бесконечные горизонтали */
  levels: UserDrawingLevel[];
}

type DrawingsBySymbol = Record<string, ReplayUserDrawingsState>;

/**
 * Пустое состояние.
 */
export function emptyReplayUserDrawings(): ReplayUserDrawingsState {
  return { rectangles: [], curves: [], levels: [] };
}

/**
 * Нормализует символ для ключа storage.
 */
export function normalizeReplayDrawingsSymbol(symbol: string | null | undefined): string {
  return (symbol ?? '').trim().toUpperCase();
}

/**
 * Читает карту рисунков из localStorage.
 */
function readAll(): DrawingsBySymbol {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(REPLAY_USER_DRAWINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as DrawingsBySymbol;
  } catch {
    return {};
  }
}

/**
 * Пишет карту рисунков в localStorage.
 */
function writeAll(map: DrawingsBySymbol): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(REPLAY_USER_DRAWINGS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // quota / private mode
  }
}

/**
 * Валидирует горизонталь.
 */
function parseLevel(raw: unknown): UserDrawingLevel | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<UserDrawingLevel>;
  const id = typeof item.id === 'string' ? item.id : '';
  const price = Number(item.price);
  if (!id || !Number.isFinite(price)) return null;
  return { id, price };
}

/**
 * Валидирует фигуру с двумя якорями time/price.
 */
function parseAnchored(
  raw: unknown,
): { id: string; time1: number; price1: number; time2: number; price2: number; color?: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'string' ? item.id : '';
  const time1 = Number(item.time1);
  const price1 = Number(item.price1);
  const time2 = Number(item.time2);
  const price2 = Number(item.price2);
  if (
    !id ||
    !Number.isFinite(time1) ||
    !Number.isFinite(price1) ||
    !Number.isFinite(time2) ||
    !Number.isFinite(price2)
  ) {
    return null;
  }
  const color = typeof item.color === 'string' ? item.color : undefined;
  return {
    id,
    time1,
    price1,
    time2,
    price2,
    ...(color ? { color } : {}),
  };
}

/**
 * Нормализует состояние рисунков.
 */
export function normalizeReplayUserDrawings(raw: unknown): ReplayUserDrawingsState {
  if (!raw || typeof raw !== 'object') return emptyReplayUserDrawings();
  const item = raw as Partial<ReplayUserDrawingsState>;
  const rectangles = Array.isArray(item.rectangles)
    ? item.rectangles.map(parseAnchored).filter((v): v is UserDrawingRectangle => v != null)
    : [];
  const curves = Array.isArray(item.curves)
    ? item.curves.map(parseAnchored).filter((v): v is UserDrawingCurve => v != null)
    : [];
  const levels = Array.isArray(item.levels)
    ? item.levels.map(parseLevel).filter((v): v is UserDrawingLevel => v != null)
    : [];
  return { rectangles, curves, levels };
}

/**
 * Загружает рисунки для символа.
 */
export function loadReplayUserDrawings(
  symbol: string | null | undefined,
): ReplayUserDrawingsState {
  const key = normalizeReplayDrawingsSymbol(symbol);
  if (!key) return emptyReplayUserDrawings();
  return normalizeReplayUserDrawings(readAll()[key]);
}

/**
 * Сохраняет рисунки для символа (time/price якоря, не пиксели).
 */
export function saveReplayUserDrawings(
  symbol: string | null | undefined,
  state: ReplayUserDrawingsState,
): void {
  const key = normalizeReplayDrawingsSymbol(symbol);
  if (!key) return;
  const map = readAll();
  const next = normalizeReplayUserDrawings(state);
  const empty =
    next.rectangles.length === 0 && next.curves.length === 0 && next.levels.length === 0;
  if (empty) {
    delete map[key];
  } else {
    map[key] = next;
  }
  writeAll(map);
}
