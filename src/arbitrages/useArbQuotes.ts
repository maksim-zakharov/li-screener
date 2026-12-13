import { useEffect, useMemo, useState } from 'react'
import type { Symbol as AlorSymbol } from 'alor-api'
import { fetchAlorQuotesSnapshot, subscribeAlorQuotes } from '@/api/alor-quotes-hub'
import { getAlorRefreshToken } from '@/api/alor-client'
import {
  binanceSymbolFromChartTicker,
  fetchBinanceFuturesQuotes,
  isBinanceChartTicker,
} from '@/api/binance-futures'
import { subscribeBinanceMarkPrice } from '@/api/binance-futures-ws-hub'
import {
  fetchCtraderQuotes,
  isFxproChartTicker,
  normalizeFxproTicker,
  subscribeCtraderQuotes,
} from '@/api/ctrader-fxpro'
import {
  fetchHyperliquidCoinQuotes,
  hyperliquidCoinFromChartTicker,
  hyperliquidDexFromCoin,
  isHyperliquidChartTicker,
} from '@/api/hyperliquid-info'
import { subscribeHyperliquidMids } from '@/api/hyperliquid-ws-hub'
import {
  buildCompositeQuoteRow,
  parseArbTickerCodes,
  type ArbQuoteRow,
} from '@/arbitrages/arb-quote'
import type { ArbPair } from '@/arbitrages/arb-pairs'

/**
 * Минимальный «Alor Symbol» из котировки CEX для композита.
 */
function cexQuoteAsAlorSymbol(
  code: string,
  last: number,
  prevDay: number | null,
): AlorSymbol {
  return {
    symbol: code,
    last_price: last,
    prev_close_price: prevDay ?? undefined,
  } as AlorSymbol
}

/** Нога Alor/MOEX (не CEX / FXPRO). */
function isAlorLegCode(code: string): boolean {
  return (
    !isHyperliquidChartTicker(code) &&
    !isBinanceChartTicker(code) &&
    !isFxproChartTicker(code)
  )
}

/**
 * Live-котировки арбитражных спредов: Alor WS + HL/BN WS (REST — снимок prevDay).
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
    const prevByCode = new Map<string, number | null>()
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
    const moexCodes = codes.filter((code) => isAlorLegCode(code))
    const hlCodes = codes.filter((code) => isHyperliquidChartTicker(code))
    const hlCoins = hlCodes
      .map((code) => hyperliquidCoinFromChartTicker(code))
      .filter((coin): coin is string => Boolean(coin))
    const bnCodes = codes.filter((code) => isBinanceChartTicker(code))
    const bnSymbols = bnCodes
      .map((code) => binanceSymbolFromChartTicker(code))
      .filter((symbol): symbol is string => Boolean(symbol))
    const fxCodes = codes.filter((code) => isFxproChartTicker(code))
    const fxSymbols = fxCodes.map((code) => normalizeFxproTicker(code))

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
          prevByCode.set(code, q.prevDay)
          legs.set(code, cexQuoteAsAlorSymbol(code, q.mid, q.prevDay))
        }
        emitAll()
      } catch (error) {
        console.warn('Arb HL quotes snapshot:', error)
      }

      const dexSet = new Set<string>()
      for (const coin of hlCoins) {
        dexSet.add(hyperliquidDexFromCoin(coin) ?? '')
      }
      for (const dex of dexSet) {
        unsubs.push(
          subscribeHyperliquidMids(dex, (mids) => {
            if (cancelled) {
              return
            }
            let changed = false
            for (const code of hlCodes) {
              const coin = hyperliquidCoinFromChartTicker(code)
              if (!coin) {
                continue
              }
              const mid = mids.get(coin)
              if (mid == null) {
                continue
              }
              const prev = prevByCode.get(code) ?? null
              legs.set(code, cexQuoteAsAlorSymbol(code, mid, prev))
              changed = true
            }
            if (changed) {
              emitAll()
            }
          }),
        )
      }
    }

    const startBn = async () => {
      if (bnCodes.length === 0 || bnSymbols.length === 0) {
        return
      }

      try {
        const quotes = await fetchBinanceFuturesQuotes(bnSymbols)
        if (cancelled) {
          return
        }
        for (const code of bnCodes) {
          const symbol = binanceSymbolFromChartTicker(code)
          if (!symbol) {
            continue
          }
          const q = quotes.get(symbol)
          if (!q) {
            continue
          }
          prevByCode.set(code, q.prevDay)
          legs.set(code, cexQuoteAsAlorSymbol(code, q.last, q.prevDay))
        }
        emitAll()
      } catch (error) {
        console.warn('Arb BN quotes initial:', error)
      }

      for (const code of bnCodes) {
        const symbol = binanceSymbolFromChartTicker(code)
        if (!symbol) {
          continue
        }
        unsubs.push(
          subscribeBinanceMarkPrice(symbol, (quote) => {
            if (cancelled) {
              return
            }
            const prev = prevByCode.get(code) ?? null
            legs.set(code, cexQuoteAsAlorSymbol(code, quote.last, prev))
            emitAll()
          }),
        )
      }
    }

    const startFx = async () => {
      if (fxSymbols.length === 0) {
        return
      }
      try {
        const quotes = await fetchCtraderQuotes(fxSymbols)
        if (cancelled) {
          return
        }
        for (const code of fxCodes) {
          const key = normalizeFxproTicker(code)
          const q = quotes.get(key)
          if (!q || q.last == null) {
            continue
          }
          prevByCode.set(code, null)
          legs.set(code, cexQuoteAsAlorSymbol(code, q.last, null))
          legs.set(key, cexQuoteAsAlorSymbol(key, q.last, null))
        }
        emitAll()
      } catch (error) {
        console.warn('Arb FXPRO quotes snapshot:', error)
      }
      for (const code of fxCodes) {
        const key = normalizeFxproTicker(code)
        unsubs.push(
          subscribeCtraderQuotes(key, (quote) => {
            if (cancelled || quote.last == null) {
              return
            }
            legs.set(code, cexQuoteAsAlorSymbol(code, quote.last, prevByCode.get(code) ?? null))
            legs.set(key, cexQuoteAsAlorSymbol(key, quote.last, prevByCode.get(code) ?? null))
            emitAll()
          }),
        )
      }
    }

    void Promise.all([startAlor(), startHl(), startBn(), startFx()]).catch((error) => {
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
