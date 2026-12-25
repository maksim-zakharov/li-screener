/**
 * Tab-хаб Aster USDT-M fstream: markPrice + kline + depth + aggTrade, refcount.
 */

const ASTER_WS_URL = 'wss://fstream.asterdex.com/ws'
const RECONNECT_MS = 2_000

/** Котировка mark/last. */
export interface AsterWsQuote {
  /** Символ XAUUSDT */
  symbol: string
  /** Mark / last */
  last: number
}

/** Свеча (unix sec). */
export interface AsterWsCandle {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/** Уровень стакана Aster. */
export interface AsterBookLevel {
  /** Цена */
  price: number
  /** Объём */
  qty: number
}

/** Снимок стакана Aster. */
export interface AsterOrderbook {
  bids: AsterBookLevel[]
  asks: AsterBookLevel[]
}

/** Публичная сделка Aster (`aggTrade`) для ленты стакана. */
export interface AsterWsTrade {
  /** aggTrade id */
  id: string
  /** Время, мс */
  timeMs: number
  /** Цена */
  price: number
  /** Объём в монете */
  qty: number
  /** Сторона тейкера */
  side: 'buy' | 'sell'
}

type QuoteListener = (quote: AsterWsQuote) => void
type CandleListener = (bar: AsterWsCandle) => void
type BookListener = (book: AsterOrderbook) => void
type TradeListener = (trades: AsterWsTrade[]) => void

interface StreamRoom<T> {
  /** Слушатели */
  listeners: Set<(data: T) => void>
  /** Stream id */
  stream: string
  /** Последнее значение */
  last: T | null
}

interface TradeRoom {
  /** Слушатели сделок */
  listeners: Set<TradeListener>
  /** Stream id */
  stream: string
}

let ws: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let intentionalClose = false
let nextReqId = 1

const quoteRooms = new Map<string, StreamRoom<AsterWsQuote>>()
const candleRooms = new Map<string, StreamRoom<AsterWsCandle>>()
const bookRooms = new Map<string, StreamRoom<AsterOrderbook>>()
const tradeRooms = new Map<string, TradeRoom>()

function clearReconnect(): void {
  if (reconnectTimer != null) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
}

function send(msg: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return
  }
  try {
    ws.send(JSON.stringify(msg))
  } catch (error) {
    console.warn('Aster WS send:', error)
  }
}

function allStreams(): string[] {
  return [
    ...[...quoteRooms.values()].map((r) => r.stream),
    ...[...candleRooms.values()].map((r) => r.stream),
    ...[...bookRooms.values()].map((r) => r.stream),
    ...[...tradeRooms.values()].map((r) => r.stream),
  ]
}

function subscribeStreams(streams: string[]): void {
  if (streams.length === 0) {
    return
  }
  send({ method: 'SUBSCRIBE', params: streams, id: nextReqId++ })
}

function unsubscribeStreams(streams: string[]): void {
  if (streams.length === 0) {
    return
  }
  send({ method: 'UNSUBSCRIBE', params: streams, id: nextReqId++ })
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
    ws = new WebSocket(ASTER_WS_URL)
  } catch (error) {
    console.warn('Aster WS open:', error)
    scheduleReconnect()
    return
  }

  ws.onopen = () => {
    const streams = allStreams()
    if (streams.length > 0) {
      subscribeStreams(streams)
    }
  }

  ws.onmessage = (ev) => {
    try {
      const message = JSON.parse(String(ev.data)) as Record<string, unknown>
      /** Как Binance/Aster fstream + smartmoney: ACK и JSON ping. */
      if (message.result === null && message.id != null) {
        return
      }
      if (typeof message.code === 'number' && message.msg) {
        return
      }
      if (message.ping != null) {
        send({ pong: message.ping })
        return
      }
      const payload = (message.data ?? message) as Record<string, unknown>
      if (payload.ping != null) {
        send({ pong: payload.ping })
        return
      }
      const event = String(payload.e ?? '')
      if (event === 'aggTrade') {
        handleAggTrade(payload)
        return
      }
      if (event === 'markPriceUpdate' || (payload.s && payload.p && !payload.k && payload.q == null)) {
        handleMarkPrice(payload)
        return
      }
      if (event === 'kline' || payload.k) {
        handleKline(payload)
        return
      }
      if (Array.isArray(payload.bids) || Array.isArray(payload.b) || event === 'depthUpdate') {
        handleDepth(payload)
      }
    } catch (error) {
      console.warn('Aster WS message:', error)
    }
  }

  ws.onerror = () => {
    // onclose → reconnect
  }

  ws.onclose = () => {
    ws = null
    if (
      !intentionalClose &&
      (quoteRooms.size > 0 || candleRooms.size > 0 || bookRooms.size > 0 || tradeRooms.size > 0)
    ) {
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
  if (quoteRooms.size > 0 || candleRooms.size > 0 || bookRooms.size > 0 || tradeRooms.size > 0) {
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

function handleMarkPrice(payload: Record<string, unknown>): void {
  const symbol = String(payload.s ?? '')
    .trim()
    .toUpperCase()
  const last = Number(payload.p ?? payload.markPrice)
  if (!symbol || !(last > 0) || !Number.isFinite(last)) {
    return
  }
  const stream = `${symbol.toLowerCase()}@markPrice@1s`
  const room = quoteRooms.get(stream) ?? quoteRooms.get(`${symbol.toLowerCase()}@markPrice`)
  if (!room) {
    return
  }
  const quote: AsterWsQuote = { symbol, last }
  room.last = quote
  for (const listener of room.listeners) {
    try {
      listener(quote)
    } catch {
      // ignore
    }
  }
}

function handleKline(payload: Record<string, unknown>): void {
  const k = payload.k as Record<string, unknown> | undefined
  if (!k) {
    return
  }
  const symbol = String(k.s ?? payload.s ?? '')
    .trim()
    .toUpperCase()
  const interval = String(k.i ?? '').trim()
  if (!symbol || !interval) {
    return
  }
  const stream = `${symbol.toLowerCase()}@kline_${interval}`
  const room = candleRooms.get(stream)
  if (!room) {
    return
  }
  const tMs = Number(k.t)
  const open = Number(k.o)
  const high = Number(k.h)
  const low = Number(k.l)
  const close = Number(k.c)
  const volume = Number(k.v ?? 0)
  if (!(tMs > 0) || ![open, high, low, close].every(Number.isFinite)) {
    return
  }
  const bar: AsterWsCandle = {
    time: Math.floor(tMs / 1000),
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) ? volume : 0,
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

/**
 * Подписка на markPrice.
 */
export function subscribeAsterMarkPrice(symbol: string, onData: QuoteListener): () => void {
  const sym = symbol.trim().toUpperCase()
  if (!sym) {
    return () => undefined
  }
  const stream = `${sym.toLowerCase()}@markPrice@1s`
  let room = quoteRooms.get(stream)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), stream, last: null }
    quoteRooms.set(stream, room)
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
  if (isNew && ws?.readyState === WebSocket.OPEN) {
    subscribeStreams([stream])
  }

  return () => {
    const current = quoteRooms.get(stream)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    quoteRooms.delete(stream)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeStreams([stream])
    }
    maybeCloseIdle()
  }
}

function mapAsterBookSide(raw: unknown, desc: boolean): AsterBookLevel[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const out: AsterBookLevel[] = []
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 2) continue
    const price = Number(row[0])
    const qty = Number(row[1])
    if (!(price > 0) || !(qty > 0) || !Number.isFinite(price) || !Number.isFinite(qty)) continue
    out.push({ price, qty })
  }
  return out.sort((a, b) => (desc ? b.price - a.price : a.price - b.price))
}

function handleDepth(payload: Record<string, unknown>): void {
  const symbol = String(payload.s ?? '')
    .trim()
    .toUpperCase()
  const book: AsterOrderbook = {
    bids: mapAsterBookSide(payload.bids ?? payload.b, true),
    asks: mapAsterBookSide(payload.asks ?? payload.a, false),
  }
  if (book.bids.length === 0 && book.asks.length === 0) {
    return
  }
  if (symbol) {
    const stream = `${symbol.toLowerCase()}@depth20@100ms`
    const room = bookRooms.get(stream)
    if (!room) {
      return
    }
    room.last = book
    for (const listener of room.listeners) {
      try {
        listener(book)
      } catch {
        // ignore
      }
    }
    return
  }
  if (bookRooms.size === 1) {
    const room = [...bookRooms.values()][0]
    if (!room) return
    room.last = book
    for (const listener of room.listeners) {
      try {
        listener(book)
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Подписка на частичный стакан `@depth20@100ms`.
 */
export function subscribeAsterOrderbook(symbol: string, onData: BookListener): () => void {
  const sym = symbol.trim().toUpperCase()
  if (!sym) {
    return () => undefined
  }
  const stream = `${sym.toLowerCase()}@depth20@100ms`
  let room = bookRooms.get(stream)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), stream, last: null }
    bookRooms.set(stream, room)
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
  if (isNew && ws?.readyState === WebSocket.OPEN) {
    subscribeStreams([stream])
  }
  return () => {
    const current = bookRooms.get(stream)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    bookRooms.delete(stream)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeStreams([stream])
    }
    maybeCloseIdle()
  }
}

/**
 * Маппинг Aster `aggTrade` / REST aggTrades. `m` = buyer is maker → тейкер продаёт.
 */
export function mapAsterAggTrade(raw: unknown): AsterWsTrade | null {
  if (raw == null || typeof raw !== 'object') {
    return null
  }
  const item = raw as { a?: unknown; T?: unknown; E?: unknown; p?: unknown; q?: unknown; m?: unknown }
  const price = Number(item.p)
  const qty = Number(item.q)
  const timeMs = Number(item.T ?? item.E)
  if (!(price > 0) || !(qty > 0) || !(timeMs > 0) || !Number.isFinite(price) || !Number.isFinite(qty)) {
    return null
  }
  const maker = item.m === true || item.m === 'true'
  const side: 'buy' | 'sell' = maker ? 'sell' : 'buy'
  const id = item.a != null && String(item.a) !== '' ? String(item.a) : `${timeMs}|${price}|${qty}|${side}`
  return { id, timeMs: Math.floor(timeMs), price, qty, side }
}

function handleAggTrade(payload: Record<string, unknown>): void {
  const symbol = String(payload.s ?? '')
    .trim()
    .toUpperCase()
  const trade = mapAsterAggTrade(payload)
  if (!symbol || !trade) {
    return
  }
  const stream = `${symbol.toLowerCase()}@aggTrade`
  const room = tradeRooms.get(stream)
  if (!room) {
    return
  }
  for (const listener of room.listeners) {
    try {
      listener([trade])
    } catch {
      // ignore
    }
  }
}

/**
 * Подписка на агрегированные сделки Aster (`@aggTrade`).
 */
export function subscribeAsterTrades(symbol: string, onData: TradeListener): () => void {
  const sym = symbol.trim().toUpperCase()
  if (!sym) {
    return () => undefined
  }
  const stream = `${sym.toLowerCase()}@aggTrade`
  let room = tradeRooms.get(stream)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), stream }
    tradeRooms.set(stream, room)
  }
  room.listeners.add(onData)
  ensureConnected()
  if (isNew && ws?.readyState === WebSocket.OPEN) {
    subscribeStreams([stream])
  }
  return () => {
    const current = tradeRooms.get(stream)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    tradeRooms.delete(stream)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeStreams([stream])
    }
    maybeCloseIdle()
  }
}

/**
 * Подписка на kline (`15m`).
 */
export function subscribeAsterKline(
  symbol: string,
  interval: string,
  onData: CandleListener,
): () => void {
  const sym = symbol.trim().toUpperCase()
  const iv = interval.trim()
  if (!sym || !iv) {
    return () => undefined
  }
  const stream = `${sym.toLowerCase()}@kline_${iv}`
  let room = candleRooms.get(stream)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), stream, last: null }
    candleRooms.set(stream, room)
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
  if (isNew && ws?.readyState === WebSocket.OPEN) {
    subscribeStreams([stream])
  }

  return () => {
    const current = candleRooms.get(stream)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    candleRooms.delete(stream)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeStreams([stream])
    }
    maybeCloseIdle()
  }
}
