import { useEffect, useMemo, useState } from 'react'
import {
  isEdFxTriple,
  isUcnyFxTriple,
  resolveEdFuturesCode,
  resolveEdFxTripleLotRatios,
  resolveMetalFuturesCode,
  resolveMetalTripleKind,
  resolveMetalTripleLotRatios,
  resolveUcnyFuturesCode,
  resolveUcnyFxTripleLotRatios,
  type ArbPair,
} from '@/arbitrages/arb-pairs'
import { fetchMoexIssLast } from '@/arbitrages/moex-iss-last'

/** Обновление LAST металла / ED / UCNY. */
const POLL_MS = 30_000

/**
 * Динамические лотности:
 * - GLD/SLV тройники — от LAST GOLD/SILV;
 * - EUR/USD/ED — средняя USD-нога от LAST ED;
 * - SI/CNY/UCNY — средняя CNY-нога от LAST UCNY;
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
  /** LAST котируемого драйвера (металл / ED / UCNY) */
  quotePrice: number | null
  /** Тикер драйвера лотности */
  quoteCode: string | null
  /** Подпись драйвера в UI */
  quoteLabel: string | null
  /** Идёт загрузка цены */
  loading: boolean
} {
  const metalKind = useMemo(() => resolveMetalTripleKind(codes), [codes])
  const metalCode = useMemo(() => resolveMetalFuturesCode(codes), [codes])
  const edTriple = useMemo(() => isEdFxTriple(codes), [codes])
  const ucnyTriple = useMemo(() => isUcnyFxTriple(codes), [codes])
  const edCode = useMemo(() => (edTriple ? resolveEdFuturesCode(codes) : null), [codes, edTriple])
  const ucnyCode = useMemo(
    () => (ucnyTriple ? resolveUcnyFuturesCode(codes) : null),
    [codes, ucnyTriple],
  )
  const quoteCode = metalCode ?? edCode ?? ucnyCode
  const quoteLabel =
    metalCode != null ? 'Металл' : edCode != null ? 'ED' : ucnyCode != null ? 'UCNY' : null

  const [quotePrice, setQuotePrice] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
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
  }, [quoteCode])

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
    return {
      lotRatios: pair.lotRatios,
      defaultBaseLots: pair.defaultBaseLots,
    }
  }, [edTriple, metalKind, pair.defaultBaseLots, pair.lotRatios, quotePrice, ucnyTriple])

  return {
    lotRatios: resolved.lotRatios,
    defaultBaseLots: resolved.defaultBaseLots,
    metalUsdPrice: metalKind ? quotePrice : null,
    metalCode: metalKind ? metalCode : null,
    quotePrice,
    quoteCode,
    quoteLabel,
    loading: Boolean(quoteCode) && loading && quotePrice == null,
  }
}
