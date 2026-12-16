/** ГО и объём 1 контракта MOEX из Alor Security + Quotes (без ISS). */

import { Exchange } from 'alor-api'
import { ensureAlorAccessToken } from '@/api/alor-client'
import { fetchAlorQuotesSnapshot } from '@/api/alor-quotes-hub'
import { alorSharedRpc } from '@/api/shared-ws/alor-shared-bridge'
import { extractLegPrices } from '@/arbitrages/arb-quote'

/** minstep / pricestep с Alor Security. */
export interface AlorMoexPnlScale {
  /** Шаг цены */
  minstep: number
  /** Стоимость шага ₽ на 1 лот */
  pricestep: number
}

/** Метрики одной MOEX-ноги. */
export interface AlorMoexLegMetrics {
  /** Объём 1 контракта ₽ */
  volumeRub: number | null
  /** ГО (marginbuy) ₽ */
  marginRub: number | null
}

/**
 * Bare-тикер без `MOEX:`.
 */
export function bareMoexLegCode(symbol: string): string {
  return symbol.replace(/^MOEX:/i, '').trim()
}

/**
 * Объём 1 контракта ₽: цена / minstep × pricestep.
 */
export function calcAlorMoexContractVolumeRub(
  price: number,
  scale: AlorMoexPnlScale,
): number | null {
  if (!Number.isFinite(price) || price <= 0) {
    return null
  }
  if (!(scale.minstep > 0) || !(scale.pricestep > 0)) {
    return null
  }
  return (price / scale.minstep) * scale.pricestep
}

/**
 * Парсит minstep / pricestep из Alor Security (Simple/Heavy).
 */
export function parseAlorMoexPnlScale(
  row: Record<string, unknown> | null | undefined,
): AlorMoexPnlScale | null {
  if (row == null) {
    return null
  }
  const minstepRaw = row.minstep ?? row.minStep ?? row.MinStep
  const pricestepRaw = row.pricestep ?? row.priceStep ?? row.stepPrice ?? row.PriceStep
  const lotsizeRaw = row.lotsize ?? row.lotSize ?? row.LotSize
  const minstep =
    typeof minstepRaw === 'number' ? minstepRaw : Number.parseFloat(String(minstepRaw ?? ''))
  let pricestep =
    typeof pricestepRaw === 'number'
      ? pricestepRaw
      : Number.parseFloat(String(pricestepRaw ?? ''))
  const lotsize =
    typeof lotsizeRaw === 'number' ? lotsizeRaw : Number.parseFloat(String(lotsizeRaw ?? ''))

  if (!Number.isFinite(minstep) || minstep <= 0) {
    return null
  }
  if (!Number.isFinite(pricestep) || pricestep <= 0) {
    const effectiveLot = Number.isFinite(lotsize) && lotsize > 0 ? lotsize : 1
    pricestep = effectiveLot * minstep
  }
  return { minstep, pricestep }
}

/**
 * ГО ₽: `marginbuy` (fallback `marginsell`).
 */
export function parseAlorMoexMarginRub(
  row: Record<string, unknown> | null | undefined,
): number | null {
  if (row == null) {
    return null
  }
  const raw = row.marginbuy ?? row.marginBuy ?? row.marginsell ?? row.marginSell
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

function finitePositive(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Last/mid из строки Security, если Quotes ещё нет. */
export function parseAlorMoexSecurityLast(
  row: Record<string, unknown> | null | undefined,
): number | null {
  if (row == null) {
    return null
  }
  const direct =
    finitePositive(row.last_price) ??
    finitePositive(row.lastPrice) ??
    finitePositive(row.last) ??
    finitePositive(row.prevprice) ??
    finitePositive(row.prevPrice)
  if (direct != null) {
    return direct
  }
  const bid = finitePositive(row.bid)
  const ask = finitePositive(row.ask)
  if (bid != null && ask != null) {
    return (bid + ask) / 2
  }
  return bid ?? ask
}

function securityRowFromResponse(row: unknown): Record<string, unknown> | null {
  if (row == null) {
    return null
  }
  if (Array.isArray(row)) {
    return row.length > 0 ? securityRowFromResponse(row[0]) : null
  }
  if (typeof row !== 'object') {
    return null
  }
  const obj = row as Record<string, unknown>
  if (
    obj.minstep != null ||
    obj.minStep != null ||
    obj.pricestep != null ||
    obj.priceStep != null ||
    obj.marginbuy != null
  ) {
    return obj
  }
  const nested = obj.data ?? obj.result ?? obj.payload ?? obj.security
  if (nested != null && nested !== row) {
    return securityRowFromResponse(nested)
  }
  return obj
}

async function fetchMoexSecurityRow(bare: string): Promise<Record<string, unknown> | null> {
  const shared = alorSharedRpc<Record<string, unknown>>('getSecurity', {
    symbol: bare,
    exchange: 'MOEX',
  })
  if (shared) {
    try {
      const row = await shared
      const parsed = securityRowFromResponse(row)
      if (parsed) {
        return parsed
      }
    } catch {
      // fall through → REST
    }
  }

  try {
    const api = await ensureAlorAccessToken()
    const row = (await api.instruments.getSecurityByExchangeAndSymbol({
      symbol: bare,
      exchange: Exchange.MOEX,
      format: 'Simple',
    })) as unknown
    return securityRowFromResponse(row)
  } catch {
    return null
  }
}

/**
 * Метрики одной MOEX-ноги: Alor Security + last из Quotes.
 */
export async function fetchAlorMoexLegMetrics(symbol: string): Promise<AlorMoexLegMetrics> {
  const bare = bareMoexLegCode(symbol)
  if (!bare) {
    return { volumeRub: null, marginRub: null }
  }
  try {
    const [securityRow, quotes] = await Promise.all([
      fetchMoexSecurityRow(bare),
      fetchAlorQuotesSnapshot([bare], 'MOEX'),
    ])
    const scale = parseAlorMoexPnlScale(securityRow)
    const marginRub = parseAlorMoexMarginRub(securityRow)
    const quoteLast = extractLegPrices(quotes.get(bare) ?? quotes.get(bare.toUpperCase())).last
    const price = quoteLast ?? parseAlorMoexSecurityLast(securityRow)
    const volumeRub =
      scale != null && price != null ? calcAlorMoexContractVolumeRub(price, scale) : null
    return { volumeRub, marginRub }
  } catch (err) {
    console.warn('Alor MOEX метрики:', bare, err)
    return { volumeRub: null, marginRub: null }
  }
}

/**
 * Batch: ГО + объём по кодам (параллельно).
 */
export async function fetchAlorMoexLegMetricsByCode(
  codes: readonly string[],
): Promise<Record<string, AlorMoexLegMetrics>> {
  const unique = [...new Set(codes.map((c) => c.trim()).filter(Boolean))]
  const out: Record<string, AlorMoexLegMetrics> = {}
  if (unique.length === 0) {
    return out
  }

  const bares = unique.map(bareMoexLegCode).filter(Boolean)
  const quotes = await fetchAlorQuotesSnapshot(bares, 'MOEX').catch(() => new Map())

  await Promise.all(
    unique.map(async (code) => {
      const bare = bareMoexLegCode(code)
      if (!bare) {
        out[code] = { volumeRub: null, marginRub: null }
        return
      }
      try {
        const securityRow = await fetchMoexSecurityRow(bare)
        const scale = parseAlorMoexPnlScale(securityRow)
        const marginRub = parseAlorMoexMarginRub(securityRow)
        let quote = quotes.get(bare)
        if (quote == null) {
          for (const [key, value] of quotes) {
            if (key.trim().toUpperCase() === bare.toUpperCase()) {
              quote = value
              break
            }
          }
        }
        const price = extractLegPrices(quote).last ?? parseAlorMoexSecurityLast(securityRow)
        const volumeRub =
          scale != null && price != null ? calcAlorMoexContractVolumeRub(price, scale) : null
        out[code] = { volumeRub, marginRub }
      } catch (err) {
        console.warn('Alor MOEX метрики:', bare, err)
        out[code] = { volumeRub: null, marginRub: null }
      }
    }),
  )

  return out
}
