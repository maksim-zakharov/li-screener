import {
  fetchAlorAlltrades,
  subscribeAlorAlltrades,
} from '@/ClusterChart/cluster-chart-alor-data'
import { mapAlorAlltradeToClusterChartTrade } from '@/ClusterChart/cluster-chart-today'
import {
  ensureReplayApiBaseUrl,
  fetchReplayDays,
  fetchReplayEventsPages,
} from '@/pages/BacktestingReplayPage/replay-api'
import { replayEventTimeMs } from '@/pages/BacktestingReplayPage/replay-map'
import {
  formatMoscowDay,
  moscowDayBoundsMs,
  type ArbSiTwapTrade,
} from '@/chart/arb-si-twap'

/** Размер чанка Alor alltrades за сегодня, ms. */
const ALOR_TODAY_CHUNK_MS = 30 * 60_000

/**
 * Сегодняшний календарный день MSK.
 */
export function moscowTodayDay(nowMs: number = Date.now()): string {
  return formatMoscowDay(nowMs)
}

/**
 * Дни архива qscalp (YYYY-MM-DD).
 */
export async function fetchArbSiTwapArchiveDays(signal?: AbortSignal): Promise<Set<string>> {
  await ensureReplayApiBaseUrl()
  const days = await fetchReplayDays({ signal })
  const out = new Set<string>()
  for (const item of days) {
    const day = item.day?.trim()
    if (day) {
      out.add(day)
    }
  }
  return out
}

/**
 * Сделки SI за день из архива qscalp (stream=trades).
 */
export async function loadArbSiTwapArchiveDayTrades(
  symbol: string,
  day: string,
  signal?: AbortSignal,
): Promise<ArbSiTwapTrade[]> {
  const bounds = moscowDayBoundsMs(day)
  if (!bounds) {
    return []
  }
  await ensureReplayApiBaseUrl()
  const collected: ArbSiTwapTrade[] = []
  await fetchReplayEventsPages({
    symbol,
    day,
    from: new Date(bounds.fromMs).toISOString(),
    to: new Date(bounds.toMs - 1).toISOString(),
    direction: 'asc',
    stream: 'trades',
    signal,
    onPage: (page) => {
      for (const event of page.events) {
        if (!event.trade && event.kind !== 'trade') {
          continue
        }
        if (!event.trade) {
          continue
        }
        const timeMs = replayEventTimeMs(event)
        const qty = Number(event.trade.qty)
        if (!(timeMs > 0) || !(qty > 0)) {
          continue
        }
        const sideRaw = String(event.trade.side ?? '').toLowerCase()
        const side = sideRaw === 'sell' || sideRaw === 'ask' || sideRaw === 's' ? 'sell' : 'buy'
        collected.push({ timeMs, qty, side })
      }
    },
  })
  return collected
}

/**
 * Сделки SI за сегодня через Alor alltrades (чанки с начала дня).
 */
export async function loadArbSiTwapTodayTrades(
  symbol: string,
  signal?: AbortSignal,
): Promise<ArbSiTwapTrade[]> {
  const nowMs = Date.now()
  const day = moscowTodayDay(nowMs)
  const bounds = moscowDayBoundsMs(day)
  if (!bounds) {
    return []
  }
  const collected: ArbSiTwapTrade[] = []
  for (let fromMs = bounds.fromMs; fromMs < nowMs; fromMs += ALOR_TODAY_CHUNK_MS) {
    if (signal?.aborted) {
      throw new DOMException('AbortError', 'AbortError')
    }
    const toMs = Math.min(nowMs, fromMs + ALOR_TODAY_CHUNK_MS)
    const raw = await fetchAlorAlltrades(symbol, {
      fromSec: Math.floor(fromMs / 1000),
      toSec: Math.ceil(toMs / 1000),
      descending: false,
      signal,
    })
    for (const item of raw) {
      const mapped = mapAlorAlltradeToClusterChartTrade(item)
      if (!mapped) {
        continue
      }
      collected.push({
        timeMs: mapped.timeMs,
        qty: mapped.qty,
        side: mapped.side,
      })
    }
  }
  collected.sort((a, b) => a.timeMs - b.timeMs)
  return collected
}

/**
 * Live alltrades SI (сегодня).
 */
export function subscribeArbSiTwapLiveTrades(
  symbol: string,
  onTrade: (trade: ArbSiTwapTrade) => void,
): { unsubscribe: () => void } {
  const sub = subscribeAlorAlltrades(symbol).subscribe({
    next: (raw) => {
      const mapped = mapAlorAlltradeToClusterChartTrade(raw)
      if (!mapped) {
        return
      }
      onTrade({
        timeMs: mapped.timeMs,
        qty: mapped.qty,
        side: mapped.side,
      })
    },
    error: (err) => {
      console.warn('TWAP SI: ошибка live alltrades', err)
    },
  })
  return {
    unsubscribe: () => sub.unsubscribe(),
  }
}
