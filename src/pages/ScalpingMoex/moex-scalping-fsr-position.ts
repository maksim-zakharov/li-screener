// @ts-nocheck
import { normalizeFsrBareTicker } from '../../trade/fsr-trade/fsr-broker-symbol';
import type { FsrPositionDto } from '../../trade/fsr-trade/fsr-trade.types';
import {
  moexScalpingPositionMatchesSymbol,
  type MoexScalpingBookPosition,
} from './moex-scalping-positions';

/**
 * Позиция FSR → футер стакана (по тикеру вотчлиста).
 */
export function mapFsrPositionToMoexScalpingBook(
  row: FsrPositionDto,
  watchSymbol: string,
): MoexScalpingBookPosition | null {
  const bare = normalizeFsrBareTicker(row.ticker);
  if (!bare || !moexScalpingPositionMatchesSymbol(bare, watchSymbol)) {
    return null;
  }
  const qty = Math.abs(Number(row.qty));
  if (!(qty > 0)) return null;
  const avg = Number(row.price);
  return {
    symbol: bare,
    side: String(row.side).toLowerCase() === 'sell' ? 'sell' : 'buy',
    qty,
    avgPrice: Number.isFinite(avg) && avg > 0 ? avg : null,
    moexScale: null,
    asset: 'RUB',
  };
}

/**
 * Первая FSR-позиция по тикеру из списка account WS.
 */
export function findFsrBookPositionForSymbol(
  positions: readonly FsrPositionDto[],
  watchSymbol: string,
): MoexScalpingBookPosition | null {
  for (const row of positions) {
    const mapped = mapFsrPositionToMoexScalpingBook(row, watchSymbol);
    if (mapped) return mapped;
  }
  return null;
}
