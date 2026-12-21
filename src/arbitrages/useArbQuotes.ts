import { useEffect, useMemo, useState } from 'react'
import type { Symbol as AlorSymbol } from 'alor-api'
import { fetchAlorQuotesSnapshot, subscribeAlorQuotes } from '@/api/alor-quotes-hub'
import { getAlorRefreshToken } from '@/api/alor-client'
import {
  asterSymbolFromChartTicker,
  fetchAsterFuturesQuotes,
  isAsterChartTicker,
} from '@/api/aster-futures'
import { subscribeAsterMarkPrice } from '@/api/aster-futures-ws-hub'
import {
  binanceSymbolFromChartTicker,
  fetchBinanceFuturesQuotes,
  isBinanceChartTicker,
} from '@/api/binance-futures'
import { subscribeBinanceMarkPrice } from '@/api/binance-futures-ws-hub'
import {
  bybitSymbolFromChartTicker,
  fetchBybitFuturesQuotes,
  isBybitChartTicker,
} from '@/api/bybit-futures'
import { subscribeBybitMarkPrice } from '@/api/bybit-futures-ws-hub'
import {
  fetchCtraderQuotes,
  isFxproChartTicker,
  normalizeFxproTicker,
  subscribeCtraderQuotes,
} from '@/api/ctrader-fxpro'
import {
  fetchMetatraderQuotes,
  isMetatraderChartTicker,
  MT5_SETTINGS_CHANGED_EVENT,
  normalizeMetatraderTicker,
  subscribeMetatraderQuotes,
} from '@/api/metatrader.api'
import {
  fetchVantageQuotesMap,
  isVantageChartTicker,
  normalizeVantageTicker,
  subscribeVantageQuotes,
  VANTAGE_SETTINGS_CHANGED_EVENT,
  vantageBareSymbol,
} from '@/api/vantage.api'
import {
  fetchBybitfxQuotesMap,
  isBybitfxChartTicker,
  normalizeBybitfxTicker,
  subscribeBybitfxQuotes,
} from '@/api/bybitfx.api'
import {
  fetchGateFuturesQuotes,
  gateSymbolFromChartTicker,
  isGateChartTicker,
} from '@/api/gate-futures'
import { subscribeGateMarkPrice } from '@/api/gate-futures-ws-hub'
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

/** Нога Alor/MOEX (не CEX / FXPRO / MT5 / Vantage / BybitFX). */
function isAlorLegCode(code: string): boolean {
  return (
    !isHyperliquidChartTicker(code) &&
    !isBinanceChartTicker(code) &&
    !isAsterChartTicker(code) &&
    !isBybitChartTicker(code) &&
    !isGateChartTicker(code) &&
    !isFxproChartTicker(code) &&
    !isMetatraderChartTicker(code) &&
    !isVantageChartTicker(code) &&
    !isBybitfxChartTicker(code)
  )
}

/**
 * Live-котировки арбитражных спредов: Alor WS + CEX WS (REST — снимок prevDay).
 */
export function useArbQuotes(pairs: ArbPair[]): Record<string, ArbQuoteRow> {
  const tickersKey = useMemo(() => pairs.map((p) => p.ticker).join('|'), [pairs])
  const [byTicker, setByTicker] = useState<Record<string, ArbQuoteRow>>({})
  /** После login/logout MT5 / Vantage — переподписка, даже если список пар не менялся. */
  const [mtSessionEpoch, setMtSessionEpoch] = useState(0)

  useEffect(() => {
    const onSession = () => setMtSessionEpoch((n) => n + 1)
    window.addEventListener(MT5_SETTINGS_CHANGED_EVENT, onSession)
    window.addEventListener(VANTAGE_SETTINGS_CHANGED_EVENT, onSession)
    return () => {
      window.removeEventListener(MT5_SETTINGS_CHANGED_EVENT, onSession)
      window.removeEventListener(VANTAGE_SETTINGS_CHANGED_EVENT, onSession)
    }
  }, [])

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
    const asterCodes = codes.filter((code) => isAsterChartTicker(code))
    const asterSymbols = asterCodes
      .map((code) => asterSymbolFromChartTicker(code))
      .filter((symbol): symbol is string => Boolean(symbol))
    const bybitCodes = codes.filter((code) => isBybitChartTicker(code))
    const bybitSymbols = bybitCodes
      .map((code) => bybitSymbolFromChartTicker(code))
      .filter((symbol): symbol is string => Boolean(symbol))
    const gateCodes = codes.filter((code) => isGateChartTicker(code))
    const gateSymbols = gateCodes
      .map((code) => gateSymbolFromChartTicker(code))
      .filter((symbol): symbol is string => Boolean(symbol))
    const fxCodes = codes.filter((code) => isFxproChartTicker(code))
    const fxSymbols = fxCodes.map((code) => normalizeFxproTicker(code))
    const mtCodes = codes.filter((code) => isMetatraderChartTicker(code))
    const mtSymbols = mtCodes.map((code) => normalizeMetatraderTicker(code))
    const vantCodes = codes.filter((code) => isVantageChartTicker(code))
    const vantSymbols = vantCodes.map((code) => normalizeVantageTicker(code))
    const bybitfxCodes = codes.filter((code) => isBybitfxChartTicker(code))
    const bybitfxSymbols = bybitfxCodes.map((code) => normalizeBybitfxTicker(code))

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
          /** Alor иногда отдаёт `Si-12.26` — дублируем upper для lookup пары. */
          const upper = code.trim().toUpperCase()
          if (upper && upper !== code) {
            legs.set(upper, row)
          }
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

    const startPrefixedCex = async (opts: {
      codes: string[]
      symbols: string[]
      label: string
      parse: (code: string) => string | null
      fetchQuotes: (symbols: string[]) => Promise<Map<string, { last: number; prevDay: number | null }>>
      subscribe: (symbol: string, onData: (q: { last: number }) => void) => () => void
    }) => {
      if (opts.codes.length === 0 || opts.symbols.length === 0) {
        return
      }
      try {
        const quotes = await opts.fetchQuotes(opts.symbols)
        if (cancelled) {
          return
        }
        for (const code of opts.codes) {
          const symbol = opts.parse(code)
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
        console.warn(`Arb ${opts.label} quotes initial:`, error)
      }

      for (const code of opts.codes) {
        const symbol = opts.parse(code)
        if (!symbol) {
          continue
        }
        unsubs.push(
          opts.subscribe(symbol, (quote) => {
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

    const startMt = async () => {
      if (mtSymbols.length === 0) {
        return
      }
      try {
        const quotes = await fetchMetatraderQuotes(mtSymbols)
        if (cancelled) {
          return
        }
        for (const code of mtCodes) {
          const key = normalizeMetatraderTicker(code)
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
        console.warn('Arb MetaTrader quotes snapshot:', error)
      }
      for (const code of mtCodes) {
        const key = normalizeMetatraderTicker(code)
        unsubs.push(
          subscribeMetatraderQuotes(key, (quote) => {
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

    const startVantage = async () => {
      if (vantSymbols.length === 0) {
        return
      }
      try {
        const quotes = await fetchVantageQuotesMap(vantSymbols)
        if (cancelled) {
          return
        }
        for (const code of vantCodes) {
          const key = normalizeVantageTicker(code)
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
        console.warn('Arb Vantage quotes snapshot:', error)
      }
      unsubs.push(
        subscribeVantageQuotes(vantSymbols, (quote) => {
          if (cancelled || quote.last == null) {
            return
          }
          const bare = vantageBareSymbol(quote.symbol).toUpperCase()
          for (const code of vantCodes) {
            if (vantageBareSymbol(code).toUpperCase() !== bare) {
              continue
            }
            const key = normalizeVantageTicker(code)
            legs.set(code, cexQuoteAsAlorSymbol(code, quote.last, prevByCode.get(code) ?? null))
            legs.set(key, cexQuoteAsAlorSymbol(key, quote.last, prevByCode.get(code) ?? null))
          }
          emitAll()
        }),
      )
    }

    const startBybitfx = async () => {
      if (bybitfxSymbols.length === 0) {
        return
      }
      try {
        const quotes = await fetchBybitfxQuotesMap(bybitfxSymbols)
        if (cancelled) {
          return
        }
        for (const code of bybitfxCodes) {
          const key = normalizeBybitfxTicker(code)
          const q = quotes.get(key)
          if (!q || q.last == null) {
            continue
          }
          prevByCode.set(code, q.prevClose ?? null)
          legs.set(code, cexQuoteAsAlorSymbol(code, q.last, q.prevClose ?? null))
          legs.set(key, cexQuoteAsAlorSymbol(key, q.last, q.prevClose ?? null))
        }
        emitAll()
      } catch (error) {
        console.warn('Arb BybitFX quotes snapshot:', error)
      }
      for (const code of bybitfxCodes) {
        unsubs.push(
          subscribeBybitfxQuotes(code, (quote) => {
            if (cancelled || quote.last == null) {
              return
            }
            const key = normalizeBybitfxTicker(code)
            legs.set(code, cexQuoteAsAlorSymbol(code, quote.last, quote.prevClose ?? null))
            legs.set(key, cexQuoteAsAlorSymbol(key, quote.last, quote.prevClose ?? null))
            emitAll()
          }),
        )
      }
    }

    void Promise.all([
      startAlor(),
      startHl(),
      startPrefixedCex({
        codes: bnCodes,
        symbols: bnSymbols,
        label: 'BN',
        parse: binanceSymbolFromChartTicker,
        fetchQuotes: fetchBinanceFuturesQuotes,
        subscribe: subscribeBinanceMarkPrice,
      }),
      startPrefixedCex({
        codes: asterCodes,
        symbols: asterSymbols,
        label: 'Aster',
        parse: asterSymbolFromChartTicker,
        fetchQuotes: fetchAsterFuturesQuotes,
        subscribe: subscribeAsterMarkPrice,
      }),
      startPrefixedCex({
        codes: bybitCodes,
        symbols: bybitSymbols,
        label: 'Bybit',
        parse: bybitSymbolFromChartTicker,
        fetchQuotes: fetchBybitFuturesQuotes,
        subscribe: subscribeBybitMarkPrice,
      }),
      startPrefixedCex({
        codes: gateCodes,
        symbols: gateSymbols,
        label: 'Gate',
        parse: gateSymbolFromChartTicker,
        fetchQuotes: fetchGateFuturesQuotes,
        subscribe: subscribeGateMarkPrice,
      }),
      startFx(),
      startMt(),
      startVantage(),
      startBybitfx(),
    ]).catch((error) => {
      console.warn('Arb quotes: ошибка подписки', error)
    })

    return () => {
      cancelled = true
      for (const unsub of unsubs) {
        unsub()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickersKey, mtSessionEpoch])

  return byTicker
}
