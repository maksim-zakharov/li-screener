import { hlSharedPostInfo, warmHlSharedWorker } from '@/api/shared-ws/hl-shared-bridge'

export { resolveHyperliquidInfoUrl } from '@/api/hl-info-url'

/**
 * Chart-тикер HL? (`HYPERLIQUID:xyz:GOLD`).
 */
export function isHyperliquidChartTicker(code: string): boolean {
  return /^HYPERLIQUID:/i.test(String(code ?? '').trim())
}

/**
 * Монета из chart-тикера: `HYPERLIQUID:xyz:GOLD` → `xyz:GOLD`.
 */
export function hyperliquidCoinFromChartTicker(code: string): string | null {
  const m = /^HYPERLIQUID:(.+)$/i.exec(String(code ?? '').trim())
  const coin = m?.[1]?.trim()
  return coin ? coin : null
}

/**
 * POST Hyperliquid /info (SharedWorker + rate-limit / coalesce; fallback — tab queue).
 */
export async function postHyperliquidInfo(body: unknown): Promise<unknown> {
  warmHlSharedWorker()
  return hlSharedPostInfo(body)
}

/** HIP-3 / TradeFi dex (как hlTradefiDexKeys в crypto-signals-bot). */
const HL_TRADEFI_DEX_KEYS = ['xyz', 'flx', 'km', 'cash'] as const

/**
 * Dex из монеты: `xyz:GOLD` → `xyz`; main perp без префикса → null.
 */
export function hyperliquidDexFromCoin(coin: string): string | null {
  const m = /^([a-z0-9]+):/i.exec(String(coin ?? '').trim())
  return m ? m[1]!.toLowerCase() : null
}

function mergeHyperliquidMidsInto(
  out: Map<string, number>,
  raw: unknown,
): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return
  }
  for (const [coin, value] of Object.entries(raw as Record<string, unknown>)) {
    const n = typeof value === 'number' ? value : Number(value)
    if (coin && Number.isFinite(n) && n > 0) {
      out.set(coin, n)
    }
  }
}

/**
 * allMids main + TradeFi dex (`xyz` …) → Map coin → mid.
 * Без `dex: "xyz"` монеты `xyz:GOLD` и т.п. не приходят.
 */
export async function fetchHyperliquidAllMids(
  coins?: readonly string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const dexSet = new Set<string>()
  if (coins && coins.length > 0) {
    for (const coin of coins) {
      const dex = hyperliquidDexFromCoin(coin)
      if (dex) {
        dexSet.add(dex)
      } else {
        dexSet.add('')
      }
    }
  } else {
    dexSet.add('')
    for (const dex of HL_TRADEFI_DEX_KEYS) {
      dexSet.add(dex)
    }
  }

  await Promise.all(
    [...dexSet].map(async (dex) => {
      try {
        const body =
          dex === ''
            ? { type: 'allMids' }
            : { type: 'allMids', dex }
        const raw = await postHyperliquidInfo(body)
        mergeHyperliquidMidsInto(out, raw)
      } catch (error) {
        console.warn('HL allMids', dex || 'main', error)
      }
    }),
  )
  return out
}

/** Котировка монеты HL (mid + prev day). */
export interface HyperliquidCoinQuote {
  /** Mid / mark */
  mid: number
  /** prevDayPx (для Изм.%) */
  prevDay: number | null
}

/** Интервал фандинга HL, часы. */
export const HYPERLIQUID_FUNDING_INTERVAL_HOURS = 1

/** Фандинг и макс. плечо HL perp (из metaAndAssetCtxs). */
export interface HyperliquidPerpMeta {
  /** Ставка фандинга (доля за 1 ч) */
  fundingRate: number | null
  /** Интервал фандинга, ч (на HL всегда 1) */
  fundingIntervalHours: number
  /** Макс. плечо */
  maxLeverage: number | null
}

/**
 * Фандинг и maxLeverage по монетам (metaAndAssetCtxs, main + нужные dex).
 */
export async function fetchHyperliquidPerpMeta(
  coins: readonly string[],
): Promise<Map<string, HyperliquidPerpMeta>> {
  const out = new Map<string, HyperliquidPerpMeta>()
  const want = new Set(coins.map((c) => String(c).trim()).filter(Boolean))
  if (want.size === 0) {
    return out
  }

  const dexSet = new Set<string>()
  let needMain = false
  for (const coin of want) {
    const dex = hyperliquidDexFromCoin(coin)
    if (dex) {
      dexSet.add(dex)
    } else {
      needMain = true
    }
  }

  const dexKeys: Array<string | null> = [
    ...(needMain ? [null] : []),
    ...[...dexSet],
  ]

  await Promise.all(
    dexKeys.map(async (dex) => {
      try {
        const body =
          dex == null
            ? { type: 'metaAndAssetCtxs' }
            : { type: 'metaAndAssetCtxs', dex }
        const raw = await postHyperliquidInfo(body)
        if (!Array.isArray(raw) || raw.length < 2) {
          return
        }
        const meta = raw[0] as {
          universe?: Array<{ name?: string; maxLeverage?: number }>
        }
        const ctxs = raw[1] as Array<Record<string, unknown>>
        const universe = meta?.universe
        if (!Array.isArray(universe) || !Array.isArray(ctxs)) {
          return
        }
        for (let i = 0; i < universe.length; i++) {
          const name = String(universe[i]?.name ?? '').trim()
          if (!name || !want.has(name)) {
            continue
          }
          const maxLevRaw = universe[i]?.maxLeverage
          const maxLev = maxLevRaw != null ? Number(maxLevRaw) : Number.NaN
          const rateRaw = ctxs[i]?.funding
          const rate = rateRaw != null ? Number(rateRaw) : Number.NaN
          out.set(name, {
            fundingRate: Number.isFinite(rate) ? rate : null,
            fundingIntervalHours: HYPERLIQUID_FUNDING_INTERVAL_HOURS,
            maxLeverage:
              Number.isFinite(maxLev) && maxLev > 0 ? maxLev : null,
          })
        }
      } catch (error) {
        console.warn('HL perp meta', dex ?? 'main', error)
      }
    }),
  )

  return out
}

/**
 * Котировки HIP-3 dex через metaAndAssetCtxs (mid + prevDayPx).
 * Недостающие монеты — fallback на allMids с `dex` (только mid).
 */
export async function fetchHyperliquidCoinQuotes(
  coins: readonly string[],
): Promise<Map<string, HyperliquidCoinQuote>> {
  const out = new Map<string, HyperliquidCoinQuote>()
  if (coins.length === 0) {
    return out
  }
  const want = new Set(coins.map((c) => String(c).trim()).filter(Boolean))
  const dexSet = new Set<string>()
  for (const coin of want) {
    const dex = hyperliquidDexFromCoin(coin)
    if (dex) {
      dexSet.add(dex)
    }
  }
  // Main perp без dex-префикса — через allMids (без prevDay).
  const mainCoins = [...want].filter((c) => !hyperliquidDexFromCoin(c))
  if (mainCoins.length > 0) {
    try {
      const mids = await fetchHyperliquidAllMids(mainCoins)
      for (const coin of mainCoins) {
        const mid = mids.get(coin)
        if (mid != null) {
          out.set(coin, { mid, prevDay: null })
        }
      }
    } catch (error) {
      console.warn('HL main mids:', error)
    }
  }

  await Promise.all(
    [...dexSet].map(async (dex) => {
      try {
        const raw = await postHyperliquidInfo({ type: 'metaAndAssetCtxs', dex })
        if (!Array.isArray(raw) || raw.length < 2) {
          return
        }
        const meta = raw[0] as { universe?: Array<{ name?: string }> }
        const ctxs = raw[1] as Array<Record<string, unknown>>
        const universe = meta?.universe
        if (!Array.isArray(universe) || !Array.isArray(ctxs)) {
          return
        }
        for (let i = 0; i < universe.length; i++) {
          const name = String(universe[i]?.name ?? '').trim()
          if (!name || !want.has(name)) {
            continue
          }
          const ctx = ctxs[i]
          if (!ctx) {
            continue
          }
          const mid =
            Number(ctx.midPx) ||
            Number(ctx.markPx) ||
            Number(ctx.oraclePx)
          const prevDay = Number(ctx.prevDayPx)
          if (!(mid > 0) || !Number.isFinite(mid)) {
            continue
          }
          out.set(name, {
            mid,
            prevDay: Number.isFinite(prevDay) && prevDay > 0 ? prevDay : null,
          })
        }
      } catch (error) {
        console.warn('HL metaAndAssetCtxs', dex, error)
      }
    }),
  )

  // Fallback: allMids по dex для монет без mid из meta.
  const missing = [...want].filter((coin) => !out.has(coin))
  if (missing.length > 0) {
    try {
      const mids = await fetchHyperliquidAllMids(missing)
      for (const coin of missing) {
        const mid = mids.get(coin)
        if (mid != null) {
          out.set(coin, { mid, prevDay: null })
        }
      }
    } catch (error) {
      console.warn('HL allMids fallback:', error)
    }
  }
  return out
}

/** HL candleSnapshot interval. */
export type HyperliquidCandleInterval =
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '8h'
  | '12h'
  | '1d'
  | '3d'
  | '1w'
  | '1M'

/**
 * TV/Alor tf → HL interval.
 */
export function mapTfToHyperliquidInterval(tf: string): HyperliquidCandleInterval | null {
  const key = String(tf).trim()
  const map: Record<string, HyperliquidCandleInterval> = {
    '60': '1m',
    '180': '3m',
    '300': '5m',
    '900': '15m',
    '1800': '30m',
    '3600': '1h',
    '7200': '2h',
    '14400': '4h',
    '28800': '8h',
    '43200': '12h',
    D: '1d',
    '1D': '1d',
    W: '1w',
    '1W': '1w',
    M: '1M',
    '1M': '1M',
  }
  return map[key] ?? null
}

/** OHLCV HL (time — unix sec). */
export interface HyperliquidCandleBar {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/**
 * История свечей HL (одна страница candleSnapshot).
 */
export async function fetchHyperliquidCandles(opts: {
  /** Монета `xyz:GOLD` */
  coin: string
  /** Interval */
  interval: HyperliquidCandleInterval
  /** from, unix sec */
  fromSec: number
  /** to, unix sec */
  toSec: number
}): Promise<HyperliquidCandleBar[]> {
  const raw = await postHyperliquidInfo({
    type: 'candleSnapshot',
    req: {
      coin: opts.coin,
      interval: opts.interval,
      startTime: Math.max(0, opts.fromSec) * 1000,
      endTime: Math.max(opts.fromSec + 1, opts.toSec) * 1000,
    },
  })
  if (!Array.isArray(raw)) {
    return []
  }
  const out: HyperliquidCandleBar[] = []
  for (const row of raw) {
    if (!row || typeof row !== 'object') {
      continue
    }
    const r = row as Record<string, unknown>
    const tMs = Number(r.t)
    const open = Number(r.o)
    const high = Number(r.h)
    const low = Number(r.l)
    const close = Number(r.c)
    const volume = Number(r.v ?? 0)
    if (!(tMs > 0) || ![open, high, low, close].every(Number.isFinite)) {
      continue
    }
    out.push({
      time: Math.floor(tMs / 1000),
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    })
  }
  return out.sort((a, b) => a.time - b.time)
}
