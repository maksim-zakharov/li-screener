// @ts-nocheck
import {
  QUICK_VOLUME_DEFAULT_SLOTS,
  QUICK_VOLUME_SLOT_COUNT,
  type QuickVolumeUiState,
} from '../../quick-volume/quick-volume.storage';

/** Число ячеек панели быстрого объёма. */
export const REPLAY_QUICK_VOLUME_SLOT_COUNT = QUICK_VOLUME_SLOT_COUNT;

/** Пресеты по умолчанию (лоты). */
export const REPLAY_QUICK_VOLUME_DEFAULTS: readonly number[] = QUICK_VOLUME_DEFAULT_SLOTS;

const STORAGE_KEY = 'replay-quick-volume-v1';

/** Состояние панели быстрого объёма реплея (отдельный storage от проекта). */
export type ReplayQuickVolumeState = QuickVolumeUiState;

/**
 * Состояние по умолчанию.
 */
export function defaultReplayQuickVolumeState(): ReplayQuickVolumeState {
  return {
    slots: [...REPLAY_QUICK_VOLUME_DEFAULTS],
    selectedIndex: 2,
  };
}

/**
 * Читает панель из localStorage.
 */
export function loadReplayQuickVolumeState(): ReplayQuickVolumeState {
  const defaults = defaultReplayQuickVolumeState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<ReplayQuickVolumeState>;
    const slots = Array.isArray(parsed.slots)
      ? parsed.slots
          .map((v) => Number(v))
          .filter((v) => Number.isFinite(v) && v > 0)
          .slice(0, REPLAY_QUICK_VOLUME_SLOT_COUNT)
      : [];
    while (slots.length < REPLAY_QUICK_VOLUME_SLOT_COUNT) {
      slots.push(defaults.slots[slots.length] ?? 1);
    }
    const selectedIndex = Number(parsed.selectedIndex);
    return {
      slots,
      selectedIndex:
        Number.isFinite(selectedIndex) &&
        selectedIndex >= 0 &&
        selectedIndex < REPLAY_QUICK_VOLUME_SLOT_COUNT
          ? Math.floor(selectedIndex)
          : defaults.selectedIndex,
    };
  } catch {
    return defaults;
  }
}

/**
 * Сохраняет панель в localStorage.
 */
export function saveReplayQuickVolumeState(state: ReplayQuickVolumeState): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        slots: state.slots.slice(0, REPLAY_QUICK_VOLUME_SLOT_COUNT),
        selectedIndex: state.selectedIndex,
      }),
    );
  } catch {
    // ignore quota
  }
}

/**
 * Выбранный объём следующей заявки.
 */
export function resolveReplayQuickVolume(state: ReplayQuickVolumeState): number {
  const v = state.slots[state.selectedIndex];
  return Number.isFinite(v) && v > 0 ? v : 1;
}
