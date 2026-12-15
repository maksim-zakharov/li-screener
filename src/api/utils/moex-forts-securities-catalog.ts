import { Exchange } from 'alor-api'
import { ensureAlorAccessToken } from '@/api/alor-client'
import { alorSharedRpc } from '@/api/shared-ws/alor-shared-bridge'

/** Alor MD `tradingStatus`: нормальная торговая сессия. */
export const ALOR_TRADING_STATUS_NORMAL = 17
/** Alor MD `tradingStatus`: торги закрыты. */
export const ALOR_TRADING_STATUS_CLOSED = 18

/** Описание инструмента MOEX FORTS. */
export interface MoexFortsSimpleSecurity {
  /** Тикер (bare `SI-12.26` или `MOEX:SI-12.26`) */
  symbol: string
  /** Короткое имя */
  shortname: string
  /** Описание */
  description: string
  /** Биржа */
  exchange: string
  /** Валюта */
  currency: string
  /** Минимальный шаг цены */
  minstep: number
  /** Тип инструмента */
  type: string
  /** Дата экспирации из MD (ISO), если есть */
  cancellation?: string
  /** Статус торгов Alor MD */
  tradingStatus?: number
}

const lookupCache = new Map<string, Promise<MoexFortsSimpleSecurity | null>>()

/**
 * Парсит `tradingStatus` из ответа MD Securities.
 */
export function parseAlorTradingStatus(row: Record<string, unknown> | null | undefined): number | null {
  if (row == null) {
    return null
  }
  const raw = row.tradingStatus ?? row.TradingStatus
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10)
  return Number.isFinite(n) ? n : null
}

/**
 * Торги закрыты по Alor MD (`tradingStatus === 18`).
 */
export function isAlorTradingClosed(tradingStatus: number | null | undefined): boolean {
  return tradingStatus === ALOR_TRADING_STATUS_CLOSED
}

function rowToBareSimple(row: Record<string, unknown>): MoexFortsSimpleSecurity | null {
  const bare = String(row.symbol ?? '').trim()
  if (!bare) {
    return null
  }
  const minstepRaw = row.minstep ?? row.minStep ?? row.pricestep
  const minstep = typeof minstepRaw === 'number' ? minstepRaw : Number.parseFloat(String(minstepRaw ?? ''))
  const cancellation = row.cancellation != null ? String(row.cancellation) : undefined
  const tradingStatus = parseAlorTradingStatus(row)
  return {
    symbol: bare,
    shortname: String(row.shortname ?? row.shortName ?? bare),
    description: String(row.description ?? row.shortname ?? bare),
    exchange: 'MOEX',
    currency: String(row.currency ?? 'RUB'),
    minstep: Number.isFinite(minstep) && minstep > 0 ? minstep : 0.01,
    type: String(row.type ?? ''),
    cancellation,
    ...(tradingStatus != null ? { tradingStatus } : {}),
  }
}

async function fetchMoexFortsSecurityRow(bare: string): Promise<Record<string, unknown> | null> {
  const shared = alorSharedRpc<Record<string, unknown>>('getSecurity', {
    symbol: bare,
    exchange: 'MOEX',
  })
  if (shared) {
    try {
      const row = await shared
      if (row && typeof row === 'object') {
        return row
      }
    } catch {
      // fall through → tab API
    }
  }

  try {
    const api = await ensureAlorAccessToken()
    const row = (await api.instruments.getSecurityByExchangeAndSymbol({
      symbol: bare,
      exchange: Exchange.MOEX,
      format: 'Simple',
    })) as Record<string, unknown>
    return row && typeof row === 'object' ? row : null
  } catch {
    return null
  }
}

/**
 * Точный инструмент MOEX — Alor SharedWorker / REST.
 * Нужен для `cancellation` (экспирация SI-12.26 и др.).
 */
export async function lookupMoexFortsSecurity(
  symbol: string,
  options?: { fresh?: boolean },
): Promise<MoexFortsSimpleSecurity | null> {
  const hadPrefix = /^MOEX:/i.test(symbol)
  const bare = symbol.replace(/^MOEX:/i, '').trim()
  if (!bare) {
    return null
  }

  const cacheKey = bare.toUpperCase()
  const load = (): Promise<MoexFortsSimpleSecurity | null> =>
    fetchMoexFortsSecurityRow(bare)
      .then((row) => (row ? rowToBareSimple(row) : null))
      .catch(() => null)

  let pending: Promise<MoexFortsSimpleSecurity | null>
  if (options?.fresh) {
    pending = load()
    lookupCache.set(cacheKey, pending)
  } else {
    const cached = lookupCache.get(cacheKey)
    if (cached) {
      pending = cached
    } else {
      pending = load()
      lookupCache.set(cacheKey, pending)
    }
  }

  const row = await pending
  if (!row) {
    return null
  }
  if (hadPrefix) {
    return { ...row, symbol: `MOEX:${bare}` }
  }
  return row
}

/** Сброс кэша lookup (для тестов). */
export function resetMoexFortsSecuritiesCatalogCache(): void {
  lookupCache.clear()
}
