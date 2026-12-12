// @ts-nocheck
import type {
  AlorServerIceLevel,
  AlorServerSizeHit,
  AlorServerTwapPattern,
} from '../../api/private-ws/alor-moex.ws-client';

/**
 * Лимиты фронтового стора CEX TWAP/sizes/ices.
 * Полный день на клиенте не копим — иначе вкладка деградирует.
 */
export const CEX_SERVER_SIZES_MAX_PER_SYMBOL = 100;
export const CEX_SERVER_SIZES_MAX_TOTAL = 1_500;
export const CEX_SERVER_TWAPS_MAX_PER_SYMBOL = 100;
export const CEX_SERVER_TWAPS_MAX_TOTAL = 1_500;

/**
 * Оставляет newest sizes: сначала per-symbol, затем общий потолок.
 */
export function trimServerSizes(
  sizes: readonly AlorServerSizeHit[],
  maxPerSymbol: number = CEX_SERVER_SIZES_MAX_PER_SYMBOL,
  maxTotal: number = CEX_SERVER_SIZES_MAX_TOTAL,
): AlorServerSizeHit[] {
  if (sizes.length === 0) return [];
  const perSymbol = Math.max(1, maxPerSymbol);
  const total = Math.max(1, maxTotal);

  const bySymbol = new Map<string, AlorServerSizeHit[]>();
  for (const hit of sizes) {
    const key = hit.symbol.trim().toUpperCase() || '_';
    const bucket = bySymbol.get(key);
    if (bucket) bucket.push(hit);
    else bySymbol.set(key, [hit]);
  }

  const trimmed: AlorServerSizeHit[] = [];
  for (const bucket of bySymbol.values()) {
    if (bucket.length <= perSymbol) {
      trimmed.push(...bucket);
      continue;
    }
    bucket.sort((a, b) => b.timeMs - a.timeMs);
    trimmed.push(...bucket.slice(0, perSymbol));
  }

  if (trimmed.length <= total) {
    trimmed.sort((a, b) => a.timeMs - b.timeMs || a.symbol.localeCompare(b.symbol));
    return trimmed;
  }

  trimmed.sort((a, b) => b.timeMs - a.timeMs);
  const capped = trimmed.slice(0, total);
  capped.sort((a, b) => a.timeMs - b.timeMs || a.symbol.localeCompare(b.symbol));
  return capped;
}

/**
 * Оставляет TWAP: active без лимита per-symbol, finished — newest; затем общий потолок.
 */
export function trimServerTwapPatterns(
  items: readonly AlorServerTwapPattern[],
  maxPerSymbol: number = CEX_SERVER_TWAPS_MAX_PER_SYMBOL,
  maxTotal: number = CEX_SERVER_TWAPS_MAX_TOTAL,
): AlorServerTwapPattern[] {
  if (items.length === 0) return [];
  const perSymbol = Math.max(1, maxPerSymbol);
  const total = Math.max(1, maxTotal);

  const bySymbol = new Map<string, AlorServerTwapPattern[]>();
  for (const item of items) {
    const key = item.symbol.trim().toUpperCase() || '_';
    const bucket = bySymbol.get(key);
    if (bucket) bucket.push(item);
    else bySymbol.set(key, [item]);
  }

  const trimmed: AlorServerTwapPattern[] = [];
  for (const bucket of bySymbol.values()) {
    const active = bucket.filter((item) => item.active);
    const finished = bucket.filter((item) => !item.active);
    finished.sort((a, b) => b.lastTime - a.lastTime);
    const finishedKeep = Math.max(0, perSymbol - active.length);
    trimmed.push(...active, ...finished.slice(0, finishedKeep));
  }

  if (trimmed.length <= total) {
    trimmed.sort((a, b) => a.startTime - b.startTime || a.symbol.localeCompare(b.symbol));
    return trimmed;
  }

  const active = trimmed.filter((item) => item.active);
  const finished = trimmed.filter((item) => !item.active);
  finished.sort((a, b) => b.lastTime - a.lastTime);
  const finishedBudget = Math.max(0, total - active.length);
  const capped = [...active, ...finished.slice(0, finishedBudget)];
  capped.sort((a, b) => a.startTime - b.startTime || a.symbol.localeCompare(b.symbol));
  return capped;
}

/**
 * На CEX TWAP-странице в списках нужны только active ice — finished не копим.
 */
export function keepActiveServerIces(items: readonly AlorServerIceLevel[]): AlorServerIceLevel[] {
  return items.filter((item) => item.active);
}
