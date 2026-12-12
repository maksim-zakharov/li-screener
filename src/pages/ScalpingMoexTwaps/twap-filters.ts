// @ts-nocheck
import {
  CHART_ICE_BACKEND_SYMBOLS,
  serverIceMinVolume,
  SERVER_ICE_MIN_VOLUME_SI,
  usesStockNotionalRUB,
} from '../../components/TWChart/modules/chart-ice-constants/chart-ice-constants';
import { SCALPING_TWAP_SYMBOLS } from './twap-chart-algos';
import { stockLotSize } from './stock-lotsizes';

/** Серверный порог size для акций IMOEX, ₽ (qty × lotsize × price). */
export const SERVER_SIZE_MIN_NOTIONAL_STOCK_RUB = 500_000;

const STORAGE_KEY_MIN_VOLUME = 'scalping-moex-twaps-min-volume';
const STORAGE_KEY_MIN_DURATION = 'scalping-moex-twaps-min-duration-sec';
const STORAGE_KEY_SIZE_MIN_VOLUME = 'scalping-moex-sizes-min-volume';
/** Новый ключ: карта порогов ice по символу. */
const STORAGE_KEY_ICE_MIN_VOLUME_BY_SYMBOL = 'scalping-moex-ices-min-volume-by-symbol';
/** Legacy: один порог (SI). */
const STORAGE_KEY_ICE_MIN_VOLUME = 'scalping-moex-ices-min-volume';

/** Минимальный объём клипа TWAP по символу (0 = без фильтра). */
export type TwapMinVolumeBySymbol = Record<string, number>;

/** Минимальный объём size по символу (0 = серверный порог). */
export type SizeMinVolumeBySymbol = Record<string, number>;

/** Минимальный объём ice по символу (0 = серверный порог тикера). */
export type IceMinVolumeBySymbol = Record<string, number>;

/**
 * Серверный порог size: акции 500 к ₽, CNY 1к лотов, остальное 100 лотов.
 * Локально (без twap-transfers), чтобы unit-тесты не тянули store/FSR.
 */
export function serverSizeMinVolume(symbol: string): number {
  const upper = String(symbol).trim().toUpperCase();
  if (usesStockNotionalRUB(upper)) {
    return SERVER_SIZE_MIN_NOTIONAL_STOCK_RUB;
  }
  if (upper.includes('CNY')) {
    return 1000;
  }
  return 100;
}

/**
 * Номинал size-хита в ₽ (qty × lotsize × средняя цена min/max).
 */
export function sizeHitNotionalRUB(
  qty: number,
  minPrice?: number,
  maxPrice?: number,
  lotSize = 1,
): number {
  if (!(qty > 0)) return 0;
  const lo = Number.isFinite(minPrice) && (minPrice as number) > 0 ? (minPrice as number) : 0;
  const hi = Number.isFinite(maxPrice) && (maxPrice as number) > 0 ? (maxPrice as number) : 0;
  const price = lo > 0 && hi > 0 ? (lo + hi) / 2 : lo || hi;
  const lot = Number.isFinite(lotSize) && lotSize > 0 ? lotSize : 1;
  return price > 0 ? qty * lot * price : 0;
}

/**
 * Порог «крупной» для цвета маркера: фильтр пользователя, если он выше серверного, иначе сервер.
 * Сделка ≥ 2× этого порога — «очень крупная».
 * CEX (номинал USDT) без серверного лотового порога: только фильтр пользователя.
 */
export function largeTradeColorBaseline(symbol: string, userMin = 0): number {
  const upper = String(symbol).trim().toUpperCase();
  const cex =
    upper.startsWith('ASTER:') ||
    upper.startsWith('BINANCE:') ||
    upper.startsWith('BYBIT:') ||
    upper.startsWith('GATE:') ||
    upper.startsWith('BITGET:') ||
    upper.startsWith('HYPERLIQUID:');
  if (cex) return userMin > 0 ? userMin : 0;
  const colon = upper.lastIndexOf(':');
  const key = colon >= 0 ? upper.slice(colon + 1) : upper;
  const server = serverSizeMinVolume(key);
  return userMin > server ? userMin : server;
}

/** @deprecated используйте serverIceMinVolume(symbol); SI-порог. */
export const SERVER_ICE_MIN_VOLUME = SERVER_ICE_MIN_VOLUME_SI;

export { serverIceMinVolume };

/**
 * Алфавитный порядок тикеров в фильтрах (без учёта регистра, числа как числа).
 */
export function sortTwapFilterSymbols(symbols: readonly string[]): string[] {
  return [...symbols].sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }));
}

/**
 * Пустые фильтры (по всем символам 0).
 */
export function emptyTwapMinVolumes(): TwapMinVolumeBySymbol {
  const map: TwapMinVolumeBySymbol = {};
  for (const symbol of SCALPING_TWAP_SYMBOLS) {
    map[symbol] = 0;
  }
  return map;
}

/**
 * Читает минимальные объёмы из localStorage.
 */
export function readTwapMinVolumes(): TwapMinVolumeBySymbol {
  const defaults = emptyTwapMinVolumes();
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MIN_VOLUME);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
    const result = { ...defaults };
    for (const [symbol, value] of Object.entries(parsed as Record<string, unknown>)) {
      const num = typeof value === 'number' ? value : Number(value);
      result[symbol] = Number.isFinite(num) && num > 0 ? num : 0;
    }
    return result;
  } catch {
    return defaults;
  }
}

/**
 * Сохраняет минимальные объёмы в localStorage.
 */
export function writeTwapMinVolumes(values: TwapMinVolumeBySymbol): void {
  try {
    const normalized = emptyTwapMinVolumes();
    for (const [symbol, value] of Object.entries(values)) {
      const num = Number(value);
      normalized[symbol] = Number.isFinite(num) && num > 0 ? num : 0;
    }
    localStorage.setItem(STORAGE_KEY_MIN_VOLUME, JSON.stringify(normalized));
  } catch {
    // ignore
  }
}

/**
 * Читает мин. длительность TWAP в секундах (0 = без фильтра).
 */
export function readTwapMinDurationSec(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MIN_DURATION);
    if (!raw) return 0;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

/**
 * Сохраняет мин. длительность TWAP в секундах.
 */
export function writeTwapMinDurationSec(sec: number): void {
  try {
    const value = Number.isFinite(sec) && sec > 0 ? sec : 0;
    if (value > 0) {
      localStorage.setItem(STORAGE_KEY_MIN_DURATION, String(value));
    } else {
      localStorage.removeItem(STORAGE_KEY_MIN_DURATION);
    }
  } catch {
    // ignore
  }
}

/**
 * Длительность TWAP в ms: lastTime − startTime (не меньше 0).
 */
export function twapDurationMs(startTime: number, lastTime: number): number {
  if (!(startTime > 0) || !(lastTime > 0)) return 0;
  return Math.max(0, lastTime - startTime);
}

/**
 * Есть ли хотя бы один активный порог объёма (> 0).
 */
export function hasActiveTwapMinVolumeFilter(values: TwapMinVolumeBySymbol): boolean {
  return Object.values(values).some((value) => (value ?? 0) > 0);
}

/**
 * Есть ли активный фильтр длительности.
 */
export function hasActiveTwapMinDurationFilter(minDurationSec: number): boolean {
  return Number.isFinite(minDurationSec) && minDurationSec > 0;
}

/**
 * Есть ли любой активный фильтр TWAP.
 */
export function hasActiveTwapFilters(minVolumeBySymbol: TwapMinVolumeBySymbol, minDurationSec: number): boolean {
  return hasActiveTwapMinVolumeFilter(minVolumeBySymbol) || hasActiveTwapMinDurationFilter(minDurationSec);
}

/**
 * Пустые фильтры sizes.
 */
export function emptySizeMinVolumes(): SizeMinVolumeBySymbol {
  const map: SizeMinVolumeBySymbol = {};
  for (const symbol of SCALPING_TWAP_SYMBOLS) {
    map[symbol] = 0;
  }
  return map;
}

/**
 * Читает мин. объёмы sizes из localStorage.
 */
export function readSizeMinVolumes(): SizeMinVolumeBySymbol {
  const defaults = emptySizeMinVolumes();
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SIZE_MIN_VOLUME);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
    const result = { ...defaults };
    for (const [symbol, value] of Object.entries(parsed as Record<string, unknown>)) {
      const num = typeof value === 'number' ? value : Number(value);
      result[symbol] = Number.isFinite(num) && num > 0 ? num : 0;
    }
    return result;
  } catch {
    return defaults;
  }
}

/**
 * Сохраняет мин. объёмы sizes.
 */
export function writeSizeMinVolumes(values: SizeMinVolumeBySymbol): void {
  try {
    const normalized = emptySizeMinVolumes();
    for (const [symbol, value] of Object.entries(values)) {
      const num = Number(value);
      normalized[symbol] = Number.isFinite(num) && num > 0 ? num : 0;
    }
    localStorage.setItem(STORAGE_KEY_SIZE_MIN_VOLUME, JSON.stringify(normalized));
  } catch {
    // ignore
  }
}

/**
 * Есть ли активный фильтр sizes выше серверного порога.
 */
export function hasActiveSizeMinVolumeFilter(values: SizeMinVolumeBySymbol): boolean {
  return Object.values(values).some((value) => (value ?? 0) > 0);
}

/**
 * Проходит ли size фильтр мин. объёма (0 = только серверный порог уже применён).
 * Для акций порог пользователя — в ₽ (qty × lotsize × цена).
 */
export function passesSizeMinVolume(
  qty: number,
  symbol: string,
  minBySymbol: SizeMinVolumeBySymbol,
  prices?: { minPrice?: number; maxPrice?: number },
): boolean {
  const min = minBySymbol[symbol] ?? 0;
  if (!(min > 0)) return true;
  if (usesStockNotionalRUB(symbol)) {
    return sizeHitNotionalRUB(qty, prices?.minPrice, prices?.maxPrice, stockLotSize(symbol)) >= min;
  }
  return Number.isFinite(qty) && qty >= min;
}

/**
 * Пустые фильтры ice (только тикеры с серверным ice).
 */
export function emptyIceMinVolumes(): IceMinVolumeBySymbol {
  const map: IceMinVolumeBySymbol = {};
  for (const symbol of CHART_ICE_BACKEND_SYMBOLS) {
    map[symbol] = 0;
  }
  return map;
}

/**
 * Читает мин. объёмы ice по символу (0 = серверный порог тикера).
 * Миграция: старый скаляр → порог SI-12.26.
 */
export function readIceMinVolumes(): IceMinVolumeBySymbol {
  const defaults = emptyIceMinVolumes();
  try {
    const rawMap = localStorage.getItem(STORAGE_KEY_ICE_MIN_VOLUME_BY_SYMBOL);
    if (rawMap) {
      const parsed = JSON.parse(rawMap) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const result = { ...defaults };
        for (const symbol of CHART_ICE_BACKEND_SYMBOLS) {
          const value = (parsed as Record<string, unknown>)[symbol];
          const num = typeof value === 'number' ? value : Number(value);
          result[symbol] = Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
        }
        return result;
      }
    }
    const legacy = localStorage.getItem(STORAGE_KEY_ICE_MIN_VOLUME);
    if (legacy) {
      const num = Number(legacy);
      if (Number.isFinite(num) && num > 0) {
        defaults['SI-12.26'] = Math.floor(num);
      }
    }
    return defaults;
  } catch {
    return defaults;
  }
}

/**
 * Сохраняет мин. объёмы ice по символу.
 */
export function writeIceMinVolumes(values: IceMinVolumeBySymbol): void {
  try {
    const normalized = emptyIceMinVolumes();
    for (const symbol of CHART_ICE_BACKEND_SYMBOLS) {
      const num = Number(values[symbol]);
      normalized[symbol] = Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
    }
    localStorage.setItem(STORAGE_KEY_ICE_MIN_VOLUME_BY_SYMBOL, JSON.stringify(normalized));
    localStorage.removeItem(STORAGE_KEY_ICE_MIN_VOLUME);
  } catch {
    // ignore
  }
}

/**
 * Есть ли активный фильтр ice выше серверного порога (по любому тикеру).
 */
export function hasActiveIceMinVolumeFilter(values: IceMinVolumeBySymbol | number): boolean {
  if (typeof values === 'number') {
    return Number.isFinite(values) && values > 0;
  }
  return CHART_ICE_BACKEND_SYMBOLS.some((symbol) => (values[symbol] ?? 0) > 0);
}

/**
 * Эффективный порог ice для списка/графика (0 → серверный порог тикера).
 */
export function effectiveIceMinVolume(minVolume: number, symbol: string = 'SI-12.26'): number {
  if (Number.isFinite(minVolume) && minVolume > 0) return Math.floor(minVolume);
  return serverIceMinVolume(symbol);
}

/**
 * Проходит ли ice фильтр мин. объёма (0 = серверный порог тикера).
 * Для акций порог — в ₽ (volume × lotsize × price).
 */
export function passesIceMinVolume(
  volume: number,
  minVolume: number,
  symbol: string = 'SI-12.26',
  price = 0,
): boolean {
  const min = effectiveIceMinVolume(minVolume, symbol);
  if (usesStockNotionalRUB(symbol)) {
    const lot = stockLotSize(symbol);
    return Number.isFinite(volume) && Number.isFinite(price) && volume * lot * price >= min;
  }
  return Number.isFinite(volume) && volume >= min;
}

/**
 * Есть ли любой активный фильтр на странице Twaps & Sizes.
 */
export function hasActiveTwapOrSizeFilters(
  minVolumeBySymbol: TwapMinVolumeBySymbol,
  minDurationSec: number,
  sizeMinVolumeBySymbol: SizeMinVolumeBySymbol,
  iceMinVolumeBySymbol: IceMinVolumeBySymbol | number = 0,
): boolean {
  return (
    hasActiveTwapFilters(minVolumeBySymbol, minDurationSec) ||
    hasActiveSizeMinVolumeFilter(sizeMinVolumeBySymbol) ||
    hasActiveIceMinVolumeFilter(iceMinVolumeBySymbol)
  );
}

/**
 * Проходит ли паттерн фильтр минимального объёма.
 */
export function passesTwapMinVolume(volume: number, symbol: string, minBySymbol: TwapMinVolumeBySymbol): boolean {
  const min = minBySymbol[symbol] ?? 0;
  if (!(min > 0)) return true;
  return Number.isFinite(volume) && volume >= min;
}

/**
 * Проходит ли паттерн фильтр мин. длительности (сек).
 */
export function passesTwapMinDuration(startTime: number, lastTime: number, minDurationSec: number): boolean {
  if (!(minDurationSec > 0)) return true;
  const durationMs = twapDurationMs(startTime, lastTime);
  return durationMs >= minDurationSec * 1000;
}
