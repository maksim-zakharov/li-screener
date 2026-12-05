import { useEffect, useMemo, useState } from 'react'
import type { Symbol as AlorSymbol } from 'alor-api'
import { fetchAlorQuotesSnapshot, subscribeAlorQuotes } from '@/api/alor-quotes-hub'
import { getAlorRefreshToken } from '@/api/alor-client'
import {
  fetchHyperliquidAllMids,
  hyperliquidCoinFromChartTicker,
  isHyperliquidChartTicker,
} from '@/api/hyperliquid-info'
import {
  buildCompositeQuoteRow,
  parseArbTickerCodes,
  type ArbQuoteRow,
} from '@/arbitrages/arb-quote'
import type { ArbPair } from '@/arbitrages/arb-pairs'

/** Poll HL allMids, мс. */
const HL_MIDS_POLL_MS = 2_000

/**
 * Минимальный «Alor Symbol» из mid HL для композита.
 */
function hlMidAsAlorSymbol(code: string, mid: number): AlorSymbol {
  return {
    symbol: code,
    last_price: mid,
  } as AlorSymbol
}

/**
 * Live-котировки арбитражных спредов: Alor quotes + HL allMids → композит.
 */
export function useArbQuotes(pairs: ArbPair[]): Record<string, ArbQuoteRow> {
  const tickersKey = useMemo(() => pairs.map((p) => p.ticker).join('|'), [pairs])
  const [byTicker, setByTicker] = useState<Record<string, ArbQuoteRow>>({})

  useEffect(() => {
    if (pairs.length === 0) {
      setByTicker({})
      return
    }

    let cancelled = false
    const unsubs: Array<() => void> = []
    const legs = new Map<string, AlorSymbol>()
    const pairCodes = new Map<string, string[]>()

    for (const pair of pairs) {
      const codes = parseArbTickerCodes(pair.ticker)
      if (codes.length >= 2) {
        pairCodes.set(pair.ticker, codes)
      }
    }

    const emitAll = () => {
      if (cancelled) {
        return
      }
      const next: Record<string, ArbQuoteRow> = {}
      for (const ticker of pairCodes.keys()) {
        next[ticker] = buildCompositeQuoteRow(ticker, legs)
      }
      setByTicker(next)
    }

    const codes = [...new Set([...pairCodes.values()].flat())]
    const moexCodes = codes.filter((code) => !isHyperliquidChartTicker(code))
    const hlCodes = codes.filter((code) => isHyperliquidChartTicker(code))
    const needsAlor = moexCodes.length > 0

    if (needsAlor && !getAlorRefreshToken()) {
      // HL-only список без Alor-токена — всё равно крутим mids.
    }

    void (async () => {
      try {
        if (moexCodes.length > 0 && getAlorRefreshToken()) {
          try {
            const snapshot = await fetchAlorQuotesSnapshot(moexCodes, 'MOEX')
            if (cancelled) {
              return
            }
            for (const [code, row] of snapshot) {
              legs.set(code, row)
            }
            emitAll()
          } catch (error) {
            console.warn('Arb quotes REST:', error)
          }

          for (const code of moexCodes) {
            if (cancelled) {
              return
            }
            unsubs.push(
              subscribeAlorQuotes(code, 'MOEX', (data) => {
                if (cancelled || !data) {
                  return
                }
                const sym = String(data.symbol ?? code).trim() || code
                legs.set(sym, data)
                legs.set(code, data)
                emitAll()
              }),
            )
          }
        }

        if (hlCodes.length === 0) {
          return
        }

        const refreshHlMids = async () => {
          try {
            const mids = await fetchHyperliquidAllMids()
            if (cancelled) {
              return
            }
            for (const code of hlCodes) {
              const coin = hyperliquidCoinFromChartTicker(code)
              if (!coin) {
                continue
              }
              const mid = mids.get(coin)
              if (mid == null) {
                continue
              }
              legs.set(code, hlMidAsAlorSymbol(code, mid))
            }
            emitAll()
          } catch (error) {
            console.warn('Arb HL allMids:', error)
          }
        }

        await refreshHlMids()
        const timer = setInterval(() => {
          void refreshHlMids()
        }, HL_MIDS_POLL_MS)
        unsubs.push(() => clearInterval(timer))
      } catch (error) {
        console.warn('Arb quotes: ошибка подписки', error)
      }
    })()

    return () => {
      cancelled = true
      for (const unsub of unsubs) {
        unsub()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickersKey])

  return byTicker
}
