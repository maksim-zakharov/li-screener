// @ts-nocheck
import { normalizeFsrBareTicker } from '../trade/fsr-trade/fsr-broker-symbol';

/** Число ячеек панели быстрого объёма. */
export const QUICK_VOLUME_SLOT_COUNT = 5;

/** Пресеты по умолчанию (лоты). */
export const QUICK_VOLUME_DEFAULT_SLOTS: readonly number[] = [10, 50, 100, 200, 500];

/** Пресеты крипты в USDT. */
export const QUICK_VOLUME_CRYPTO_USDT_DEFAULT_SLOTS: readonly number[] = [50, 100, 250, 500, 1000];

/** Пресеты крипты в монете (Coin). */
export const QUICK_VOLUME_CRYPTO_COIN_DEFAULT_SLOTS: readonly number[] = [0.01, 0.1, 0.5, 1, 5];

/** localStorage: слоты и выбор по инструменту (не реплей). */
export const QUICK_VOLUME_STORAGE_KEY = 'project-quick-volume-v1';

/** Событие смены выбранного объёма по инструменту. */
export const QUICK_VOLUME_CHANGED_EVENT = 'project-quick-volume-changed';

/** Единица объёма в крипто-панели. */
export type QuickVolumeCryptoUnit = 'usdt' | 'coin';

/** Состояние UI панели для одного инструмента. */
export interface QuickVolumeUiState {
  /** Значения ячеек этого инструмента (для текущей crypto-единицы) */
  slots: number[];
  /** Индекс выбранной ячейки 0..n-1 для текущего инструмента */
  selectedIndex: number;
  /**
   * Единица для крипты (USDT / Coin).
   * Для MOEX/реплея не задаётся.
   */
  cryptoUnit?: QuickVolumeCryptoUnit;
}

/** Persisted-формат. */
interface QuickVolumePersisted {
  /**
   * Legacy: общие пресеты MOEX (до per-instrument).
   * Используются как seed, если у инструмента ещё нет своих слотов.
   */
  slots: number[];
  /** bare-тикер → индекс выбранного слота */
  selectedIndexByInstrument: Record<string, number>;
  /** bare-тикер → пресеты MOEX/лоты */
  slotsByInstrument: Record<string, number[]>;
  /**
   * Legacy: общие крипто-слоты USDT.
   * Seed, если у инструмента нет своих.
   */
  cryptoSlotsUsdt?: number[];
  /**
   * Legacy: общие крипто-слоты Coin.
   * Seed, если у инструмента нет своих.
   */
  cryptoSlotsCoin?: number[];
  /** bare-тикер → пресеты USDT */
  cryptoSlotsUsdtByInstrument: Record<string, number[]>;
  /** bare-тикер → пресеты Coin */
  cryptoSlotsCoinByInstrument: Record<string, number[]>;
  /** bare-тикер → единица объёма (usdt|coin) */
  cryptoUnitByInstrument?: Record<string, QuickVolumeCryptoUnit>;
}

/**
 * Дефолтное UI-состояние.
 */
export function defaultQuickVolumeUiState(): QuickVolumeUiState {
  return {
    slots: [...QUICK_VOLUME_DEFAULT_SLOTS],
    selectedIndex: 2,
  };
}

/**
 * Дефолт крипто-панели (USDT).
 */
export function defaultCryptoQuickVolumeUiState(): QuickVolumeUiState {
  return {
    slots: [...QUICK_VOLUME_CRYPTO_USDT_DEFAULT_SLOTS],
    selectedIndex: 2,
    cryptoUnit: 'usdt',
  };
}

/**
 * Нормализует единицу крипто-объёма.
 */
export function normalizeQuickVolumeCryptoUnit(
  raw: unknown,
  fallback: QuickVolumeCryptoUnit = 'usdt',
): QuickVolumeCryptoUnit {
  return raw === 'coin' || raw === 'usdt' ? raw : fallback;
}

/**
 * Нормализует ключ инструмента для карты объёмов (bare, как FSR).
 */
export function normalizeQuickVolumeInstrumentKey(ticker: string): string {
  return normalizeFsrBareTicker(ticker);
}

/**
 * Выбранный объём из UI-состояния.
 */
export function resolveQuickVolume(state: QuickVolumeUiState): number {
  const v = state.slots[state.selectedIndex];
  return Number.isFinite(v) && v > 0 ? v : 1;
}

/**
 * Пустой persisted с дефолтами.
 */
function emptyPersisted(): QuickVolumePersisted {
  const defaults = defaultQuickVolumeUiState();
  return {
    slots: defaults.slots,
    selectedIndexByInstrument: {},
    slotsByInstrument: {},
    cryptoSlotsUsdt: [...QUICK_VOLUME_CRYPTO_USDT_DEFAULT_SLOTS],
    cryptoSlotsCoin: [...QUICK_VOLUME_CRYPTO_COIN_DEFAULT_SLOTS],
    cryptoSlotsUsdtByInstrument: {},
    cryptoSlotsCoinByInstrument: {},
    cryptoUnitByInstrument: {},
  };
}

/**
 * Читает persisted целиком.
 */
function loadPersisted(): QuickVolumePersisted {
  const empty = emptyPersisted();
  if (typeof localStorage === 'undefined') {
    return empty;
  }
  try {
    const raw = localStorage.getItem(QUICK_VOLUME_STORAGE_KEY);
    if (!raw) {
      return empty;
    }
    const parsed = JSON.parse(raw) as Partial<QuickVolumePersisted>;
    const slots = normalizeSlots(parsed.slots, empty.slots);
    const selectedIndexByInstrument =
      parsed.selectedIndexByInstrument && typeof parsed.selectedIndexByInstrument === 'object'
        ? { ...parsed.selectedIndexByInstrument }
        : {};
    const cryptoSlotsUsdt = normalizeSlots(
      parsed.cryptoSlotsUsdt,
      [...QUICK_VOLUME_CRYPTO_USDT_DEFAULT_SLOTS],
    );
    const cryptoSlotsCoin = normalizeSlots(
      parsed.cryptoSlotsCoin,
      [...QUICK_VOLUME_CRYPTO_COIN_DEFAULT_SLOTS],
    );
    const cryptoUnitByInstrument =
      parsed.cryptoUnitByInstrument && typeof parsed.cryptoUnitByInstrument === 'object'
        ? { ...parsed.cryptoUnitByInstrument }
        : {};
    return {
      slots,
      selectedIndexByInstrument,
      slotsByInstrument: normalizeSlotsMap(parsed.slotsByInstrument, slots),
      cryptoSlotsUsdt,
      cryptoSlotsCoin,
      cryptoSlotsUsdtByInstrument: normalizeSlotsMap(
        parsed.cryptoSlotsUsdtByInstrument,
        cryptoSlotsUsdt,
      ),
      cryptoSlotsCoinByInstrument: normalizeSlotsMap(
        parsed.cryptoSlotsCoinByInstrument,
        cryptoSlotsCoin,
      ),
      cryptoUnitByInstrument,
    };
  } catch {
    return empty;
  }
}

/**
 * Пишет persisted.
 */
function savePersisted(data: QuickVolumePersisted): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(
      QUICK_VOLUME_STORAGE_KEY,
      JSON.stringify({
        slots: data.slots.slice(0, QUICK_VOLUME_SLOT_COUNT),
        selectedIndexByInstrument: data.selectedIndexByInstrument,
        slotsByInstrument: data.slotsByInstrument,
        cryptoSlotsUsdt: (data.cryptoSlotsUsdt ?? [...QUICK_VOLUME_CRYPTO_USDT_DEFAULT_SLOTS]).slice(
          0,
          QUICK_VOLUME_SLOT_COUNT,
        ),
        cryptoSlotsCoin: (data.cryptoSlotsCoin ?? [...QUICK_VOLUME_CRYPTO_COIN_DEFAULT_SLOTS]).slice(
          0,
          QUICK_VOLUME_SLOT_COUNT,
        ),
        cryptoSlotsUsdtByInstrument: data.cryptoSlotsUsdtByInstrument,
        cryptoSlotsCoinByInstrument: data.cryptoSlotsCoinByInstrument,
        cryptoUnitByInstrument: data.cryptoUnitByInstrument ?? {},
      }),
    );
  } catch {
    // ignore quota
  }
}

/**
 * Слоты инструмента: свои, иначе legacy-seed (не шарятся при следующем save).
 */
function resolveInstrumentSlots(
  byInstrument: Record<string, number[]>,
  key: string,
  legacySeed: number[],
): number[] {
  if (key && byInstrument[key]) {
    return normalizeSlots(byInstrument[key], legacySeed);
  }
  return normalizeSlots(legacySeed, legacySeed);
}

/**
 * UI-состояние панели для инструмента.
 * @param options.crypto — крипто-режим: слоты USDT/Coin и единица
 */
export function loadQuickVolumeUiState(
  instrument: string,
  options?: { crypto?: boolean },
): QuickVolumeUiState {
  const key = normalizeQuickVolumeInstrumentKey(instrument);
  const persisted = loadPersisted();
  const defaults = options?.crypto ? defaultCryptoQuickVolumeUiState() : defaultQuickVolumeUiState();
  const rawIndex = key ? Number(persisted.selectedIndexByInstrument[key]) : NaN;
  const selectedIndex =
    Number.isFinite(rawIndex) && rawIndex >= 0 && rawIndex < QUICK_VOLUME_SLOT_COUNT
      ? Math.floor(rawIndex)
      : defaults.selectedIndex;

  if (!options?.crypto) {
    return {
      slots: resolveInstrumentSlots(persisted.slotsByInstrument, key, persisted.slots),
      selectedIndex,
    };
  }

  const cryptoUnit = normalizeQuickVolumeCryptoUnit(
    key ? persisted.cryptoUnitByInstrument?.[key] : undefined,
    'usdt',
  );
  const slots =
    cryptoUnit === 'coin'
      ? resolveInstrumentSlots(
          persisted.cryptoSlotsCoinByInstrument,
          key,
          persisted.cryptoSlotsCoin ?? [...QUICK_VOLUME_CRYPTO_COIN_DEFAULT_SLOTS],
        )
      : resolveInstrumentSlots(
          persisted.cryptoSlotsUsdtByInstrument,
          key,
          persisted.cryptoSlotsUsdt ?? [...QUICK_VOLUME_CRYPTO_USDT_DEFAULT_SLOTS],
        );
  return { slots, selectedIndex, cryptoUnit };
}

/**
 * Сохраняет UI (слоты и выбор — по инструменту) и шлёт событие.
 * Если в state есть cryptoUnit — пишет крипто-слоты и единицу.
 */
export function saveQuickVolumeUiState(instrument: string, state: QuickVolumeUiState): void {
  const key = normalizeQuickVolumeInstrumentKey(instrument);
  const persisted = loadPersisted();
  const isCrypto = state.cryptoUnit === 'usdt' || state.cryptoUnit === 'coin';
  const selectedIndex =
    Number.isFinite(state.selectedIndex) &&
    state.selectedIndex >= 0 &&
    state.selectedIndex < QUICK_VOLUME_SLOT_COUNT
      ? Math.floor(state.selectedIndex)
      : defaultQuickVolumeUiState().selectedIndex;
  const selectedIndexByInstrument = { ...persisted.selectedIndexByInstrument };
  if (key) {
    selectedIndexByInstrument[key] = selectedIndex;
  }

  if (isCrypto) {
    const cryptoUnit = state.cryptoUnit!;
    const normalized = normalizeSlots(
      state.slots,
      cryptoUnit === 'coin'
        ? (persisted.cryptoSlotsCoin ?? [...QUICK_VOLUME_CRYPTO_COIN_DEFAULT_SLOTS])
        : (persisted.cryptoSlotsUsdt ?? [...QUICK_VOLUME_CRYPTO_USDT_DEFAULT_SLOTS]),
    );
    const cryptoSlotsUsdtByInstrument = { ...persisted.cryptoSlotsUsdtByInstrument };
    const cryptoSlotsCoinByInstrument = { ...persisted.cryptoSlotsCoinByInstrument };
    if (key) {
      if (cryptoUnit === 'usdt') {
        cryptoSlotsUsdtByInstrument[key] = normalized;
      } else {
        cryptoSlotsCoinByInstrument[key] = normalized;
      }
    }
    const cryptoUnitByInstrument = { ...persisted.cryptoUnitByInstrument };
    if (key) {
      cryptoUnitByInstrument[key] = cryptoUnit;
    }
    savePersisted({
      ...persisted,
      selectedIndexByInstrument,
      cryptoSlotsUsdtByInstrument,
      cryptoSlotsCoinByInstrument,
      cryptoUnitByInstrument,
    });
    notifyQuickVolumeChanged(key, resolveQuickVolume({ slots: normalized, selectedIndex }), cryptoUnit);
    return;
  }

  const slots = normalizeSlots(state.slots, persisted.slots);
  const slotsByInstrument = { ...persisted.slotsByInstrument };
  if (key) {
    slotsByInstrument[key] = slots;
  }
  savePersisted({
    ...persisted,
    /** Legacy `slots` не трогаем — seed для инструментов без своей записи. */
    slotsByInstrument,
    selectedIndexByInstrument,
  });
  notifyQuickVolumeChanged(key, resolveQuickVolume({ slots, selectedIndex }));
}

/**
 * Переключает USDT ↔ Coin для крипто-панели; слоты каждой единицы — по инструменту.
 */
export function toggleCryptoQuickVolumeUnit(instrument: string): QuickVolumeUiState {
  const key = normalizeQuickVolumeInstrumentKey(instrument);
  const persisted = loadPersisted();
  const defaults = defaultCryptoQuickVolumeUiState();
  const currentUnit = normalizeQuickVolumeCryptoUnit(
    key ? persisted.cryptoUnitByInstrument?.[key] : undefined,
    'usdt',
  );
  const nextUnit: QuickVolumeCryptoUnit = currentUnit === 'coin' ? 'usdt' : 'coin';
  const rawIndex = key ? Number(persisted.selectedIndexByInstrument[key]) : NaN;
  const selectedIndex =
    Number.isFinite(rawIndex) && rawIndex >= 0 && rawIndex < QUICK_VOLUME_SLOT_COUNT
      ? Math.floor(rawIndex)
      : defaults.selectedIndex;
  const cryptoUnitByInstrument = { ...persisted.cryptoUnitByInstrument };
  if (key) {
    cryptoUnitByInstrument[key] = nextUnit;
  }
  const slots =
    nextUnit === 'coin'
      ? resolveInstrumentSlots(
          persisted.cryptoSlotsCoinByInstrument,
          key,
          persisted.cryptoSlotsCoin ?? [...QUICK_VOLUME_CRYPTO_COIN_DEFAULT_SLOTS],
        )
      : resolveInstrumentSlots(
          persisted.cryptoSlotsUsdtByInstrument,
          key,
          persisted.cryptoSlotsUsdt ?? [...QUICK_VOLUME_CRYPTO_USDT_DEFAULT_SLOTS],
        );
  savePersisted({
    ...persisted,
    cryptoUnitByInstrument,
  });
  const next: QuickVolumeUiState = { slots, selectedIndex, cryptoUnit: nextUnit };
  notifyQuickVolumeChanged(key, resolveQuickVolume(next), nextUnit);
  return next;
}

/**
 * Текущий объём заявки для инструмента.
 */
export function readInstrumentQuickVolume(instrument: string): number {
  return resolveQuickVolume(loadQuickVolumeUiState(instrument));
}

/**
 * Пишет выбранный объём для инструмента (подгоняет nearest slot или selectedIndex).
 */
export function writeInstrumentQuickVolume(instrument: string, volume: number): void {
  if (!(Number.isFinite(volume) && volume > 0)) {
    return;
  }
  const ui = loadQuickVolumeUiState(instrument);
  const exact = ui.slots.findIndex((slot) => slot === volume);
  const selectedIndex = exact >= 0 ? exact : ui.selectedIndex;
  const slots = ui.slots.slice();
  if (exact < 0) {
    slots[selectedIndex] = Math.round(volume * 1000) / 1000;
  }
  saveQuickVolumeUiState(instrument, { slots, selectedIndex });
}

/**
 * Detail события смены объёма.
 */
export interface QuickVolumeChangedDetail {
  /** bare-тикер */
  instrument: string;
  /** Выбранный объём */
  volume: number;
  /** Единица для крипты */
  cryptoUnit?: QuickVolumeCryptoUnit;
}

/**
 * Уведомляет слушателей (график setQty, стаканы и т.д.).
 */
export function notifyQuickVolumeChanged(
  instrument: string,
  volume: number,
  cryptoUnit?: QuickVolumeCryptoUnit,
): void {
  if (typeof window === 'undefined') {
    return;
  }
  const detail: QuickVolumeChangedDetail = { instrument, volume, cryptoUnit };
  window.dispatchEvent(new CustomEvent(QUICK_VOLUME_CHANGED_EVENT, { detail }));
}

/**
 * Нормализует массив слотов до фиксированной длины.
 */
function normalizeSlots(raw: unknown, fallback: number[]): number[] {
  const defaults = fallback.length > 0 ? fallback : [...QUICK_VOLUME_DEFAULT_SLOTS];
  const slots = Array.isArray(raw)
    ? raw
        .map((v) => Number(v))
        .filter((v) => Number.isFinite(v) && v > 0)
        .slice(0, QUICK_VOLUME_SLOT_COUNT)
    : [];
  while (slots.length < QUICK_VOLUME_SLOT_COUNT) {
    slots.push(defaults[slots.length] ?? 1);
  }
  return slots;
}

/**
 * Карта instrument → слоты.
 */
function normalizeSlotsMap(
  raw: unknown,
  fallback: number[],
): Record<string, number[]> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out: Record<string, number[]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const instrument = normalizeQuickVolumeInstrumentKey(key);
    if (!instrument) continue;
    out[instrument] = normalizeSlots(value, fallback);
  }
  return out;
}
