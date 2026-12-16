/**
 * Tab-хаб Binance USDT-M fstream: markPrice + kline, refcount.
 */

const BN_WS_URL = 'wss://fstream.binance.com/ws'
const RECONNECT_MS = 2_000

/** Котировка mark/last. */
export interface BnWsQuote {
  /** Символ XAUUSDT */
  symbol: string
  /** Mark / last */
  last: number
}

/** Свеча BN (unix sec). */
export interface BnWsCandle {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

type QuoteListener = (quote: BnWsQuote) => void
type CandleListener = (bar: BnWsCandle) => void

interface StreamRoom<T> {
  /** Слушатели */
  listeners: Set<(data: T) => void>
  /** Stream id (`xauusdt@markPrice`) */
  stream: string
  /** Последнее значение */
  last: T | null
}

let ws: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let intentionalClose = false
let nextReqId = 1

const quoteRooms = new Map<string, StreamRoom<BnWsQuote>>()
const candleRooms = new Map<string, StreamRoom<BnWsCandle>>()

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
    console.warn('BN WS send:', error)
  }
}

function allStreams(): string[] {
  return [
    ...[...quoteRooms.values()].map((r) => r.stream),
    ...[...candleRooms.values()].map((r) => r.stream),
  ]
}

function subscribeStreams(streams: string[]): void {
  if (streams.length === 0) {
    return
  }
  send({
    method: 'SUBSCRIBE',
    params: streams,
    id: nextReqId++,
  })
}

function unsubscribeStreams(streams: string[]): void {
  if (streams.length === 0) {
    return
  }
  send({
    method: 'UNSUBSCRIBE',
    params: streams,
    id: nextReqId++,
  })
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
    ws = new WebSocket(BN_WS_URL)
  } catch (error) {
    console.warn('BN WS open:', error)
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
      /**
       * Как smartmoney BinanceFuturesWsClient.onMessage:
       * ACK subscribe/unsubscribe и JSON ping/pong.
       */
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
      if (event === 'markPriceUpdate' || (payload.s && payload.p && !payload.k)) {
        handleMarkPrice(payload)
        return
      }
      if (event === 'kline' || payload.k) {
        handleKline(payload)
      }
    } catch (error) {
      console.warn('BN WS message:', error)
    }
  }

  ws.onerror = () => {
    // onclose → reconnect
  }

  ws.onclose = () => {
    ws = null
    if (!intentionalClose && (quoteRooms.size > 0 || candleRooms.size > 0)) {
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
  if (quoteRooms.size > 0 || candleRooms.size > 0) {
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
  const quote: BnWsQuote = { symbol, last }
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
  const bar: BnWsCandle = {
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
 * Подписка на markPrice символа USDT-M.
 */
export function subscribeBinanceMarkPrice(
  symbol: string,
  onData: QuoteListener,
): () => void {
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

/**
 * Подписка на kline (`15m`).
 */
export function subscribeBinanceKline(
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
