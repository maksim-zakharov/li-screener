import { resolveAsterFapiUrl } from '@/api/aster-futures'
import { mapAsterAggTrade, subscribeAsterTrades } from '@/api/aster-futures-ws-hub'
import { subscribeEdgexTrades } from '@/api/edgex-ws-hub'
import { postHyperliquidInfo } from '@/api/hyperliquid-info'
import { mapHyperliquidPublicTrade, subscribeHyperliquidTrades } from '@/api/hyperliquid-ws-hub'
import type { ScalpingOrderbookTrade } from '@/pages/Scalping/scalping-orderbook-types'
import { findPerpDexVenueByExchange } from './perpdex-venues'

/** Сделка ленты PerpDex с ключом дедупа. */
export interface PerpDexTapeTrade extends ScalpingOrderbookTrade {
  /** Id биржи или fingerprint */
  id: string
}

function toTapeTrade(trade: {
  id: string
  timeMs: number
  price: number
  qty: number
  side: 'buy' | 'sell'
}): PerpDexTapeTrade {
  return {
    id: trade.id,
    timeMs: trade.timeMs,
    price: trade.price,
    qty: trade.qty,
    quoteQty: trade.qty * trade.price,
    side: trade.side,
  }
}

function sortTapeTrades(trades: PerpDexTapeTrade[]): PerpDexTapeTrade[] {
  return trades.sort((a, b) => a.timeMs - b.timeMs || a.id.localeCompare(b.id))
}

/**
 * Live-лента ноги PerpDex.
 */
export function subscribePerpDexTrades(
  exchange: string,
  quoteSymbol: string,
  onTrades: (trades: PerpDexTapeTrade[]) => void,
): () => void {
  const venue = findPerpDexVenueByExchange(exchange)
  const symbol = quoteSymbol.trim()
  if (!venue || !symbol) {
    return () => undefined
  }

  const emit = (trades: PerpDexTapeTrade[]) => {
    if (trades.length > 0) onTrades(trades)
  }

  if (venue.id === 'hyperliquid') {
    return subscribeHyperliquidTrades(symbol, (batch) => {
      emit(batch.map(toTapeTrade))
    })
  }

  if (venue.id === 'aster') {
    return subscribeAsterTrades(symbol, (batch) => {
      emit(batch.map(toTapeTrade))
    })
  }

  return subscribeEdgexTrades(symbol, (batch) => {
    emit(batch.map(toTapeTrade))
  })
}

async function fetchHyperliquidTradesSeed(coin: string): Promise<PerpDexTapeTrade[]> {
  const raw = await postHyperliquidInfo({ type: 'recentTrades', coin })
  const rows = Array.isArray(raw) ? raw : []
  const out: PerpDexTapeTrade[] = []
  for (const row of rows) {
    const trade = mapHyperliquidPublicTrade(row)
    if (trade) out.push(toTapeTrade(trade))
  }
  return sortTapeTrades(out)
}

async function fetchAsterTradesSeed(symbol: string): Promise<PerpDexTapeTrade[]> {
  const qs = new URLSearchParams({ symbol: symbol.toUpperCase(), limit: '200' })
  const res = await fetch(`${resolveAsterFapiUrl('/fapi/v1/aggTrades')}?${qs}`)
  if (!res.ok) {
    throw new Error(`Aster aggTrades HTTP ${res.status}`)
  }
  const raw = (await res.json()) as unknown
  const rows = Array.isArray(raw) ? raw : []
  const out: PerpDexTapeTrade[] = []
  for (const row of rows) {
    const trade = mapAsterAggTrade(row)
    if (trade) out.push(toTapeTrade(trade))
  }
  return sortTapeTrades(out)
}

/**
 * REST seed ленты: HL recentTrades, Aster aggTrades. У EdgeX истории нет — снимок даёт WS.
 */
export async function fetchPerpDexTradesSeed(
  exchange: string,
  quoteSymbol: string,
  signal?: AbortSignal,
): Promise<PerpDexTapeTrade[]> {
  const venue = findPerpDexVenueByExchange(exchange)
  const symbol = quoteSymbol.trim()
  if (!venue || !symbol) {
    return []
  }
  if (signal?.aborted) {
    return []
  }
  if (venue.id === 'hyperliquid') {
    return fetchHyperliquidTradesSeed(symbol)
  }
  if (venue.id === 'aster') {
    return fetchAsterTradesSeed(symbol)
  }
  return []
}
