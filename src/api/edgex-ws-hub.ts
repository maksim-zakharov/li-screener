/**
 * Tab-хаб EdgeX public WS: depth + kline, refcount.
 */
import {
  edgexKlineTypeFromTf,
  resolveEdgexContractId,
  toEdgexContractName,
  type EdgexCandleBar,
  type EdgexDepthBook,
  type EdgexDepthLevel,
} from '@/api/edgex-futures'

const EDGEX_WS_URL = 'wss://edgex-quote-prod-v2.edgex.exchange/api/v1/public/ws'
const RECONNECT_MS = 2_000

type BookListener = (book: EdgexDepthBook) => void
type CandleListener = (bar: EdgexCandleBar) => void

interface BookRoom {
  listeners: Set<BookListener>
  symbol: string
  channel: string | null
  last: EdgexDepthBook | null
  bids: Map<string, number>
  asks: Map<string, number>
}

interface CandleRoom {
  listeners: Set<CandleListener>
  symbol: string
  klineType: string
  channel: string | null
  last: EdgexCandleBar | null
}

let ws: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let intentionalClose = false

const bookRooms = new Map<string, BookRoom>()
const candleRooms = new Map<string, CandleRoom>()
const bookByChannel = new Map<string, BookRoom>()
const candleByChannel = new Map<string, CandleRoom>()

function clearReconnect(): void {
  if (reconnectTimer != null) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
}

function sendJson(payload: object): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return
  }
  try {
    ws.send(JSON.stringify(payload))
  } catch (error) {
    console.warn('EdgeX WS send:', error)
  }
}

function bookToSnapshot(room: BookRoom): EdgexDepthBook {
  const bids: EdgexDepthLevel[] = Array.from(room.bids.entries())
    .map(([price, qty]) => ({ price: Number(price), qty }))
    .filter((l) => l.price > 0 && l.qty > 0)
    .sort((a, b) => b.price - a.price)
  const asks: EdgexDepthLevel[] = Array.from(room.asks.entries())
    .map(([price, qty]) => ({ price: Number(price), qty }))
    .filter((l) => l.price > 0 && l.qty > 0)
    .sort((a, b) => a.price - b.price)
  return { bids, asks }
}

function parseDepthLevel(row: unknown): { price: string; size: number } | null {
  if (Array.isArray(row)) {
    const price = String(row[0] ?? '')
    const size = Number(row[1] ?? 0)
    if (!price) return null
    return { price, size: Number.isFinite(size) ? size : 0 }
  }
  if (row == null || typeof row !== 'object') return null
  const item = row as { price?: unknown; size?: unknown }
  const price = item.price != null ? String(item.price) : ''
  const size = Number(item.size ?? 0)
  if (!price) return null
  return { price, size: Number.isFinite(size) ? size : 0 }
}

function handleDepth(channel: string, dataType: string, rows: unknown[]): void {
  const room = bookByChannel.get(channel)
  if (!room) return
  const isSnapshot = dataType === 'Snapshot' || dataType.toUpperCase() === 'SNAPSHOT'
  if (isSnapshot) {
    room.bids.clear()
    room.asks.clear()
  }
  for (const item of rows) {
    if (item == null || typeof item !== 'object') continue
    const depth = item as { bids?: unknown[]; asks?: unknown[] }
    const apply = (side: unknown[] | undefined, map: Map<string, number>) => {
      if (!Array.isArray(side)) return
      for (const row of side) {
        const parsed = parseDepthLevel(row)
        if (!parsed) continue
        if (parsed.size <= 0) map.delete(parsed.price)
        else map.set(parsed.price, parsed.size)
      }
    }
    apply(depth.bids, room.bids)
    apply(depth.asks, room.asks)
  }
  const book = bookToSnapshot(room)
  room.last = book
  for (const listener of room.listeners) {
    try {
      listener(book)
    } catch {
      // ignore
    }
  }
}

function handleKline(channel: string, rows: unknown[]): void {
  const room = candleByChannel.get(channel)
  if (!room) return
  for (const item of rows) {
    if (item == null || typeof item !== 'object') continue
    const k = item as Record<string, unknown>
    const tRaw = Number(k.startTime ?? k.klineTime ?? 0)
    if (!Number.isFinite(tRaw) || tRaw <= 0) continue
    const timeSec = tRaw > 1e12 ? Math.floor(tRaw / 1000) : Math.floor(tRaw)
    const bar: EdgexCandleBar = {
      time: timeSec,
      open: Number(k.openPrice ?? k.open),
      high: Number(k.highPrice ?? k.high),
      low: Number(k.lowPrice ?? k.low),
      close: Number(k.closePrice ?? k.close),
      volume: Number(k.volume ?? k.size ?? 0),
    }
    room.last = bar
    for (const listener of room.listeners) {
      try {
        listener(bar)
      } catch {
        // ignore
      }
    }
  }
}

function resubscribeAll(): void {
  for (const room of bookRooms.values()) {
    if (room.channel) {
      sendJson({ type: 'subscribe', channel: room.channel })
    }
  }
  for (const room of candleRooms.values()) {
    if (room.channel) {
      sendJson({ type: 'subscribe', channel: room.channel })
    }
  }
}

function ensureConnected(): void {
  if (typeof WebSocket === 'undefined') {
    return
  }
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return
  }
  intentionalClose = false
  clearReconnect()
  try {
    ws = new WebSocket(EDGEX_WS_URL)
  } catch (error) {
    console.warn('EdgeX WS open:', error)
    scheduleReconnect()
    return
  }
  ws.onopen = () => {
    resubscribeAll()
  }
  ws.onmessage = (ev) => {
    let message: {
      type?: string
      channel?: string
      time?: string
      content?: { dataType?: string; channel?: string; data?: unknown[] }
    }
    try {
      message = JSON.parse(String(ev.data)) as typeof message
    } catch {
      return
    }
    if (message.type === 'ping') {
      sendJson({ type: 'pong', time: message.time ?? String(Date.now()) })
      return
    }
    if (message.type !== 'quote-event') return
    const channel = message.channel ?? message.content?.channel ?? ''
    const dataType = message.content?.dataType ?? ''
    const rows = Array.isArray(message.content?.data) ? message.content!.data! : []
    if (channel.startsWith('depth.')) {
      handleDepth(channel, dataType, rows)
      return
    }
    if (channel.startsWith('kline.')) {
      handleKline(channel, rows)
    }
  }
  ws.onclose = () => {
    ws = null
    if (!intentionalClose && (bookRooms.size > 0 || candleRooms.size > 0)) {
      scheduleReconnect()
    }
  }
}

function scheduleReconnect(): void {
  clearReconnect()
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    ensureConnected()
  }, RECONNECT_MS)
}

function maybeCloseIdle(): void {
  if (bookRooms.size > 0 || candleRooms.size > 0) {
    return
  }
  intentionalClose = true
  clearReconnect()
  if (ws) {
    try {
      ws.close()
    } catch {
      // ignore
    }
    ws = null
  }
}

/**
 * Подписка на стакан EdgeX.
 */
export function subscribeEdgexOrderbook(symbol: string, onData: BookListener): () => void {
  const name = toEdgexContractName(symbol)
  if (!name) {
    return () => undefined
  }
  const key = `ob:${name}`
  let room = bookRooms.get(key)
  const isNew = !room
  if (!room) {
    room = {
      listeners: new Set(),
      symbol: name,
      channel: null,
      last: null,
      bids: new Map(),
      asks: new Map(),
    }
    bookRooms.set(key, room)
  }
  room.listeners.add(onData)
  if (room.last) {
    try {
      onData(room.last)
    } catch {
      // ignore
    }
  }
  ensureConnected()
  if (isNew) {
    void resolveEdgexContractId(name)
      .then((contractId) => {
        const current = bookRooms.get(key)
        if (!current) return
        const channel = `depth.${contractId}.200`
        current.channel = channel
        bookByChannel.set(channel, current)
        if (ws?.readyState === WebSocket.OPEN) {
          sendJson({ type: 'subscribe', channel })
        }
      })
      .catch((error: unknown) => {
        console.warn('EdgeX depth subscribe:', error)
      })
  }
  return () => {
    const current = bookRooms.get(key)
    if (!current) return
    current.listeners.delete(onData)
    if (current.listeners.size > 0) return
    if (current.channel) {
      sendJson({ type: 'unsubscribe', channel: current.channel })
      bookByChannel.delete(current.channel)
    }
    bookRooms.delete(key)
    maybeCloseIdle()
  }
}

/**
 * Подписка на kline EdgeX. `tf` — секунды Alor (`900`) или `15`.
 */
export function subscribeEdgexKline(symbol: string, tf: string, onData: CandleListener): () => void {
  const name = toEdgexContractName(symbol)
  const klineType = edgexKlineTypeFromTf(tf)
  if (!name || !klineType) {
    return () => undefined
  }
  const key = `kline:${name}:${klineType}`
  let room = candleRooms.get(key)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), symbol: name, klineType, channel: null, last: null }
    candleRooms.set(key, room)
  }
  room.listeners.add(onData)
  if (room.last) {
    try {
      onData(room.last)
    } catch {
      // ignore
    }
  }
  ensureConnected()
  if (isNew) {
    void resolveEdgexContractId(name)
      .then((contractId) => {
        const current = candleRooms.get(key)
        if (!current) return
        const channel = `kline.LAST_PRICE.${contractId}.${klineType}`
        current.channel = channel
        candleByChannel.set(channel, current)
        if (ws?.readyState === WebSocket.OPEN) {
          sendJson({ type: 'subscribe', channel })
        }
      })
      .catch((error: unknown) => {
        console.warn('EdgeX kline subscribe:', error)
      })
  }
  return () => {
    const current = candleRooms.get(key)
    if (!current) return
    current.listeners.delete(onData)
    if (current.listeners.size > 0) return
    if (current.channel) {
      sendJson({ type: 'unsubscribe', channel: current.channel })
      candleByChannel.delete(current.channel)
    }
    candleRooms.delete(key)
    maybeCloseIdle()
  }
}
