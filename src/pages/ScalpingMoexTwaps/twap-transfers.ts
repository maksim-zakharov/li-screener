// @ts-nocheck
import type { AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import { serverTwapPatternKey } from './server-twap-telegram';

/** Допуск по времени старта для пары «перелив», ms. */
export const TWAP_TRANSFER_START_TOLERANCE_MS = 60_000;

/** Относительный допуск по объёму клипа (как на сервере TWAP). */
export const TWAP_TRANSFER_VOLUME_TOLERANCE = 0.02;

/** Валютная группа инструмента для переливов. */
export type TwapTransferCurrencyGroup = 'cny' | 'usd';

/** Парный TWAP в переливе. */
export interface TwapTransferPeer {
  /** Тикер парного TWAP */
  symbol: string;
  /** Сторона парного TWAP */
  side: string;
  /** Ключ парного паттерна */
  key: string;
  /** Разница стартов, ms */
  startDeltaMs: number;
}

/**
 * Валютная группа тикера: переливы только внутри cny или внутри usd.
 */
export function resolveTwapTransferCurrencyGroup(symbol: string): TwapTransferCurrencyGroup | null {
  const upper = String(symbol).trim().toUpperCase();
  if (!upper) {
    return null;
  }
  if (upper === 'USDRUBF' || upper.startsWith('SI-') || upper.startsWith('USD')) {
    return 'usd';
  }
  if (upper === 'CNYRUBF' || upper.startsWith('CNY') || upper.includes('CNYRUB')) {
    return 'cny';
  }
  return null;
}

/**
 * Можно ли считать перелив между двумя тикерами (одна валютная группа).
 */
export function canTwapTransferBetweenSymbols(symbolA: string, symbolB: string): boolean {
  const groupA = resolveTwapTransferCurrencyGroup(symbolA);
  const groupB = resolveTwapTransferCurrencyGroup(symbolB);
  return groupA != null && groupA === groupB;
}

/**
 * Нормализует сторону к buy/sell.
 */
export function normalizeTwapSide(side: string): 'buy' | 'sell' {
  return String(side).toLowerCase() === 'sell' ? 'sell' : 'buy';
}

/**
 * Сравнивает объёмы клипов с относительным допуском.
 */
export function volumesMatchForTransfer(a: number, b: number, relativeTolerance = TWAP_TRANSFER_VOLUME_TOLERANCE): boolean {
  if (!(a > 0) || !(b > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return false;
  const max = Math.max(a, b);
  return Math.abs(a - b) / max <= relativeTolerance;
}

/**
 * Проверяет, образуют ли два TWAP перелив (разные тикеры одной валютной группы,
 * противоположные стороны, близкий объём и старт).
 */
export function isTwapTransferPair(
  a: Pick<AlorServerTwapPattern, 'symbol' | 'side' | 'volume' | 'startTime'>,
  b: Pick<AlorServerTwapPattern, 'symbol' | 'side' | 'volume' | 'startTime'>,
  startToleranceMs = TWAP_TRANSFER_START_TOLERANCE_MS,
  volumeTolerance = TWAP_TRANSFER_VOLUME_TOLERANCE,
): boolean {
  if (a.symbol === b.symbol) return false;
  if (!canTwapTransferBetweenSymbols(a.symbol, b.symbol)) return false;
  if (normalizeTwapSide(a.side) === normalizeTwapSide(b.side)) return false;
  if (!volumesMatchForTransfer(a.volume, b.volume, volumeTolerance)) return false;
  if (!(a.startTime > 0) || !(b.startTime > 0)) return false;
  return Math.abs(a.startTime - b.startTime) <= startToleranceMs;
}

/**
 * Строит карту ключ TWAP → лучший парный перелив (минимальный |Δstart|).
 */
export function buildTwapTransferMap(
  items: readonly AlorServerTwapPattern[],
  startToleranceMs = TWAP_TRANSFER_START_TOLERANCE_MS,
  volumeTolerance = TWAP_TRANSFER_VOLUME_TOLERANCE,
): Map<string, TwapTransferPeer> {
  const result = new Map<string, TwapTransferPeer>();
  const n = items.length;
  for (let i = 0; i < n; i += 1) {
    const a = items[i];
    const aKey = serverTwapPatternKey(a);
    for (let j = i + 1; j < n; j += 1) {
      const b = items[j];
      if (!isTwapTransferPair(a, b, startToleranceMs, volumeTolerance)) continue;
      const bKey = serverTwapPatternKey(b);
      const startDeltaMs = Math.abs(a.startTime - b.startTime);
      const prevA = result.get(aKey);
      if (!prevA || startDeltaMs < prevA.startDeltaMs) {
        result.set(aKey, {
          symbol: b.symbol,
          side: normalizeTwapSide(b.side),
          key: bKey,
          startDeltaMs,
        });
      }
      const prevB = result.get(bKey);
      if (!prevB || startDeltaMs < prevB.startDeltaMs) {
        result.set(bKey, {
          symbol: a.symbol,
          side: normalizeTwapSide(a.side),
          key: aKey,
          startDeltaMs,
        });
      }
    }
  }
  return result;
}
