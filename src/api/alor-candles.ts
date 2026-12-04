import { Exchange, Format } from 'alor-api'
import { ensureAlorAccessToken, getAlorRefreshToken } from '@/api/alor-client'

/** Свеча OHLC в формате lightweight-charts (time — unix sec). */
export interface AlorCandleBar {
  /** Unix-время открытия свечи, секунды. */
  time: number
  /** Open. */
  open: number
  /** High. */
  high: number
  /** Low. */
  low: number
  /** Close. */
  close: number
  /** Объём. */
  volume: number
}

/** Таймфрейм Alor: секунды строкой или D/W/M. */
export type AlorCandleTf = string

/**
 * История свечей Alor для тикера MOEX.
 */
export async function fetchAlorCandles(params: {
  /** Тикер без биржи (SI-12.26). */
  symbol: string
  /** ТФ Alor (`60`, `300`, `3600`, `D`, …). */
  tf: AlorCandleTf
  /** from unix sec. */
  from: number
  /** to unix sec. */
  to: number
}): Promise<AlorCandleBar[]> {
  if (!getAlorRefreshToken()) {
    throw new Error('Не задан токен Alor в Настройках')
  }
  const api = await ensureAlorAccessToken()
  const result = (await api.instruments.getHistory({
    symbol: params.symbol,
    exchange: 'MOEX',
    // Alor принимает секунды строкой (`60`/`900`/`3600`) или D/W/M
    tf: params.tf as never,
    from: params.from,
    to: params.to,
    format: 'Simple',
  })) as { history?: Array<Record<string, unknown>> }

  const toMs = params.to * 1000
  return (result.history ?? [])
    .map((candle) => mapAlorCandlePayload(candle))
    .filter((bar): bar is AlorCandleBar => bar != null && bar.time * 1000 <= toMs)
    .sort((a, b) => a.time - b.time)
}

/**
 * Live-подписка на свечи Alor (WS). `from` — unix sec, чтобы не лить всю историю.
 * Возвращает unsubscribe.
 */
export async function subscribeAlorCandles(params: {
  /** Тикер без биржи (SI-12.26). */
  symbol: string
  /** ТФ Alor. */
  tf: AlorCandleTf
  /** from unix sec (обычно время последней свечи истории). */
  from: number
  /** Колбэк на обновление/новую свечу. */
  onBar: (bar: AlorCandleBar) => void
}): Promise<() => void> {
  if (!getAlorRefreshToken()) {
    throw new Error('Не задан токен Alor в Настройках')
  }
  const api = await ensureAlorAccessToken()
  return api.subscriptions.candles(
    {
      code: params.symbol,
      exchange: Exchange.MOEX,
      format: Format.Simple,
      tf: params.tf as never,
      from: params.from,
    },
    (data) => {
      const bar = mapAlorCandlePayload(data as Record<string, unknown>)
      if (!bar) {
        return
      }
      params.onBar(bar)
    },
  )
}

/** Upsert свечи в массив (по `time`, только ≥ последней). */
export function upsertAlorCandleBar(
  prev: AlorCandleBar[],
  bar: AlorCandleBar,
): AlorCandleBar[] {
  if (prev.length === 0) {
    return [bar]
  }
  const last = prev[prev.length - 1]!
  if (bar.time < last.time) {
    return prev
  }
  if (bar.time === last.time) {
    const next = prev.slice()
    next[next.length - 1] = bar
    return next
  }
  return [...prev, bar]
}

/** Сливает историю свечей по `time` (новые перезаписывают), сортировка ascending. */
export function mergeAlorCandleBars(
  prev: AlorCandleBar[],
  next: AlorCandleBar[],
): AlorCandleBar[] {
  if (next.length === 0) {
    return prev
  }
  if (prev.length === 0) {
    return next
  }
  const byTime = new Map<number, AlorCandleBar>()
  for (const bar of prev) {
    byTime.set(bar.time, bar)
  }
  for (const bar of next) {
    byTime.set(bar.time, bar)
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time)
}

function mapAlorCandlePayload(candle: Record<string, unknown>): AlorCandleBar | null {
  const raw = Number(candle.time)
  const timeMs = raw < 1e12 ? raw * 1000 : raw
  const bar: AlorCandleBar = {
    time: Math.floor(timeMs / 1000),
    open: Number(candle.open),
    high: Number(candle.high),
    low: Number(candle.low),
    close: Number(candle.close),
    volume: Number(candle.volume ?? 0),
  }
  if (
    !(bar.time > 0) ||
    !Number.isFinite(bar.open) ||
    !Number.isFinite(bar.high) ||
    !Number.isFinite(bar.low) ||
    !Number.isFinite(bar.close)
  ) {
    return null
  }
  return bar
}
