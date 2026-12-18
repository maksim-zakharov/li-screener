import { Exchange, Format, type AlorApi, type Orderbook } from 'alor-api'
import { Observable, shareReplay } from 'rxjs'
import { ensureAlorAccessToken, getAlorApi } from '@/api/alor-client'
import type { AlorMoexAlltrade } from '@/ClusterChart/alor-moex-types'
import {
  ensureAlorMarketSubscriptionBigIntIdsPatched,
  mapAlorAlltrade,
  parseAlorAlltradesJsonText,
} from '@/ClusterChart/deps/api/alor-alltrade-map'

const ALOR_MD_BASE = 'https://api.alor.ru'
/** Размер страницы Alor REST alltrades (`take`). */
export const ALOR_ALLTRADES_PAGE_TAKE = 1000
/** Safety: макс. страниц на один from/to-чанк. */
export const ALOR_ALLTRADES_MAX_PAGES = 250

const alltradesStreams = new Map<string, Observable<AlorMoexAlltrade>>()
const orderbookStreams = new Map<string, Observable<Orderbook>>()

export interface FetchAlorAlltradesOptions {
  fromSec?: number
  toSec?: number
  descending?: boolean
  signal?: AbortSignal
  /** Если задан — `true`, когда упёрлись в MAX_PAGES при полной последней странице */
  truncatedOut?: { value: boolean }
}

/**
 * REST alltrades MOEX через Alor OpenAPI (Slim + bigint id).
 */
export async function fetchAlorAlltrades(
  seccode: string,
  options?: FetchAlorAlltradesOptions,
): Promise<AlorMoexAlltrade[]> {
  const ticker = seccode.trim()
  if (!ticker) return []
  if (options?.truncatedOut) options.truncatedOut.value = false
  if (options?.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  await ensureAlorAccessToken()
  const api = getAlorApi()
  const token = api.accessToken?.trim()
  if (!token) {
    throw new Error('Нет Alor accessToken для alltrades')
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
 * Live alltrades MOEX через alor-api subscriptions.
 */
export function subscribeAlorAlltrades(seccode: string): Observable<AlorMoexAlltrade> {
  const ticker = seccode.trim()
  if (!ticker) return new Observable(() => undefined)
  const key = `direct_${ticker}`
  const cached = alltradesStreams.get(key)
  if (cached) return cached

  ensureAlorMarketSubscriptionBigIntIdsPatched()
  const stream$ = new Observable<AlorMoexAlltrade>((subscriber) => {
    let cancelled = false
    let unsubscribe: (() => void | Promise<void>) | undefined
    void (async () => {
      try {
        await ensureAlorAccessToken()
        if (cancelled) return
        const api = getAlorApi()
        unsubscribe = await api.subscriptions.alltrades(
          {
            code: ticker,
            exchange: Exchange.MOEX,
            format: Format.Slim,
            depth: 0,
            includeVirtualTrades: false,
            frequency: 25,
          } as Parameters<AlorApi['subscriptions']['alltrades']>[0],
          (trade) => {
            const mapped = mapAlorAlltrade(trade)
            if (mapped) subscriber.next(mapped)
          },
        )
      } catch (err) {
        if (!cancelled) subscriber.error(err)
      }
    })()
    return () => {
      cancelled = true
      void unsubscribe?.()
      alltradesStreams.delete(key)
    }
  }).pipe(shareReplay({ bufferSize: 1, refCount: true }))

  alltradesStreams.set(key, stream$)
  return stream$
}

/**
 * Live orderbook MOEX через alor-api subscriptions.
 */
export function subscribeAlorOrderbook(
  seccode: string,
  depth = 50,
): Observable<Orderbook> {
  const ticker = seccode.trim()
  if (!ticker) return new Observable(() => undefined)
  const key = `ob_${ticker}_${depth}`
  const cached = orderbookStreams.get(key)
  if (cached) return cached

  ensureAlorMarketSubscriptionBigIntIdsPatched()
  const stream$ = new Observable<Orderbook>((subscriber) => {
    let cancelled = false
    let unsubscribe: (() => void | Promise<void>) | undefined
    void (async () => {
      try {
        await ensureAlorAccessToken()
        if (cancelled) return
        const api = getAlorApi()
        unsubscribe = await api.subscriptions.orderBook(
          {
            code: ticker,
            exchange: Exchange.MOEX,
            format: Format.Simple,
            depth,
            frequency: 25,
          } as Parameters<AlorApi['subscriptions']['orderBook']>[0],
          (book) => {
            if (book) subscriber.next(book as Orderbook)
          },
        )
      } catch (err) {
        if (!cancelled) subscriber.error(err)
      }
    })()
    return () => {
      cancelled = true
      void unsubscribe?.()
      orderbookStreams.delete(key)
    }
  }).pipe(shareReplay({ bufferSize: 1, refCount: true }))

  orderbookStreams.set(key, stream$)
  return stream$
}