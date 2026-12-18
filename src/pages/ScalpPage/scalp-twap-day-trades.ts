import { fetchAlorAlltrades } from '@/ClusterChart/cluster-chart-alor-data'
import {
  mapAlorAlltradeToClusterChartTrade,
  mergeClusterChartTrades,
  resolveMoscowDayStartMs,
  type ClusterChartLoadedCoverage,
} from '@/ClusterChart/cluster-chart-today'
import type { ClusterChartTrade } from '@/ClusterChart/cluster-chart-types'

/** Длина REST-чанка ленты TWAP за день: короткие окна без глубокого offset. */
export const SCALP_TWAP_DAY_CHUNK_MS = 15 * 60_000
/** Ниже этого чанк при truncated больше не дробим. */
export const SCALP_TWAP_DAY_CHUNK_MIN_MS = 60_000

/** Окно ленты TWAP: с начала дня MSK до сейчас. */
export interface ScalpTwapDayWindow {
  /** Начало дня MSK, ms */
  fromMs: number
  /** Правая граница, ms */
  toMs: number
}

/**
 * Календарный день MSK для списка TWAP, как у кластерного графика «сегодня».
 */
export function resolveScalpTwapDayWindow(nowMs: number = Date.now()): ScalpTwapDayWindow {
  const fromMs = resolveMoscowDayStartMs(nowMs)
  return { fromMs, toMs: Math.max(nowMs, fromMs + 1) }
}

/**
 * Режет день на чанки от утра к текущему моменту.
 */
export function splitScalpTwapDayChunksOldestFirst(
  range: ClusterChartLoadedCoverage,
  chunkMs: number = SCALP_TWAP_DAY_CHUNK_MS,
): ClusterChartLoadedCoverage[] {
  if (!(range.toMs > range.fromMs)) return []
  const step =
    Number.isFinite(chunkMs) && chunkMs > 0 ? Math.floor(chunkMs) : SCALP_TWAP_DAY_CHUNK_MS
  const out: ClusterChartLoadedCoverage[] = []
  let from = range.fromMs
  while (from < range.toMs) {
    const to = Math.min(range.toMs, from + step)
    out.push({ fromMs: from, toMs: to })
    if (!(to > from)) break
    from = to
  }
  return out
}

/**
 * Грузит один интервал alltrades; при truncated дробит окно пополам.
 */
export async function fetchScalpTwapDayTradesRange(
  symbol: string,
  range: ClusterChartLoadedCoverage,
  signal?: AbortSignal,
): Promise<ClusterChartTrade[]> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  const truncatedOut = { value: false }
  const raw = await fetchAlorAlltrades(symbol, {
    fromSec: Math.floor(range.fromMs / 1000),
    toSec: Math.ceil(range.toMs / 1000),
    descending: false,
    signal,
    truncatedOut,
  })
  const mapped: ClusterChartTrade[] = []
  for (const item of raw) {
    const trade = mapAlorAlltradeToClusterChartTrade(item)
    if (trade) mapped.push(trade)
  }
  const spanMs = range.toMs - range.fromMs
  if (truncatedOut.value && spanMs > SCALP_TWAP_DAY_CHUNK_MIN_MS) {
    const mid = range.fromMs + Math.floor(spanMs / 2)
    const left = await fetchScalpTwapDayTradesRange(symbol, { fromMs: range.fromMs, toMs: mid }, signal)
    const right = await fetchScalpTwapDayTradesRange(symbol, { fromMs: mid, toMs: range.toMs }, signal)
    return mergeClusterChartTrades(left, right)
  }
  return mapped
}

/**
 * Грузит все сделки дня чанками и отдаёт накопленную ленту после каждого чанка.
 */
export async function fetchScalpTwapDayTrades(
  symbol: string,
  options: {
    /** Сигнал отмены */
    signal?: AbortSignal
    /** Сейчас, ms */
    nowMs?: number
    /** После очередного чанка */
    onChunk?: (trades: readonly ClusterChartTrade[]) => void
  } = {},
): Promise<ClusterChartTrade[]> {
  const window = resolveScalpTwapDayWindow(options.nowMs)
  const chunks = splitScalpTwapDayChunksOldestFirst(window)
  let trades: ClusterChartTrade[] = []
  for (const chunk of chunks) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
    const part = await fetchScalpTwapDayTradesRange(symbol, chunk, options.signal)
    trades = mergeClusterChartTrades(trades, part)
    options.onChunk?.(trades)
  }
  return trades
}
