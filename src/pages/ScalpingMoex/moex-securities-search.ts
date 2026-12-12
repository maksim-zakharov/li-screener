// @ts-nocheck
import { fetchAlorDirect } from '../../api/shared-ws/alor-md-shared-bridge';
import {
  isAlorTradingClosed,
  lookupMoexFortsSecurity,
} from '../../api/utils/moex-forts-securities-catalog';
import { buildAlorMdPublicBaseUrl } from '../../api/utils/moex-securities-cancellation';

export {
  ALOR_TRADING_STATUS_CLOSED,
  ALOR_TRADING_STATUS_NORMAL,
  isAlorTradingClosed,
  parseAlorTradingStatus,
} from '../../api/utils/moex-forts-securities-catalog';

/** Мета инструмента для гейта стакана (minstep + tradingStatus). */
export interface MoexSecurityOrderbookMeta {
  /** Шаг цены (minstep), null если нет */
  minstep: number | null;
  /** Alor `tradingStatus`, null если нет в ответе */
  tradingStatus: number | null;
  /** Торги закрыты (`tradingStatus === 18`) */
  tradingClosed: boolean;
}

/** Результат поиска инструмента MOEX для скальпинга. */
export interface MoexScalpingSecurity {
  /** Тикер (например `SBER`, `SiH6`, `CNYRUB_TOM`) */
  symbol: string;
  /** Короткое имя */
  shortname: string;
  /** Описание */
  description: string;
  /** Тип инструмента из MD */
  type: string;
}

/**
 * URL поиска подстроки в публичном MD (autocomplete).
 * Точный инструмент / minstep — через {@link lookupMoexFortsSecurity} (шлюз).
 */
export function buildMoexSecuritiesSearchUrl(query: string, limit = 40): string {
  const params = new URLSearchParams({
    limit: String(limit),
    exchange: 'MOEX',
  });
  const q = query.replace(/^MOEX:/i, '').trim();
  if (q) {
    params.set('query', q);
  }
  return `${buildAlorMdPublicBaseUrl()}/md/v2/Securities?${params.toString()}`;
}

/** Полный код (есть цифра/`-`/`_` или длина ≥4) — одиночный шлюз, не keystroke. */
function shouldTryExactGatewayLookup(query: string): boolean {
  return /[0-9._-]/.test(query) || query.length >= 4;
}

/**
 * Поиск инструментов MOEX: точный код → шлюз, иначе публичный MD autocomplete.
 */
export async function searchMoexSecurities(
  query: string,
  limit = 40,
): Promise<MoexScalpingSecurity[]> {
  const q = query.replace(/^MOEX:/i, '').trim();
  if (q.length < 1) {
    return [];
  }

  if (shouldTryExactGatewayLookup(q)) {
    const exact = await lookupMoexFortsSecurity(q);
    if (exact) {
      return [
        {
          symbol: exact.symbol.replace(/^MOEX:/i, ''),
          shortname: exact.shortname,
          description: exact.description,
          type: exact.type,
        },
      ];
    }
  }

  const res = await fetchAlorDirect(buildMoexSecuritiesSearchUrl(q, limit));
  if (!res.ok) {
    return [];
  }

  const rows = (await res.json()) as Record<string, unknown>[];
  const list = Array.isArray(rows) ? rows : [];
  const out: MoexScalpingSecurity[] = [];
  const seen = new Set<string>();

  for (const row of list) {
    const symbol = String(row.symbol ?? '').trim();
    if (!symbol || seen.has(symbol.toUpperCase())) {
      continue;
    }
    seen.add(symbol.toUpperCase());
    out.push({
      symbol,
      shortname: String(row.shortname ?? row.shortName ?? symbol),
      description: String(row.description ?? row.shortname ?? symbol),
      type: String(row.type ?? ''),
    });
    if (out.length >= limit) {
      break;
    }
  }

  return out;
}

/**
 * Парсит minstep из ответа MD Securities.
 */
export function parseMoexSecurityMinstep(row: Record<string, unknown> | null | undefined): number | null {
  if (row == null) return null;
  const raw = row.minstep ?? row.minStep ?? row.pricestep ?? row.priceStep;
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Загружает шаг цены (minstep) через одиночный шлюз `/alor/securities/MOEX/:symbol`.
 */
export async function fetchMoexSecurityMinstep(symbol: string): Promise<number | null> {
  const meta = await fetchMoexSecurityOrderbookMeta(symbol);
  return meta?.minstep ?? null;
}

/**
 * Свежий запрос Securities для стакана: minstep + `tradingStatus` (без устаревшего кэша).
 */
export async function fetchMoexSecurityOrderbookMeta(
  symbol: string,
): Promise<MoexSecurityOrderbookMeta | null> {
  const bare = symbol.replace(/^MOEX:/i, '').trim();
  if (!bare) return null;

  try {
    const row = await lookupMoexFortsSecurity(bare, { fresh: true });
    if (!row) return null;
    const tradingStatus =
      typeof row.tradingStatus === 'number' && Number.isFinite(row.tradingStatus)
        ? row.tradingStatus
        : null;
    return {
      minstep: row.minstep > 0 ? row.minstep : null,
      tradingStatus,
      tradingClosed: isAlorTradingClosed(tradingStatus),
    };
  } catch {
    return null;
  }
}
