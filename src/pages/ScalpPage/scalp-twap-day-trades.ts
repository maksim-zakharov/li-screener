import { fetchAlorAlltrades } from '@/ClusterChart/cluster-chart-alor-data'
import {
  mapAlorAlltradeToClusterChartTrade,
  mergeClusterChartTrades,
  resolveClusterChartChunkCoverageAfterFetch,
  resolveMoscowDayStartMs,
  splitClusterChartCoverageNewestFirst,
  type ClusterChartLoadedCoverage,
} from '@/ClusterChart/cluster-chart-today'
import type { ClusterChartTrade } from '@/ClusterChart/cluster-chart-types'

/** Длина REST-чанка ленты TWAP за день: короткие окна без глубокого offset. */
export const SCALP_TWAP_DAY_CHUNK_MS = 15 * 60_000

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
 * Режет день на чанки от текущего момента к утру, как кластерный график.
 */
export function splitScalpTwapDayChunksNewestFirst(
  range: ClusterChartLoadedCoverage,
  chunkMs: number = SCALP_TWAP_DAY_CHUNK_MS,
): ClusterChartLoadedCoverage[] {
  return splitClusterChartCoverageNewestFirst(range, chunkMs)
}

/**
 * Грузит один интервал alltrades; при truncated догружает хвост, как кластерный график.
 */
export async function fetchScalpTwapDayTradesRange(
  symbol: string,
  range: ClusterChartLoadedCoverage,
  signal?: AbortSignal,
): Promise<ClusterChartTrade[]> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  if (!(range.toMs > range.fromMs)) return []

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
  if (!truncatedOut.value) return mapped

  const covered = resolveClusterChartChunkCoverageAfterFetch({
    chunk: range,
    trades: mapped,
    truncated: true,
    descending: false,
  })
  if (!(covered.toMs < range.toMs) || !(covered.toMs > range.fromMs)) {
    return mapped
  }
  const rest = await fetchScalpTwapDayTradesRange(
    symbol,
    { fromMs: covered.toMs, toMs: range.toMs },
    signal,
  )
  return mergeClusterChartTrades(mapped, rest)
}

/**
 * Грузит все сделки дня чанками от новых к старым и отдаёт накопленную ленту после каждого чанка.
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
  const chunks = splitScalpTwapDayChunksNewestFirst(window)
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
