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
    .map((candle) => {
      const raw = Number(candle.time)
      const timeMs = raw < 1e12 ? raw * 1000 : raw
      return {
        time: Math.floor(timeMs / 1000),
        open: Number(candle.open),
        high: Number(candle.high),
        low: Number(candle.low),
        close: Number(candle.close),
        volume: Number(candle.volume ?? 0),
      }
    })
    .filter(
      (bar) =>
        Number.isFinite(bar.time) &&
        bar.time * 1000 <= toMs &&
        Number.isFinite(bar.open) &&
        Number.isFinite(bar.high) &&
        Number.isFinite(bar.low) &&
        Number.isFinite(bar.close),
    )
    .sort((a, b) => a.time - b.time)
}
