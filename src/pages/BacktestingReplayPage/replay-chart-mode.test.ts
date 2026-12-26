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
  loadReplayChartMode,
  normalizeReplayChartMode,
  REPLAY_CHART_MODE_STORAGE_KEY,
  saveReplayChartMode,
} from './replay-chart-mode';

describe('replay-chart-mode', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('нормализует неизвестное значение в свечи', () => {
    expect(normalizeReplayChartMode('cluster')).toBe('cluster');
    expect(normalizeReplayChartMode('candles')).toBe('candles');
    expect(normalizeReplayChartMode('foo')).toBe('candles');
  });

  it('читает и пишет режим в localStorage', () => {
    expect(loadReplayChartMode()).toBe('candles');
    saveReplayChartMode('cluster');
    expect(localStorage.getItem(REPLAY_CHART_MODE_STORAGE_KEY)).toBe('cluster');
    expect(loadReplayChartMode()).toBe('cluster');
  });
});
