import { useEffect, useMemo, useState } from 'react'
import {
  isEdFxTriple,
  isEurSiFxPair,
  isFxCnyrubfPair,
  isFxproCnhTriple,
  isSiCnyFxPair,
  isUcnyFxTriple,
  resolveEdFuturesCode,
  resolveEdFxTripleLotRatios,
  resolveEurSiPairLotRatios,
  resolveFxCnyrubfPairLotRatios,
  resolveFxproCnhTripleLotRatios,
  resolveMetalFuturesCode,
  resolveMetalTripleKind,
  resolveMetalTripleLotRatios,
  resolveSiCnyPairLotRatios,
  resolveUcnyFuturesCode,
  resolveUcnyFxTripleLotRatios,
  type ArbPair,
} from '@/arbitrages/arb-pairs'
import { fetchMoexIssLast } from '@/arbitrages/moex-iss-last'
import { extractLegPrices } from '@/arbitrages/arb-quote'
import { getAlorRefreshToken } from '@/api/alor-client'
import { fetchAlorQuotesSnapshot, subscribeAlorQuotes } from '@/api/alor-quotes-hub'
import {
  fetchCtraderQuotes,
  isFxproChartTicker,
  normalizeFxproTicker,
  subscribeCtraderQuotes,
} from '@/api/ctrader-fxpro'
import {
  fetchVantageQuotesMap,
  isVantageChartTicker,
  normalizeVantageTicker,
  subscribeVantageQuotes,
} from '@/api/vantage.api'
import {
  fetchBybitfxQuotesMap,
  isBybitfxChartTicker,
  normalizeBybitfxTicker,
  subscribeBybitfxQuotes,
} from '@/api/bybitfx.api'

/** Обновление LAST металла / ED / UCNY. */
const POLL_MS = 30_000

/**
 * Динамические лотности:
 * - GLD/SLV тройники — от LAST GOLD/SILV;
 * - EUR/USD/ED — средняя USD-нога от LAST ED;
 * - SI/CNY/UCNY — средняя CNY-нога от LAST UCNY;
 * - SI|EU/CNY — CNY = LAST(left)/LAST(CNY)/1000 (Alor REST → WS);
 * - USDRUBF|EURRUBF/CNYRUBF — CNYRUBF = LAST(FX)/LAST(CNYRUBF);
 * - EURRUBF|EU / SI — SI = LAST(EUR)/LAST(SI) (ISS);
 * - иначе исходные lotRatios пары.
 */
export function useMetalTripleLots(
  pair: ArbPair,
  codes: string[],
): {
  /** Актуальные lotRatios */
  lotRatios: number[]
  /** Базовый объём 1-й ноги */
  defaultBaseLots: number
  /** LAST металла $/oz (только metal-тройник) */
  metalUsdPrice: number | null
  /** Тикер металла (только metal-тройник) */
  metalCode: string | null
  /** LAST котируемого драйвера (металл / ED / UCNY) или левая нога двухногого FX */
  quotePrice: number | null
  /** Тикер драйвера лотности */
  quoteCode: string | null
  /** Подпись драйвера в UI */
  quoteLabel: string | null
  /** Идёт загрузка цены */
  loading: boolean
} {
  const metalKind = useMemo(() => resolveMetalTripleKind(codes), [codes])
  const metalCode = useMemo(
    () => (metalKind != null ? resolveMetalFuturesCode(codes) : null),
    [codes, metalKind],
  )
  const edTriple = useMemo(() => isEdFxTriple(codes), [codes])
  const ucnyTriple = useMemo(() => isUcnyFxTriple(codes), [codes])
  const fxproCnhTriple = useMemo(() => isFxproCnhTriple(codes), [codes])
  const siCnyPair = useMemo(() => isSiCnyFxPair(codes), [codes])
  const fxCnyrubfPair = useMemo(() => isFxCnyrubfPair(codes), [codes])
  const eurSiPair = useMemo(() => isEurSiFxPair(codes), [codes])
  const twoLegAlorPair = siCnyPair || fxCnyrubfPair
  const twoLegPair = twoLegAlorPair || eurSiPair
  const edCode = useMemo(() => (edTriple ? resolveEdFuturesCode(codes) : null), [codes, edTriple])
  const ucnyCode = useMemo(
    () => (ucnyTriple ? resolveUcnyFuturesCode(codes) : null),
    [codes, ucnyTriple],
  )
  const fxproCnhCode = fxproCnhTriple ? (codes[2] ?? null) : null
  const leftCode = twoLegPair ? (codes[0] ?? null) : null
  const rightCode = twoLegPair ? (codes[1] ?? null) : null
  const quoteCode = metalCode ?? edCode ?? ucnyCode ?? fxproCnhCode ?? leftCode
  const quoteLabel =
    metalCode != null
      ? 'Металл'
      : edCode != null
        ? 'ED'
        : ucnyCode != null
          ? 'UCNY'
          : fxproCnhCode != null
            ? isVantageChartTicker(fxproCnhCode)
              ? 'Vantage CNH'
              : isBybitfxChartTicker(fxproCnhCode)
                ? 'BybitFX CNH'
                : 'FXPRO CNH'
            : siCnyPair
              ? `${leftCode?.split('-')[0] ?? 'FX'}/CNY`
              : fxCnyrubfPair
                ? `${leftCode}/${rightCode}`
                : eurSiPair
                  ? 'EURUSD'
                  : null

  const [quotePrice, setQuotePrice] = useState<number | null>(null)
  const [rightLast, setRightLast] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)

  /** SI/CNY и FX/CNYRUBF: Alor REST-снимок сразу, затем WS. */
  useEffect(() => {
    if (!twoLegAlorPair || !leftCode || !rightCode) {
      if (!eurSiPair) {
        setRightLast(null)
      }
      return
    }
    if (!getAlorRefreshToken()) {
      setQuotePrice(null)
      setRightLast(null)
      setLoading(false)
      return
    }

    let cancelled = false
    const unsubs: Array<() => void> = []

    const applyLeg = (code: string, last: number | null) => {
      if (cancelled || last == null || !(last > 0)) {
        return
      }
      if (code === leftCode) {
        setQuotePrice(last)
      }
      if (code === rightCode) {
        setRightLast(last)
      }
    }

    setLoading(true)
    void (async () => {
      try {
        const snapshot = await fetchAlorQuotesSnapshot([leftCode, rightCode], 'MOEX')
        if (cancelled) {
          return
        }
        applyLeg(leftCode, extractLegPrices(snapshot.get(leftCode)).last)
        applyLeg(rightCode, extractLegPrices(snapshot.get(rightCode)).last)
      } catch (err) {
        if (!cancelled) {
          console.warn('Alor quotes REST для лотностей', leftCode, rightCode, err)
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }

      if (cancelled) {
        return
      }
      for (const code of [leftCode, rightCode]) {
        unsubs.push(
          subscribeAlorQuotes(code, 'MOEX', (data) => {
            applyLeg(code, extractLegPrices(data).last)
          }),
        )
      }
    })()

    return () => {
      cancelled = true
      for (const unsub of unsubs) {
        unsub()
      }
    }
  }, [eurSiPair, leftCode, rightCode, twoLegAlorPair])

  /** EUR/SI: LAST обеих ног с ISS (без Alor token тоже считается). */
  useEffect(() => {
    if (!eurSiPair || !leftCode || !rightCode) {
      return
    }

    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    setQuotePrice(null)
    setRightLast(null)

    const load = async (showLoading: boolean) => {
      if (showLoading) {
        setLoading(true)
      }
      try {
        const [leftLast, siLast] = await Promise.all([
          fetchMoexIssLast(leftCode),
          fetchMoexIssLast(rightCode),
        ])
        if (cancelled) {
          return
        }
        if (leftLast != null && leftLast > 0) {
          setQuotePrice(leftLast)
        }
        if (siLast != null && siLast > 0) {
          setRightLast(siLast)
        }
        setLoading(false)
      } catch (err) {
        if (cancelled) {
          return
        }
        console.warn('LAST ISS для лотностей EUR/SI:', leftCode, rightCode, err)
        setLoading(false)
      }
    }

    void load(true)
    timer = setInterval(() => {
      void load(false)
    }, POLL_MS)

    return () => {
      cancelled = true
      if (timer) {
        clearInterval(timer)
      }
    }
  }, [eurSiPair, leftCode, rightCode])

  /** Forex CNH (FXPRO / Vantage / BybitFX): quotes hub. */
  useEffect(() => {
    if (!fxproCnhTriple || !fxproCnhCode) {
      return
    }
    let cancelled = false
    setLoading(true)

    if (isVantageChartTicker(fxproCnhCode)) {
      const key = normalizeVantageTicker(fxproCnhCode)
      void fetchVantageQuotesMap([key])
        .then((quotes) => {
          if (cancelled) {
            return
          }
          const q = quotes.get(key)
          if (q?.last != null) {
            setQuotePrice(q.last)
          }
          setLoading(false)
        })
        .catch((err) => {
          if (!cancelled) {
            console.warn('Vantage CNH quotes:', err)
            setLoading(false)
          }
        })
      const unsub = subscribeVantageQuotes([key], (quote) => {
        if (cancelled || quote.last == null) {
          return
        }
        setQuotePrice(quote.last)
      })
      return () => {
        cancelled = true
        unsub()
      }
    }

    if (isBybitfxChartTicker(fxproCnhCode)) {
      const key = normalizeBybitfxTicker(fxproCnhCode)
      void fetchBybitfxQuotesMap([key])
        .then((quotes) => {
          if (cancelled) {
            return
          }
          const q = quotes.get(key)
          if (q?.last != null) {
            setQuotePrice(q.last)
          }
          setLoading(false)
        })
        .catch((err) => {
          if (!cancelled) {
            console.warn('BybitFX CNH quotes:', err)
            setLoading(false)
          }
        })
      const unsub = subscribeBybitfxQuotes(key, (quote) => {
        if (cancelled || quote.last == null) {
          return
        }
        setQuotePrice(quote.last)
      })
      return () => {
        cancelled = true
        unsub()
      }
    }

    if (!isFxproChartTicker(fxproCnhCode)) {
      setLoading(false)
      return
    }

    const key = normalizeFxproTicker(fxproCnhCode)
    void fetchCtraderQuotes([key])
      .then((quotes) => {
        if (cancelled) {
          return
        }
        const q = quotes.get(key)
        if (q?.last != null) {
          setQuotePrice(q.last)
        }
        setLoading(false)
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn('FXPRO CNH quotes:', err)
          setLoading(false)
        }
      })
    const unsub = subscribeCtraderQuotes(key, (quote) => {
      if (cancelled || quote.last == null) {
        return
      }
      setQuotePrice(quote.last)
    })
    return () => {
      cancelled = true
      unsub()
    }
  }, [fxproCnhCode, fxproCnhTriple])

  /** Металл / ED / UCNY: ISS REST poll. */
  useEffect(() => {
    if (twoLegAlorPair || fxproCnhTriple || eurSiPair) {
      return
    }

    setRightLast(null)

    if (!quoteCode) {
      setQuotePrice(null)
      setLoading(false)
      return
    }

    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    const load = async (showLoading: boolean) => {
      if (showLoading) {
        setLoading(true)
      }
      try {
        const last = await fetchMoexIssLast(quoteCode)
        if (cancelled) {
          return
        }
        setQuotePrice(last)
        setLoading(false)
      } catch (err) {
        if (cancelled) {
          return
        }
        console.warn('LAST ISS для лотностей:', quoteCode, err)
        setLoading(false)
      }
    }

    void load(true)
    timer = setInterval(() => {
      void load(false)
    }, POLL_MS)

    return () => {
      cancelled = true
      if (timer) {
        clearInterval(timer)
      }
    }
  }, [quoteCode, twoLegAlorPair, fxproCnhTriple, eurSiPair])

  const resolved = useMemo(() => {
    if (metalKind) {
      return resolveMetalTripleLotRatios(metalKind, quotePrice)
    }
    if (edTriple) {
      return resolveEdFxTripleLotRatios(quotePrice)
    }
    if (ucnyTriple) {
      return resolveUcnyFxTripleLotRatios(quotePrice)
    }
    if (fxproCnhTriple) {
      return resolveFxproCnhTripleLotRatios(quotePrice)
    }
    if (siCnyPair) {
      return resolveSiCnyPairLotRatios(quotePrice, rightLast)
    }
    if (fxCnyrubfPair) {
      return resolveFxCnyrubfPairLotRatios(quotePrice, rightLast)
    }
    if (eurSiPair) {
      return resolveEurSiPairLotRatios(quotePrice, rightLast)
    }
    return {
      lotRatios: pair.lotRatios,
      defaultBaseLots: pair.defaultBaseLots,
    }
  }, [
    edTriple,
    eurSiPair,
    fxCnyrubfPair,
    fxproCnhTriple,
    metalKind,
    pair.defaultBaseLots,
    pair.lotRatios,
    quotePrice,
    rightLast,
    siCnyPair,
    ucnyTriple,
  ])

  const eurUsdQuote =
    eurSiPair && quotePrice != null && rightLast != null && rightLast > 0
      ? (quotePrice >= 1000 ? quotePrice / 1000 : quotePrice) /
        (rightLast >= 1000 ? rightLast / 1000 : rightLast)
      : null

  return {
    lotRatios: resolved.lotRatios,
    defaultBaseLots: resolved.defaultBaseLots,
    metalUsdPrice: metalKind ? quotePrice : null,
    metalCode: metalKind ? metalCode : null,
    quotePrice: eurSiPair ? eurUsdQuote : quotePrice,
    quoteCode: eurSiPair && leftCode && rightCode ? `${leftCode}/${rightCode}` : quoteCode,
    quoteLabel,
    loading:
      Boolean(quoteCode) &&
      loading &&
      (twoLegPair ? quotePrice == null || rightLast == null : quotePrice == null),
  }
}
