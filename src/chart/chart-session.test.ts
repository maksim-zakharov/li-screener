import { describe, expect, it } from 'vitest'
import {
  resolveChartSessionForTicker,
  TRADINGVIEW_FOREX_SESSION_MSK,
  TRADINGVIEW_MOEX_HYPERLIQUID_SESSION_MSK,
  TRADINGVIEW_MOEX_SESSION_MSK,
} from '@/chart/chart-session'

describe('resolveChartSessionForTicker', () => {
  it('крипто-спред PerpDex — 24×7', () => {
    expect(resolveChartSessionForTicker('HYPERLIQUID:BTC/ASTER:BTCUSDT').session).toBe('24x7')
    expect(resolveChartSessionForTicker('HYPERLIQUID:BTC/EDGEX:BTCUSDC').session).toBe('24x7')
  })

  it('одиночный CEX — 24×7', () => {
    expect(resolveChartSessionForTicker('ASTER:BTCUSDT').session).toBe('24x7')
    expect(resolveChartSessionForTicker('BYBIT:ETHUSDT').session).toBe('24x7')
  })

  it('есть MOEX-нога — текущая сессия MOEX', () => {
    expect(resolveChartSessionForTicker('SI-12.26').session).toBe(TRADINGVIEW_MOEX_SESSION_MSK)
    expect(resolveChartSessionForTicker('SI-12.26/HYPERLIQUID:BTC').session).toBe(
      TRADINGVIEW_MOEX_HYPERLIQUID_SESSION_MSK,
    )
    expect(resolveChartSessionForTicker('GOLD-12.26/FXPRO:XAUUSD').session).toBe(
      TRADINGVIEW_MOEX_SESSION_MSK,
    )
  })

  it('форекс без MOEX — без выходных', () => {
    expect(resolveChartSessionForTicker('FXPRO:EURUSD').session).toBe(TRADINGVIEW_FOREX_SESSION_MSK)
    expect(resolveChartSessionForTicker('HYPERLIQUID:BTC/FXPRO:BTCUSD').session).toBe(
      TRADINGVIEW_FOREX_SESSION_MSK,
    )
    expect(resolveChartSessionForTicker('VANTAGE:XAUUSD').session).toBe(TRADINGVIEW_FOREX_SESSION_MSK)
    expect(resolveChartSessionForTicker('ALFAFX:EURUSD').session).toBe(TRADINGVIEW_FOREX_SESSION_MSK)
  })
})
