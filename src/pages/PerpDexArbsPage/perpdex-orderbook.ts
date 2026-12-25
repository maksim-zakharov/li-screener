import { resolveAsterFapiUrl } from '@/api/aster-futures'
import { subscribeAsterOrderbook } from '@/api/aster-futures-ws-hub'
import { fetchEdgexOrderbookDepth } from '@/api/edgex-futures'
import { subscribeEdgexOrderbook } from '@/api/edgex-ws-hub'
import { postHyperliquidInfo } from '@/api/hyperliquid-info'
import { subscribeHyperliquidOrderbook } from '@/api/hyperliquid-ws-hub'
import type { ScalpingOrderbookBook, ScalpingOrderbookLevel } from '@/pages/Scalping/scalping-orderbook-types'
import { findPerpDexVenueByExchange } from './perpdex-venues'

function mapLevels(rows: unknown, priceKey: 'px' | 0, qtyKey: 'sz' | 1, desc: boolean): ScalpingOrderbookLevel[] {
  if (!Array.isArray(rows)) return []
  const out: ScalpingOrderbookLevel[] = []
  for (const row of rows) {
    if (Array.isArray(row)) {
      const price = Number(row[0])
      const qty = Number(row[1])
      if (price > 0 && qty > 0) out.push({ price, qty })
      continue
    }
    if (row != null && typeof row === 'object') {
      const item = row as Record<string, unknown>
      const price = Number(priceKey === 'px' ? item.px : item.price)
      const qty = Number(qtyKey === 'sz' ? item.sz : item.qty ?? item.size)
      if (price > 0 && qty > 0) out.push({ price, qty })
    }
  }
  return out.sort((a, b) => (desc ? b.price - a.price : a.price - b.price))
}

async function fetchHyperliquidBook(coin: string): Promise<ScalpingOrderbookBook> {
  const raw = await postHyperliquidInfo({ type: 'l2Book', coin })
  const payload = raw && typeof raw === 'object' ? (raw as { levels?: unknown }) : {}
  const levels = Array.isArray(payload.levels) ? payload.levels : []
  return {
    bids: mapLevels(levels[0], 'px', 'sz', true),
    asks: mapLevels(levels[1], 'px', 'sz', false),
  }
}

async function fetchAsterBook(symbol: string): Promise<ScalpingOrderbookBook> {
  const qs = new URLSearchParams({ symbol: symbol.toUpperCase(), limit: '50' })
  const res = await fetch(`${resolveAsterFapiUrl('/fapi/v1/depth')}?${qs}`)
  if (!res.ok) {
    throw new Error(`Aster depth HTTP ${res.status}`)
  }
  const raw = (await res.json()) as { bids?: unknown; asks?: unknown }
  return {
    bids: mapLevels(raw.bids, 0, 1, true),
    asks: mapLevels(raw.asks, 0, 1, false),
  }
}

/**
 * Live-стакан ноги PerpDex: WS + REST-снимок.
 */
export function subscribePerpDexOrderbook(
  exchange: string,
  quoteSymbol: string,
  onBook: (book: ScalpingOrderbookBook) => void,
): () => void {
  const venue = findPerpDexVenueByExchange(exchange)
  const symbol = quoteSymbol.trim()
  if (!venue || !symbol) {
    return () => undefined
  }

  let cancelled = false
  const emit = (book: ScalpingOrderbookBook) => {
    if (!cancelled) onBook(book)
  }

  const poll = (load: () => Promise<ScalpingOrderbookBook>) => {
    const tick = () => {
      void load()
        .then(emit)
        .catch(() => undefined)
    }
    tick()
    const timer = window.setInterval(tick, 1500)
    return () => {
      window.clearInterval(timer)
    }
  }

  if (venue.id === 'hyperliquid') {
    const unsubWs = subscribeHyperliquidOrderbook(symbol, (book) => {
      emit({ bids: book.bids, asks: book.asks })
    })
    const stopPoll = poll(() => fetchHyperliquidBook(symbol))
    return () => {
      cancelled = true
      unsubWs()
      stopPoll()
    }
  }

  if (venue.id === 'aster') {
    const unsubWs = subscribeAsterOrderbook(symbol, (book) => {
      emit({ bids: book.bids, asks: book.asks })
    })
    const stopPoll = poll(() => fetchAsterBook(symbol))
    return () => {
      cancelled = true
      unsubWs()
      stopPoll()
    }
  }

  const unsubWs = subscribeEdgexOrderbook(symbol, (book) => {
    emit({
      bids: book.bids.map((l) => ({ price: l.price, qty: l.qty })),
      asks: book.asks.map((l) => ({ price: l.price, qty: l.qty })),
    })
  })
  const stopPoll = poll(async () => {
    const book = await fetchEdgexOrderbookDepth(symbol, 200)
    return {
      bids: book.bids.map((l) => ({ price: l.price, qty: l.qty })),
      asks: book.asks.map((l) => ({ price: l.price, qty: l.qty })),
    }
  })
  return () => {
    cancelled = true
    unsubWs()
    stopPoll()
  }
}
