import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  });
});

import {
  emptyReplayUserDrawings,
  loadReplayUserDrawings,
  normalizeReplayDrawingsSymbol,
  normalizeReplayUserDrawings,
  REPLAY_USER_DRAWINGS_STORAGE_KEY,
  saveReplayUserDrawings,
} from './replay-user-drawings-storage';

describe('replay-user-drawings-storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('нормализует символ', () => {
    expect(normalizeReplayDrawingsSymbol(' si-6.26 ')).toBe('SI-6.26');
    expect(normalizeReplayDrawingsSymbol('')).toBe('');
  });

  it('отбрасывает битые фигуры', () => {
    const next = normalizeReplayUserDrawings({
      rectangles: [{ id: 'r1', time1: 1, price1: 2, time2: 3, price2: 4 }],
      curves: [{ id: 'bad' }],
      levels: [{ id: 'l1', price: 10 }, { id: 'bad2', price: 'x' }],
    });
    expect(next.rectangles).toHaveLength(1);
    expect(next.curves).toHaveLength(0);
    expect(next.levels).toEqual([{ id: 'l1', price: 10 }]);
  });

  it('сохраняет и читает по символу', () => {
    saveReplayUserDrawings('Si-6.26', {
      rectangles: [],
      curves: [{ id: 'c1', time1: 100, price1: 1, time2: 200, price2: 2 }],
      levels: [{ id: 'l1', price: 12.5 }],
    });
    expect(loadReplayUserDrawings('si-6.26')).toEqual({
      rectangles: [],
      curves: [{ id: 'c1', time1: 100, price1: 1, time2: 200, price2: 2 }],
      levels: [{ id: 'l1', price: 12.5 }],
    });
    expect(loadReplayUserDrawings('OTHER')).toEqual(emptyReplayUserDrawings());
    expect(localStorage.getItem(REPLAY_USER_DRAWINGS_STORAGE_KEY)).toContain('SI-6.26');
  });

  it('удаляет ключ символа при пустом наборе', () => {
    saveReplayUserDrawings('AAA', {
      rectangles: [],
      curves: [{ id: 'c1', time1: 1, price1: 1, time2: 2, price2: 2 }],
      levels: [],
    });
    saveReplayUserDrawings('AAA', emptyReplayUserDrawings());
    const raw = localStorage.getItem(REPLAY_USER_DRAWINGS_STORAGE_KEY);
    expect(raw).toBe('{}');
  });
});
