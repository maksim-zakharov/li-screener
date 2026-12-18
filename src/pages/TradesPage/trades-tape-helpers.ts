import type { AlorMoexAlltrade } from '@/ClusterChart/alor-moex-types'
import {
  compareAggregatedTradeRowsDesc,
  type AggregatedTradeRow,
  type RawTradePrint,
} from '@/pages/TradesPage/aggregate-trades'
import {
  parseAlorAlltradesJsonText,
} from '@/ClusterChart/deps/api/alor-alltrade-map'

/** Размер REST-чанка при загрузке дня (newest-first), мс. */
export const TRADES_DAY_FETCH_CHUNK_MS = 30 * 60 * 1000

/** База Alor MD REST. */
export const ALOR_MD_BASE = 'https://api.alor.ru'

/** Размер страницы Alor REST alltrades (`take`). */
export const ALOR_ALLTRADES_PAGE_TAKE = 1000

/** Safety: макс. страниц на один from/to-чанк. */
export const ALOR_ALLTRADES_MAX_PAGES = 250

/** Опции HTTP alltrades. */
export interface FetchAlorAlltradesHttpOptions {
  /** from unix sec */
  fromSec?: number
  /** to unix sec */
  toSec?: number
  /** descending (default true) */
  descending?: boolean
  /** AbortSignal */
  signal?: AbortSignal
  /** Если задан — `true`, когда упёрлись в MAX_PAGES */
  truncatedOut?: { value: boolean }
}

/**
 * Маппинг Alor alltrade → сырой принт.
 */
export function mapAlorTradeToPrint(trade: AlorMoexAlltrade): RawTradePrint | null {
  if (!(trade.price > 0) || !(trade.qty > 0)) return null
  const timeMs = trade.timestamp > 0 ? trade.timestamp : Date.now()
  const side = trade.side === 'sell' ? 'sell' : 'buy'
  const id =
    trade.id != null && String(trade.id).trim() !== '' ? String(trade.id).trim() : undefined
  return { timeMs, price: trade.price, qty: trade.qty, side, id }
}

/**
 * Режет день на чанки от новых к старым.
 */
export function splitTradesDayChunksNewestFirst(
  dayStartMs: number,
  nowMs: number,
  chunkMs: number = TRADES_DAY_FETCH_CHUNK_MS,
): Array<{ fromMs: number; toMs: number }> {
  const start = Math.min(dayStartMs, nowMs)
  const end = Math.max(dayStartMs, nowMs)
  const size = chunkMs > 0 ? chunkMs : TRADES_DAY_FETCH_CHUNK_MS
  const chunks: Array<{ fromMs: number; toMs: number }> = []
  let toMs = end
  while (toMs > start) {
    const fromMs = Math.max(start, toMs - size)
    chunks.push({ fromMs, toMs })
    if (fromMs <= start) break
    toMs = fromMs
  }
  return chunks
}

/**
 * REST alltrades MOEX через Bearer (без синглтона вкладки) — для SharedWorker и tab.
 */
export async function fetchAlorAlltradesHttp(
  accessToken: string,
  seccode: string,
  options?: FetchAlorAlltradesHttpOptions,
): Promise<AlorMoexAlltrade[]> {
  const ticker = seccode.trim()
  const token = accessToken.trim()
  if (!ticker || !token) return []
  if (options?.truncatedOut) options.truncatedOut.value = false
  if (options?.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }

  const descending = options?.descending !== false
  const fromSec =
    typeof options?.fromSec === 'number' && Number.isFinite(options.fromSec) && options.fromSec > 0
      ? Math.floor(options.fromSec)
      : undefined
  const toSec =
    typeof options?.toSec === 'number' && Number.isFinite(options.toSec) && options.toSec > 0
      ? Math.floor(options.toSec)
      : undefined

  let offset = 0
  const out: AlorMoexAlltrade[] = []

  const fetchPage = async (pageOffset: number, take: number): Promise<AlorMoexAlltrade[]> => {
    if (options?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
    const query = new URLSearchParams({
      format: 'Slim',
      take: String(take),
      offset: String(pageOffset),
      descending: String(descending),
      includeVirtualTrades: 'false',
    })
    if (fromSec != null) query.set('from', String(fromSec))
    if (toSec != null) query.set('to', String(toSec))
    const url = `${ALOR_MD_BASE}/md/v2/Securities/MOEX/${encodeURIComponent(ticker)}/alltrades?${query}`
    const { fetchAlorDirect } = await import('@/api/shared-ws/alor-md-shared-bridge')
    const res = await fetchAlorDirect(url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: options?.signal,
    })
    if (!res.ok) {
      throw new Error(`Alor alltrades HTTP ${res.status}`)
    }
    const text = await res.text()
    return parseAlorAlltradesJsonText(text, true)
  }

  for (let page = 0; page < ALOR_ALLTRADES_MAX_PAGES; page += 1) {
    const batch = await fetchPage(offset, ALOR_ALLTRADES_PAGE_TAKE)
    if (!batch.length) break
    out.push(...batch)
    if (batch.length < ALOR_ALLTRADES_PAGE_TAKE) break
    if (page >= ALOR_ALLTRADES_MAX_PAGES - 1) {
      if (options?.truncatedOut) options.truncatedOut.value = true
      break
    }
    offset += batch.length
  }
  return out
}

/**
 * Вмерживает upsert-бакеты в снимок (по key) и сортирует новые сверху.
 */
export function applyTapeUpsert(
  prev: readonly AggregatedTradeRow[],
  upsert: readonly AggregatedTradeRow[],
): AggregatedTradeRow[] {
  if (!upsert.length) return [...prev]
  const map = new Map<string, AggregatedTradeRow>()
  for (const row of prev) {
    map.set(row.key, row)
  }
  for (const row of upsert) {
    map.set(row.key, row)
  }
  return [...map.values()].sort(compareAggregatedTradeRowsDesc)
}
