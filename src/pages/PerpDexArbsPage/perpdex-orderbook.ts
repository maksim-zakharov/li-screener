import { subscribeAsterOrderbook } from '@/api/aster-futures-ws-hub'
import { subscribeEdgexOrderbook } from '@/api/edgex-ws-hub'
import { subscribeHyperliquidOrderbook } from '@/api/hyperliquid-ws-hub'
import type { ScalpingOrderbookBook } from '@/pages/Scalping/scalping-orderbook-types'
import { findPerpDexVenueByExchange } from './perpdex-venues'

/**
 * Live-стакан ноги PerpDex по WebSocket.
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

  if (venue.id === 'hyperliquid') {
    const unsubWs = subscribeHyperliquidOrderbook(symbol, (book) => {
      emit({ bids: book.bids, asks: book.asks })
    })
    return () => {
      cancelled = true
      unsubWs()
    }
  }

  if (venue.id === 'aster') {
    const unsubWs = subscribeAsterOrderbook(symbol, (book) => {
      emit({ bids: book.bids, asks: book.asks })
    })
    return () => {
      cancelled = true
      unsubWs()
    }
  }

  const unsubWs = subscribeEdgexOrderbook(symbol, (book) => {
    emit({
      bids: book.bids.map((l) => ({ price: l.price, qty: l.qty })),
      asks: book.asks.map((l) => ({ price: l.price, qty: l.qty })),
    })
  })
  return () => {
    cancelled = true
    unsubWs()
  }
}
