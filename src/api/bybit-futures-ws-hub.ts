/**
 * Tab-хаб Bybit linear v5: tickers + kline, refcount.
 */

const BYBIT_WS_URL = 'wss://stream.bybit.com/v5/public/linear'
const RECONNECT_MS = 2_000
const PING_MS = 20_000

/** Котировка last/mark. */
export interface BybitWsQuote {
  /** Символ XAUUSDT */
  symbol: string
  /** Last / mark */
  last: number
}

/** Свеча (unix sec). */
export interface BybitWsCandle {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

type QuoteListener = (quote: BybitWsQuote) => void
type CandleListener = (bar: BybitWsCandle) => void

interface TopicRoom<T> {
  /** Слушатели */
  listeners: Set<(data: T) => void>
  /** Topic `tickers.XAUUSDT` / `kline.15.XAUUSDT` */
  topic: string
  /** Последнее значение */
  last: T | null
}

let ws: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null
let intentionalClose = false

const quoteRooms = new Map<string, TopicRoom<BybitWsQuote>>()
const candleRooms = new Map<string, TopicRoom<BybitWsCandle>>()

function clearReconnect(): void {
  if (reconnectTimer != null) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
}

function clearPing(): void {
  if (pingTimer != null) {
    clearInterval(pingTimer)
    pingTimer = null
  }
}

function send(msg: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return
  }
  try {
    ws.send(JSON.stringify(msg))
  } catch (error) {
    console.warn('Bybit WS send:', error)
  }
}

function allTopics(): string[] {
  return [
    ...[...quoteRooms.values()].map((r) => r.topic),
    ...[...candleRooms.values()].map((r) => r.topic),
  ]
}

function subscribeTopics(topics: string[]): void {
  if (topics.length === 0) {
    return
  }
  send({ op: 'subscribe', args: topics })
}

function unsubscribeTopics(topics: string[]): void {
  if (topics.length === 0) {
    return
  }
  send({ op: 'unsubscribe', args: topics })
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
    ws = new WebSocket(BYBIT_WS_URL)
  } catch (error) {
    console.warn('Bybit WS open:', error)
    scheduleReconnect()
    return
  }

  ws.onopen = () => {
    clearPing()
    pingTimer = setInterval(() => {
      send({ op: 'ping' })
    }, PING_MS)
    const topics = allTopics()
    if (topics.length > 0) {
      subscribeTopics(topics)
    }
  }

  ws.onmessage = (ev) => {
    try {
      const message = JSON.parse(String(ev.data)) as Record<string, unknown>
      if (message.op === 'pong' || message.success === true) {
        return
      }
      const topic = String(message.topic ?? '')
      const data = message.data
      if (!topic || data == null) {
        return
      }
      if (topic.startsWith('tickers.')) {
        handleTicker(topic, data)
        return
      }
      if (topic.startsWith('kline.')) {
        handleKline(topic, data)
      }
    } catch (error) {
      console.warn('Bybit WS message:', error)
    }
  }

  ws.onerror = () => {
    // onclose → reconnect
  }

  ws.onclose = () => {
    clearPing()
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
  clearPing()
  if (ws) {
    try {
      ws.close()
    } catch {
      // ignore
    }
    ws = null
  }
}

function handleTicker(topic: string, data: unknown): void {
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined
  if (!row) {
    return
  }
  const symbol = String(row.symbol ?? topic.split('.')[1] ?? '')
    .trim()
    .toUpperCase()
  const last = Number(row.lastPrice) || Number(row.markPrice)
  if (!symbol || !(last > 0) || !Number.isFinite(last)) {
    return
  }
  const room = quoteRooms.get(`tickers.${symbol}`)
  if (!room) {
    return
  }
  const quote: BybitWsQuote = { symbol, last }
  room.last = quote
  for (const listener of room.listeners) {
    try {
      listener(quote)
    } catch {
      // ignore
    }
  }
}

function handleKline(topic: string, data: unknown): void {
  const room = candleRooms.get(topic)
  if (!room) {
    return
  }
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined
  if (!row) {
    return
  }
  const tMs = Number(row.start)
  const open = Number(row.open)
  const high = Number(row.high)
  const low = Number(row.low)
  const close = Number(row.close)
  const volume = Number(row.volume ?? 0)
  if (!(tMs > 0) || ![open, high, low, close].every(Number.isFinite)) {
    return
  }
  const bar: BybitWsCandle = {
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
 * Подписка на tickers.{symbol}.
 */
export function subscribeBybitMarkPrice(symbol: string, onData: QuoteListener): () => void {
  const sym = symbol.trim().toUpperCase()
  if (!sym) {
    return () => undefined
  }
  const topic = `tickers.${sym}`
  let room = quoteRooms.get(topic)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), topic, last: null }
    quoteRooms.set(topic, room)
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
    subscribeTopics([topic])
  }

  return () => {
    const current = quoteRooms.get(topic)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    quoteRooms.delete(topic)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeTopics([topic])
    }
    maybeCloseIdle()
  }
}

/**
 * Подписка на kline.{interval}.{symbol} (interval Bybit: `15`).
 */
export function subscribeBybitKline(
  symbol: string,
  interval: string,
  onData: CandleListener,
): () => void {
  const sym = symbol.trim().toUpperCase()
  const iv = interval.trim()
  if (!sym || !iv) {
    return () => undefined
  }
  const topic = `kline.${iv}.${sym}`
  let room = candleRooms.get(topic)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), topic, last: null }
    candleRooms.set(topic, room)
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
    subscribeTopics([topic])
  }

  return () => {
    const current = candleRooms.get(topic)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    candleRooms.delete(topic)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeTopics([topic])
    }
    maybeCloseIdle()
  }
}
