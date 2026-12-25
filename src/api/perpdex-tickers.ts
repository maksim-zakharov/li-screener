import { resolveAsterFapiUrl } from '@/api/aster-futures'
import { fetchEdgexFuturesTickers, transformEdgexFuturesTickersResponse } from '@/api/edgex-futures'
import { postHyperliquidInfo } from '@/api/hyperliquid-info'
import type { PerpDexTickerInfo } from '@/pages/PerpDexArbsPage/perpdex-types'

/** Fallback perp-dex Hyperliquid. */
const HL_PERP_DEX_KEYS: (string | undefined)[] = [undefined, 'xyz', 'flx', 'vntl', 'hyna', 'km', 'abcd', 'cash', 'para']

/** TTL кэша builder-dex, мс. */
const HL_TICKER_BUILDER_DEX_TTL_MS = 45_000

interface HlMetaCacheEntry {
  payload: unknown
  loadedAt: number
}

const hlMetaCache = new Map<string, HlMetaCacheEntry>()
let hlTickersInflight: Promise<PerpDexTickerInfo[]> | null = null

function hlCacheKey(dex: string | undefined): string {
  return dex?.trim() ? dex.trim() : 'main'
}

function toFiniteNumber(raw: unknown): number | undefined {
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

function nextHyperliquidFundingTimeMs(nowMs = Date.now()): number {
  const hourMs = 60 * 60 * 1000
  return Math.ceil((nowMs + 1) / hourMs) * hourMs
}

function parsePerpDexKeys(rawList: unknown): (string | undefined)[] | null {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return null
  }
  const keys: (string | undefined)[] = []
  for (let i = 0; i < rawList.length; i++) {
    if (i === 0) {
      keys.push(undefined)
      continue
    }
    const row = rawList[i]
    if (row == null || typeof row !== 'object') continue
    const name = String((row as { name?: unknown }).name ?? '').trim()
    if (name) keys.push(name)
  }
  return keys.length > 0 ? keys : null
}

function buildHlTickersFromMeta(payload: unknown): PerpDexTickerInfo[] {
  if (!Array.isArray(payload) || payload.length < 2) {
    return []
  }
  const meta = payload[0] as { universe?: Array<Record<string, unknown>> }
  const ctxs = payload[1] as Array<Record<string, unknown>>
  if (!Array.isArray(meta?.universe) || !Array.isArray(ctxs)) {
    return []
  }
  const rows: PerpDexTickerInfo[] = []
  meta.universe.forEach((item, index) => {
    if (item.isDelisted === true) {
      return
    }
    const rawName = String(item.name ?? '').trim()
    if (!rawName || rawName.startsWith('@')) {
      return
    }
    const ctx = ctxs[index] ?? {}
    const markPx = toFiniteNumber(ctx.markPx)
    const midPx = toFiniteNumber(ctx.midPx)
    const lastPrice = midPx ?? markPx ?? 0
    const dayNtlVlm = toFiniteNumber(ctx.dayNtlVlm)
    const funding = toFiniteNumber(ctx.funding)
    const nextFromApi = toFiniteNumber(ctx.nextFundingTime)
    const nextFundingTime = nextFromApi != null && nextFromApi > 0 ? nextFromApi : nextHyperliquidFundingTimeMs()
    rows.push({
      symbol: rawName,
      rawSymbol: rawName,
      lastPrice,
      last: lastPrice,
      ...(dayNtlVlm != null && dayNtlVlm >= 0 && { dayNtlVlm, volume24hUsdt: dayNtlVlm }),
      ...(funding != null && { fundingRate: funding, fundingIntervalHours: 1 }),
      ...(funding != null && { nextFundingTime, fundingNextTimeMs: nextFundingTime }),
    })
  })
  return rows
}

async function resolveHlDexKeys(): Promise<(string | undefined)[]> {
  try {
    const parsed = parsePerpDexKeys(await postHyperliquidInfo({ type: 'perpDexs' }))
    if (parsed != null && parsed.length > 0) {
      return parsed
    }
  } catch {
    // fallback
  }
  return [...HL_PERP_DEX_KEYS]
}

async function fetchHlMetaPayload(dex: string | undefined, builderDexTtlMs: number): Promise<unknown> {
  const key = hlCacheKey(dex)
  const cached = hlMetaCache.get(key)
  const isMain = dex == null
  if (!isMain && cached && Date.now() - cached.loadedAt < builderDexTtlMs) {
    return cached.payload
  }
  const body = dex == null ? { type: 'metaAndAssetCtxs' } : { type: 'metaAndAssetCtxs', dex }
  const payload = await postHyperliquidInfo(body)
  hlMetaCache.set(key, { payload, loadedAt: Date.now() })
  return payload
}

/**
 * Тикеры Hyperliquid: main + builder dex.
 */
export async function fetchHyperliquidPerpDexTickers(): Promise<PerpDexTickerInfo[]> {
  if (hlTickersInflight) {
    return hlTickersInflight
  }
  const pending = (async () => {
    const dexKeys = await resolveHlDexKeys()
    const payloads: unknown[] = []
    for (const dex of dexKeys) {
      try {
        payloads.push(await fetchHlMetaPayload(dex, HL_TICKER_BUILDER_DEX_TTL_MS))
      } catch (error) {
        console.warn('HL metaAndAssetCtxs', dex ?? 'main', error)
      }
    }
    const bySymbol = new Map<string, PerpDexTickerInfo>()
    for (const payload of payloads) {
      for (const row of buildHlTickersFromMeta(payload)) {
        const symbol = String(row.symbol ?? '')
        if (symbol && !bySymbol.has(symbol)) {
          bySymbol.set(symbol, row)
        }
      }
    }
    return Array.from(bySymbol.values())
  })()
  hlTickersInflight = pending
  try {
    return await pending
  } finally {
    if (hlTickersInflight === pending) {
      hlTickersInflight = null
    }
  }
}

interface AsterTicker24h {
  symbol?: string
  lastPrice?: string
  quoteVolume?: string
}

interface AsterPremium {
  symbol?: string
  lastFundingRate?: string
  nextFundingTime?: number
  markPrice?: string
}

interface AsterFundingInfo {
  symbol?: string
  fundingIntervalHours?: number
}

async function fetchAsterJson(path: string): Promise<unknown> {
  const res = await fetch(resolveAsterFapiUrl(path))
  if (!res.ok) {
    throw new Error(`Aster HTTP ${res.status}`)
  }
  return res.json()
}

/**
 * Тикеры Aster 24h + фандинг.
 */
export async function fetchAsterPerpDexTickers(): Promise<PerpDexTickerInfo[]> {
  const [tickersRaw, premiumRaw, fundingInfoRaw, exchangeRaw] = await Promise.all([
    fetchAsterJson('/fapi/v1/ticker/24hr'),
    fetchAsterJson('/fapi/v1/premiumIndex').catch(() => []),
    fetchAsterJson('/fapi/v1/fundingInfo').catch(() => []),
    fetchAsterJson('/fapi/v1/exchangeInfo').catch(() => null),
  ])
  const tickers = Array.isArray(tickersRaw) ? (tickersRaw as AsterTicker24h[]) : []
  const premiums = Array.isArray(premiumRaw) ? (premiumRaw as AsterPremium[]) : []
  const fundingInfos = Array.isArray(fundingInfoRaw) ? (fundingInfoRaw as AsterFundingInfo[]) : []
  const active = new Set<string>()
  if (exchangeRaw && typeof exchangeRaw === 'object') {
    const symbols = (exchangeRaw as { symbols?: Array<{ symbol?: string; status?: string }> }).symbols
    if (Array.isArray(symbols)) {
      for (const row of symbols) {
        const symbol = String(row.symbol ?? '').toUpperCase()
        if (!symbol) continue
        if (row.status && row.status !== 'TRADING') continue
        active.add(symbol)
      }
    }
  }
  const premiumBySymbol = new Map<string, AsterPremium>()
  for (const row of premiums) {
    const symbol = String(row.symbol ?? '').toUpperCase()
    if (symbol) premiumBySymbol.set(symbol, row)
  }
  const intervalBySymbol = new Map<string, number>()
  for (const row of fundingInfos) {
    const symbol = String(row.symbol ?? '').toUpperCase()
    const hours = Number(row.fundingIntervalHours)
    if (symbol && Number.isFinite(hours) && hours > 0) {
      intervalBySymbol.set(symbol, hours)
    }
  }
  const out: PerpDexTickerInfo[] = []
  for (const row of tickers) {
    const symbol = String(row.symbol ?? '').toUpperCase()
    if (!symbol) continue
    if (active.size > 0 && !active.has(symbol)) continue
    const premium = premiumBySymbol.get(symbol)
    const last = Number(row.lastPrice) || Number(premium?.markPrice)
    const quoteVolume = Number(row.quoteVolume)
    const fundingRate = premium?.lastFundingRate != null ? Number(premium.lastFundingRate) : undefined
    const nextFundingTime = premium?.nextFundingTime != null ? Number(premium.nextFundingTime) : undefined
    out.push({
      symbol,
      lastPrice: last,
      last,
      ...(Number.isFinite(quoteVolume) ? { quoteVolume, volume24hUsdt: quoteVolume } : {}),
      ...(fundingRate != null && Number.isFinite(fundingRate)
        ? {
            fundingRate,
            fundingIntervalHours: intervalBySymbol.get(symbol) ?? 8,
          }
        : {}),
      ...(nextFundingTime != null && Number.isFinite(nextFundingTime) && nextFundingTime > 0
        ? { nextFundingTime, fundingNextTimeMs: nextFundingTime }
        : {}),
    })
  }
  return out
}

/**
 * Тикеры EdgeX для матчера.
 */
export async function fetchEdgexPerpDexTickers(): Promise<PerpDexTickerInfo[]> {
  return transformEdgexFuturesTickersResponse(await fetchEdgexFuturesTickers())
}
