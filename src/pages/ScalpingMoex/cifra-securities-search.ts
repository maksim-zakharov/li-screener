// @ts-nocheck
import { cifraService } from '../../api/common/cex/cifra/cifra.service';
import type { MoexScalpingSecurity } from './moex-securities-search';
import { searchMoexSecurities } from './moex-securities-search';

/** Префикс тикера Цифры в вотчлисте скальпинга MOEX. */
export const CIFRA_SCALPING_PREFIX = 'CIFRA:';

/** Источник результата поиска. */
export type ScalpingMoexSearchSource = 'moex' | 'cifra';

/** Результат поиска с пометкой площадки. */
export interface ScalpingMoexSearchResult extends MoexScalpingSecurity {
  /** Источник каталога */
  source: ScalpingMoexSearchSource;
  /** Значение для вотчлиста (`SBER` или `CIFRA:SBER`) */
  watchSymbol: string;
}

/**
 * Тикер вотчлиста относится к Цифре.
 */
export function isCifraScalpingSymbol(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith(CIFRA_SCALPING_PREFIX);
}

/**
 * Снимает префикс `CIFRA:` (если есть).
 */
export function stripCifraScalpingPrefix(symbol: string): string {
  const trimmed = symbol.trim();
  if (trimmed.toUpperCase().startsWith(CIFRA_SCALPING_PREFIX)) {
    return trimmed.slice(CIFRA_SCALPING_PREFIX.length).trim();
  }
  return trimmed;
}

/**
 * Собирает watch-символ Цифры.
 */
export function toCifraScalpingSymbol(bareSymbol: string): string {
  const bare = stripCifraScalpingPrefix(bareSymbol).trim();
  if (!bare) return '';
  return `${CIFRA_SCALPING_PREFIX}${bare}`;
}

/**
 * Фильтрует каталог Цифры по подстроке (symbol / contract).
 */
export function filterCifraTickersForSearch(
  tickers: Array<{ symbol?: string; contract?: string }>,
  query: string,
  limit = 40,
): ScalpingMoexSearchResult[] {
  const raw = query.trim();
  const cifraOnly = raw.toUpperCase().startsWith(CIFRA_SCALPING_PREFIX);
  const q = stripCifraScalpingPrefix(raw).toUpperCase();
  if (q.length < 1 && !cifraOnly) {
    return [];
  }

  const out: ScalpingMoexSearchResult[] = [];
  const seen = new Set<string>();
  for (const row of tickers) {
    const symbol = String(row.symbol ?? row.contract ?? '').trim();
    if (!symbol) continue;
    const upper = symbol.toUpperCase();
    if (seen.has(upper)) continue;
    if (
      q.length > 0 &&
      !upper.includes(q) &&
      !String(row.contract ?? '')
        .toUpperCase()
        .includes(q)
    ) {
      continue;
    }
    seen.add(upper);
    out.push({
      symbol,
      shortname: symbol,
      description: String(row.contract ?? symbol),
      type: 'cifra',
      source: 'cifra',
      watchSymbol: toCifraScalpingSymbol(symbol),
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Поиск: Alor MD + каталог Цифры параллельно.
 */
export async function searchScalpingMoexSecurities(query: string, limit = 40): Promise<ScalpingMoexSearchResult[]> {
  const raw = query.trim();
  if (raw.length < 1) {
    return [];
  }

  const cifraOnly = raw.toUpperCase().startsWith(CIFRA_SCALPING_PREFIX);
  const bare = stripCifraScalpingPrefix(raw);

  const [moexRows, cifraTickers] = await Promise.all([
    cifraOnly ? Promise.resolve([]) : searchMoexSecurities(bare, limit).catch(() => []),
    cifraService.getTickers().catch(() => []),
  ]);

  const cifraRows = filterCifraTickersForSearch(cifraTickers, raw, limit);
  const moexMapped: ScalpingMoexSearchResult[] = moexRows.map((row) => ({
    ...row,
    source: 'moex' as const,
    watchSymbol: row.symbol,
  }));

  if (cifraOnly) {
    return cifraRows;
  }

  // Цифра сверху при явном совпадении, иначе MOEX + Cifra.
  return [...cifraRows, ...moexMapped].slice(0, limit * 2);
}
