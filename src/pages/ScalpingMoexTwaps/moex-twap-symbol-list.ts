// @ts-nocheck
import type { AlorServerSizeHit, AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import type { CexTwapSymbolListRow } from './cex-twap-symbol-list';
import { isServerTwapLive } from './server-twap-live';
import {
  passesSizeMinVolume,
  passesTwapMinDuration,
  passesTwapMinVolume,
  type SizeMinVolumeBySymbol,
  type TwapMinVolumeBySymbol,
} from './twap-filters';

/** Фильтры для левого списка MOEX TWAP. */
export interface MoexTwapSymbolListFilters {
  /** Мин. объём клипа TWAP по символу. */
  minVolumeBySymbol: TwapMinVolumeBySymbol;
  /** Мин. длительность серии, сек. */
  minDurationSec: number;
  /** Мин. объём size по символу. */
  sizeMinVolumeBySymbol: SizeMinVolumeBySymbol;
}

/** Вход сборки строк списка MOEX. */
export interface BuildMoexTwapSymbolListInput {
  /** Базовый список тикеров (экранный + extras). */
  symbols: readonly string[];
  /** Сырые TWAP. */
  items: readonly AlorServerTwapPattern[];
  /** Сырые sizes. */
  sizes: readonly AlorServerSizeHit[];
  /** Фильтры страницы. */
  filters: MoexTwapSymbolListFilters;
  /** Сейчас, ms. */
  nowMs: number;
}

/**
 * Строки левого списка: все известные тикеры + счётчики после фильтров.
 * last/change/turnover нет (MOEX day-stats не подключены) — колонки таблицы покажут «—».
 */
export function buildMoexTwapSymbolListRows(input: BuildMoexTwapSymbolListInput): CexTwapSymbolListRow[] {
  const { symbols, items, sizes, filters, nowMs } = input;
  const twapCounts = new Map<string, number>();
  const sizeCounts = new Map<string, number>();
  const liveSymbols = new Set<string>();

  for (const item of items) {
    const symbol = item.symbol.trim();
    if (!symbol) continue;
    if (!passesTwapMinVolume(item.volume, symbol, filters.minVolumeBySymbol)) continue;
    if (!passesTwapMinDuration(item.startTime, item.lastTime, filters.minDurationSec)) continue;
    twapCounts.set(symbol, (twapCounts.get(symbol) ?? 0) + 1);
    if (isServerTwapLive(item, nowMs)) liveSymbols.add(symbol);
  }

  for (const hit of sizes) {
    const symbol = hit.symbol.trim();
    if (!symbol) continue;
    if (
      !passesSizeMinVolume(hit.qty, symbol, filters.sizeMinVolumeBySymbol, {
        minPrice: hit.minPrice,
        maxPrice: hit.maxPrice,
      })
    ) {
      continue;
    }
    sizeCounts.set(symbol, (sizeCounts.get(symbol) ?? 0) + 1);
  }

  return symbols.map((symbol) => ({
    symbol,
    twapCount: twapCounts.get(symbol) ?? 0,
    sizeCount: sizeCounts.get(symbol) ?? 0,
    live: liveSymbols.has(symbol),
    lastPrice: null,
    changePercent: null,
    turnoverUsdt: null,
  }));
}
