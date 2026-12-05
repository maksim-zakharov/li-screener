import { useEffect, useMemo, useState } from 'react'
import type { Symbol as AlorSymbol } from 'alor-api'
import { fetchAlorQuotesSnapshot, subscribeAlorQuotes } from '@/api/alor-quotes-hub'
import { getAlorRefreshToken } from '@/api/alor-client'
import {
  fetchHyperliquidCoinQuotes,
  hyperliquidCoinFromChartTicker,
  isHyperliquidChartTicker,
} from '@/api/hyperliquid-info'
import {
  buildCompositeQuoteRow,
  parseArbTickerCodes,
  type ArbQuoteRow,
} from '@/arbitrages/arb-quote'
import type { ArbPair } from '@/arbitrages/arb-pairs'

/** Poll HL quotes, мс. */
const HL_QUOTES_POLL_MS = 2_000

/**
 * Минимальный «Alor Symbol» из котировки HL для композита.
 */
function hlQuoteAsAlorSymbol(
  code: string,
  mid: number,
  prevDay: number | null,
): AlorSymbol {
  return {
    symbol: code,
    last_price: mid,
    prev_close_price: prevDay ?? undefined,
  } as AlorSymbol
}

/**
 * Live-котировки арбитражных спредов: Alor quotes + HL meta/mids → композит.
 * Alor и HL стартуют параллельно (HL не ждёт REST Alor).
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
    const hlCoins = hlCodes
      .map((code) => hyperliquidCoinFromChartTicker(code))
      .filter((coin): coin is string => Boolean(coin))

    const startAlor = async () => {
      if (moexCodes.length === 0 || !getAlorRefreshToken()) {
        return
      }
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

    const startHl = async () => {
      if (hlCodes.length === 0 || hlCoins.length === 0) {
        return
      }

      const refreshHl = async () => {
        try {
          const quotes = await fetchHyperliquidCoinQuotes(hlCoins)
          if (cancelled) {
            return
          }
          for (const code of hlCodes) {
            const coin = hyperliquidCoinFromChartTicker(code)
            if (!coin) {
              continue
            }
            const q = quotes.get(coin)
            if (!q) {
              continue
            }
            legs.set(code, hlQuoteAsAlorSymbol(code, q.mid, q.prevDay))
          }
          emitAll()
        } catch (error) {
          console.warn('Arb HL quotes:', error)
        }
      }

      await refreshHl()
      if (cancelled) {
        return
      }
      const timer = setInterval(() => {
        void refreshHl()
      }, HL_QUOTES_POLL_MS)
      unsubs.push(() => clearInterval(timer))
    }

    void Promise.all([startAlor(), startHl()]).catch((error) => {
      console.warn('Arb quotes: ошибка подписки', error)
    })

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
