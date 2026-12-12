// @ts-nocheck
import type {
  AlorServerSizeHit,
  AlorServerSizeUpdate,
} from '../../api/private-ws/alor-moex.ws-client';

/**
 * Стабильный ключ size-хита.
 */
export function serverSizeHitKey(hit: Pick<AlorServerSizeHit, 'symbol' | 'side' | 'timeMs' | 'qty'>): string {
  return `${hit.symbol}:${hit.side}:${hit.timeMs}:${hit.qty}`;
}

/**
 * Добавляет инкремент sizes (дедуп по ключу).
 */
export function mergeSizeUpdate(
  prev: readonly AlorServerSizeHit[],
  update: AlorServerSizeUpdate,
): AlorServerSizeHit[] {
  const seen = new Set(prev.map((hit) => serverSizeHitKey(hit)));
  const next = [...prev];
  for (const item of update.items) {
    const hit: AlorServerSizeHit = { ...item, symbol: update.symbol };
    const key = serverSizeHitKey(hit);
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(hit);
  }
  next.sort((a, b) => a.timeMs - b.timeMs || a.symbol.localeCompare(b.symbol) || a.side.localeCompare(b.side));
  return next;
}
