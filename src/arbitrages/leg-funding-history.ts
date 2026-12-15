import {
  asterSymbolFromChartTicker,
  isAsterChartTicker,
  resolveAsterFapiUrl,
} from '@/api/aster-futures'
import {
  binanceSymbolFromChartTicker,
  isBinanceChartTicker,
  resolveBinanceFapiUrl,
} from '@/api/binance-futures'
import {
  bybitSymbolFromChartTicker,
  isBybitChartTicker,
  resolveBybitApiUrl,
} from '@/api/bybit-futures'
import {
  gateSymbolFromChartTicker,
  isGateChartTicker,
  resolveGateApiUrl,
} from '@/api/gate-futures'
import {
  hyperliquidCoinFromChartTicker,
  isHyperliquidChartTicker,
  postHyperliquidInfo,
} from '@/api/hyperliquid-info'
import {
  isMoexSwaprateFundingTicker,
  resolveMoexRubfFundingPerLot,
} from '@/arbitrages/moex-rubf-funding'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Таймфреймы мини-графика фандинга. */
export const LEG_FUNDING_CHART_TFS = ['1H', '4H', '1D', '1W'] as const

/** ТФ графика фандинга. */
export type LegFundingChartTf = (typeof LEG_FUNDING_CHART_TFS)[number]

/** Единица оси Y. */
export type LegFundingChartUnit = 'percent' | 'rub'

/** Точка истории фандинга. */
export interface LegFundingPoint {
  /** Unix ms */
  timeMs: number
  /** % (CEX) или ₽/лот (MOEX) */
  value: number
}

/** Спека загрузки истории для ноги. */
export interface LegFundingHistorySpec {
  /** Chart-тикер ноги */
  code: string
  /** Единица */
  unit: LegFundingChartUnit
  /** Источник */
  source: 'moex' | 'binance' | 'bybit' | 'aster' | 'gate' | 'hyperliquid'
}

const MOEX_ISS_ORIGIN = 'https://iss.moex.com'
const MOEX_ISS_INTERVAL_HOUR = 60
const MOEX_ISS_INTERVAL_DAY = 24

/**
 * Спека истории фандинга по тикеру ноги (null — нет API истории).
 */
export function resolveLegFundingHistorySpec(code: string): LegFundingHistorySpec | null {
  const raw = String(code ?? '').trim()
  if (!raw) {
    return null
  }
  if (isMoexSwaprateFundingTicker(raw)) {
    return { code: raw, unit: 'rub', source: 'moex' }
  }
  if (isBinanceChartTicker(raw)) {
    return { code: raw, unit: 'percent', source: 'binance' }
  }
  if (isBybitChartTicker(raw)) {
    return { code: raw, unit: 'percent', source: 'bybit' }
  }
  if (isAsterChartTicker(raw)) {
    return { code: raw, unit: 'percent', source: 'aster' }
  }
  if (isGateChartTicker(raw)) {
    return { code: raw, unit: 'percent', source: 'gate' }
  }
  if (isHyperliquidChartTicker(raw)) {
    return { code: raw, unit: 'percent', source: 'hyperliquid' }
  }
  return null
}

/** Lookback ms по ТФ. */
export function legFundingLookbackMs(tf: LegFundingChartTf): number {
  switch (tf) {
    case '1H':
      return 3 * 86_400_000
    case '4H':
      return 14 * 86_400_000
    case '1D':
      return 90 * 86_400_000
    case '1W':
      return 365 * 86_400_000
  }
}

/** Шаг бакета ms по ТФ. */
export function legFundingBucketMs(tf: LegFundingChartTf): number {
  switch (tf) {
    case '1H':
      return 3_600_000
    case '4H':
      return 14_400_000
    case '1D':
      return 86_400_000
    case '1W':
      return 7 * 86_400_000
  }
}

/**
 * Агрегация точек: last в бакете ТФ.
 */
export function aggregateLegFundingPoints(
  points: readonly LegFundingPoint[],
  tf: LegFundingChartTf,
): LegFundingPoint[] {
  if (points.length === 0) {
    return []
  }
  const bucketMs = legFundingBucketMs(tf)
  const byBucket = new Map<number, number>()
  for (const point of points) {
    if (!(point.timeMs > 0) || !Number.isFinite(point.value)) {
      continue
    }
    const bucket = Math.floor(point.timeMs / bucketMs) * bucketMs
    byBucket.set(bucket, point.value)
  }
  return [...byBucket.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([timeMs, value]) => ({ timeMs, value }))
}

/**
 * История фандинга ноги за [fromMs, toMs].
 */
export async function fetchLegFundingHistory(
  code: string,
  fromMs: number,
  toMs: number,
): Promise<LegFundingPoint[]> {
  const spec = resolveLegFundingHistorySpec(code)
  if (!spec) {
    return []
  }
  switch (spec.source) {
    case 'moex':
      return fetchMoexFundingHistory(spec.code, fromMs, toMs)
    case 'binance':
      return fetchBinanceLikeFundingHistory(
        resolveBinanceFapiUrl,
        binanceSymbolFromChartTicker(spec.code),
        fromMs,
        toMs,
      )
    case 'aster':
      return fetchBinanceLikeFundingHistory(
        resolveAsterFapiUrl,
        asterSymbolFromChartTicker(spec.code),
        fromMs,
        toMs,
      )
    case 'bybit':
      return fetchBybitFundingHistory(spec.code, fromMs, toMs)
    case 'gate':
      return fetchGateFundingHistory(spec.code, fromMs, toMs)
    case 'hyperliquid':
      return fetchHyperliquidFundingHistory(spec.code, fromMs, toMs)
  }
}

function resolveMoexIssUrl(pathAndQuery: string): string {
  // Tauri — прямой ISS (как ГО/SWAPRATE); Vite-прокси только в браузерном DEV.
  if (isTauriShell() || !import.meta.env.DEV) {
    return `${MOEX_ISS_ORIGIN}${pathAndQuery}`
  }
  return `/moex-iss${pathAndQuery}`
}

async function fetchMoexFundingHistory(
  code: string,
  fromMs: number,
  toMs: number,
): Promise<LegFundingPoint[]> {
  const ticker = code.replace(/^MOEX:/i, '').trim().toUpperCase()
  if (!ticker) {
    return []
  }
  const from = formatMoexDay(fromMs)
  const till = formatMoexDay(toMs)
  let raw = await fetchMoexIssSwaprateCandles(ticker, from, till, MOEX_ISS_INTERVAL_HOUR)
  if (raw.length === 0) {
    raw = await fetchMoexIssSwaprateCandles(ticker, from, till, MOEX_ISS_INTERVAL_DAY)
  }
  return raw
    .filter((p) => p.timeMs >= fromMs && p.timeMs <= toMs)
    .map((p) => ({
      timeMs: p.timeMs,
      value: resolveMoexRubfFundingPerLot(ticker, p.rawClose),
    }))
}

async function fetchMoexIssSwaprateCandles(
  ticker: string,
  from: string,
  till: string,
  interval: number,
): Promise<Array<{ timeMs: number; rawClose: number }>> {
  const out: Array<{ timeMs: number; rawClose: number }> = []
  let start = 0
  for (let page = 0; page < 40; page += 1) {
    const path = `/iss/engines/futures/markets/swaprates/securities/${encodeURIComponent(ticker)}/candles.json`
    const params = new URLSearchParams({
      'iss.meta': 'off',
      interval: String(interval),
      from,
      till,
      start: String(start),
    })
    const res = await fetch(resolveMoexIssUrl(`${path}?${params.toString()}`), {
      credentials: 'omit',
      mode: 'cors',
    })
    if (!res.ok) {
      throw new Error(`MOEX ISS HTTP ${res.status}`)
    }
    const payload = (await res.json()) as { candles?: { data?: unknown[][] } }
    const rows = payload.candles?.data ?? []
    if (rows.length === 0) {
      break
    }
    for (const row of rows) {
      if (!Array.isArray(row)) {
        continue
      }
      const begin = row[6]
      const closeRaw = Number(row[1])
      if (typeof begin !== 'string' || !Number.isFinite(closeRaw)) {
        continue
      }
      const timeMs = Date.parse(begin.includes('T') ? begin : begin.replace(' ', 'T') + '+03:00')
      if (!Number.isFinite(timeMs)) {
        continue
      }
      out.push({ timeMs, rawClose: closeRaw })
    }
    if (rows.length < 500) {
      break
    }
    start += rows.length
  }
  out.sort((a, b) => a.timeMs - b.timeMs)
  return out
}

function formatMoexDay(ms: number): string {
  const d = new Date(ms)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

async function fetchBinanceLikeFundingHistory(
  resolveUrl: (path: string) => string,
  symbol: string | null,
  fromMs: number,
  toMs: number,
): Promise<LegFundingPoint[]> {
  if (!symbol) {
    return []
  }
  const maxSpanMs = 7 * 86_400_000 - 2 * 3_600_000
  const merged = new Map<number, number>()
  for (let winStart = fromMs; winStart < toMs; winStart += maxSpanMs) {
    const winEnd = Math.min(winStart + maxSpanMs, toMs)
    let cursor = winStart
    for (let page = 0; page < 30; page += 1) {
      const params = new URLSearchParams({
        symbol,
        limit: '1000',
        startTime: String(cursor),
        endTime: String(winEnd),
      })
      const res = await fetch(`${resolveUrl('/fapi/v1/fundingRate')}?${params.toString()}`)
      if (!res.ok) {
        throw new Error(`fundingRate HTTP ${res.status}`)
      }
      const list = (await res.json()) as Array<{ fundingRate?: string; fundingTime?: number }>
      if (!Array.isArray(list) || list.length === 0) {
        break
      }
      for (const item of list) {
        const timeMs = Number(item.fundingTime)
        const rate = Number(item.fundingRate)
        if (!(timeMs >= fromMs && timeMs <= toMs) || !Number.isFinite(rate)) {
          continue
        }
        merged.set(timeMs, rate * 100)
      }
      if (list.length < 1000) {
        break
      }
      const lastTime = Number(list[list.length - 1]?.fundingTime)
      if (!Number.isFinite(lastTime) || lastTime >= winEnd || lastTime < cursor) {
        break
      }
      cursor = lastTime + 1
    }
  }
  return [...merged.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([timeMs, value]) => ({ timeMs, value }))
}

async function fetchBybitFundingHistory(
  code: string,
  fromMs: number,
  toMs: number,
): Promise<LegFundingPoint[]> {
  const symbol = bybitSymbolFromChartTicker(code)
  if (!symbol) {
    return []
  }
  const merged = new Map<number, number>()
  let cursor = fromMs
  for (let page = 0; page < 40; page += 1) {
    const params = new URLSearchParams({
      category: 'linear',
      symbol,
      startTime: String(cursor),
      endTime: String(toMs),
      limit: '200',
    })
    const res = await fetch(`${resolveBybitApiUrl('/v5/market/funding/history')}?${params.toString()}`)
    if (!res.ok) {
      throw new Error(`Bybit funding HTTP ${res.status}`)
    }
    const payload = (await res.json()) as {
      result?: { list?: Array<{ fundingRate?: string; fundingRateTimestamp?: string }> }
    }
    const list = payload.result?.list ?? []
    if (list.length === 0) {
      break
    }
    let maxTime = cursor
    for (const item of list) {
      const timeMs = Number(item.fundingRateTimestamp)
      const rate = Number(item.fundingRate)
      if (!(timeMs >= fromMs && timeMs <= toMs) || !Number.isFinite(rate)) {
        continue
      }
      merged.set(timeMs, rate * 100)
      if (timeMs > maxTime) {
        maxTime = timeMs
      }
    }
    if (list.length < 200 || maxTime <= cursor) {
      break
    }
    cursor = maxTime + 1
  }
  return [...merged.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([timeMs, value]) => ({ timeMs, value }))
}

async function fetchGateFundingHistory(
  code: string,
  fromMs: number,
  toMs: number,
): Promise<LegFundingPoint[]> {
  const contract = gateSymbolFromChartTicker(code)
  if (!contract) {
    return []
  }
  const params = new URLSearchParams({
    contract,
    from: String(Math.floor(fromMs / 1000)),
    to: String(Math.floor(toMs / 1000)),
    limit: '1000',
  })
  const res = await fetch(
    `${resolveGateApiUrl('/api/v4/futures/usdt/funding_rate')}?${params.toString()}`,
  )
  if (!res.ok) {
    throw new Error(`Gate funding HTTP ${res.status}`)
  }
  const list = (await res.json()) as Array<{ t?: number; r?: string }>
  if (!Array.isArray(list)) {
    return []
  }
  const out: LegFundingPoint[] = []
  for (const item of list) {
    const timeSec = Number(item.t)
    const rate = Number(item.r)
    const timeMs = timeSec > 1e12 ? timeSec : timeSec * 1000
    if (!(timeMs >= fromMs && timeMs <= toMs) || !Number.isFinite(rate)) {
      continue
    }
    out.push({ timeMs, value: rate * 100 })
  }
  return out.sort((a, b) => a.timeMs - b.timeMs)
}

async function fetchHyperliquidFundingHistory(
  code: string,
  fromMs: number,
  toMs: number,
): Promise<LegFundingPoint[]> {
  const coin = hyperliquidCoinFromChartTicker(code)
  if (!coin) {
    return []
  }
  const raw = await postHyperliquidInfo({
    type: 'fundingHistory',
    coin,
    startTime: fromMs,
    endTime: toMs,
  })
  if (!Array.isArray(raw)) {
    return []
  }
  const out: LegFundingPoint[] = []
  for (const row of raw) {
    if (!row || typeof row !== 'object') {
      continue
    }
    const timeMs = Number((row as { time?: unknown }).time)
    const rate = Number((row as { fundingRate?: unknown }).fundingRate)
    if (!(timeMs >= fromMs && timeMs <= toMs) || !Number.isFinite(rate)) {
      continue
    }
    out.push({ timeMs, value: rate * 100 })
  }
  return out.sort((a, b) => a.timeMs - b.timeMs)
}
