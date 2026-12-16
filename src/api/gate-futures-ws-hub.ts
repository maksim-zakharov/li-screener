/**
 * Tab-хаб Gate futures USDT: tickers + candlesticks, refcount.
 */

const GATE_WS_URL = 'wss://fx-ws.gateio.ws/v4/ws/usdt'
const RECONNECT_MS = 2_000
const PING_MS = 20_000

/** Котировка last. */
export interface GateWsQuote {
  /** Контракт XAU_USDT */
  symbol: string
  /** Last */
  last: number
}

/** Свеча (unix sec). */
export interface GateWsCandle {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

type QuoteListener = (quote: GateWsQuote) => void
type CandleListener = (bar: GateWsCandle) => void

interface ChannelRoom<T> {
  /** Слушатели */
  listeners: Set<(data: T) => void>
  /** Ключ комнаты */
  key: string
  /** Payload для subscribe */
  payload: string[]
  /** channel */
  channel: 'futures.tickers' | 'futures.candlesticks'
  /** Последнее значение */
  last: T | null
}

let ws: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null
let intentionalClose = false

const quoteRooms = new Map<string, ChannelRoom<GateWsQuote>>()
const candleRooms = new Map<string, ChannelRoom<GateWsCandle>>()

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
    console.warn('Gate WS send:', error)
  }
}

function subscribeRoom(room: ChannelRoom<unknown>): void {
  send({
    time: Math.floor(Date.now() / 1000),
    channel: room.channel,
    event: 'subscribe',
    payload: room.payload,
  })
}

function unsubscribeRoom(room: ChannelRoom<unknown>): void {
  send({
    time: Math.floor(Date.now() / 1000),
    channel: room.channel,
    event: 'unsubscribe',
    payload: room.payload,
  })
}

function allRooms(): ChannelRoom<unknown>[] {
  return [
    ...[...quoteRooms.values()],
    ...[...candleRooms.values()],
  ] as ChannelRoom<unknown>[]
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
    ws = new WebSocket(GATE_WS_URL)
  } catch (error) {
    console.warn('Gate WS open:', error)
    scheduleReconnect()
    return
  }

  ws.onopen = () => {
    clearPing()
    pingTimer = setInterval(() => {
      send({
        time: Math.floor(Date.now() / 1000),
        channel: 'futures.ping',
      })
    }, PING_MS)
    for (const room of allRooms()) {
      subscribeRoom(room)
    }
  }

  ws.onmessage = (ev) => {
    try {
      const message = JSON.parse(String(ev.data)) as Record<string, unknown>
      const channel = String(message.channel ?? '')
      const event = String(message.event ?? '')
      if (channel === 'futures.pong' || channel.endsWith('.pong')) {
        return
      }
      if (event === 'subscribe' || event === 'unsubscribe') {
        return
      }
      if (channel === 'futures.tickers' && event === 'update') {
        handleTickers(message.result)
        return
      }
      if (channel === 'futures.candlesticks' && (event === 'update' || event === 'all')) {
        handleCandles(message.result)
      }
    } catch (error) {
      console.warn('Gate WS message:', error)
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

function handleTickers(result: unknown): void {
  const rows = Array.isArray(result) ? result : result ? [result] : []
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue
    }
    const r = row as Record<string, unknown>
    const symbol = String(r.contract ?? r.s ?? '')
      .trim()
      .toUpperCase()
    const last = Number(r.last) || Number(r.mark_price)
    if (!symbol || !(last > 0) || !Number.isFinite(last)) {
      continue
    }
    const room = quoteRooms.get(`ticker:${symbol}`)
    if (!room) {
      continue
    }
    const quote: GateWsQuote = { symbol, last }
    room.last = quote
    for (const listener of room.listeners) {
      try {
        listener(quote)
      } catch {
        // ignore
      }
    }
  }
}

function handleCandles(result: unknown): void {
  const rows = Array.isArray(result) ? result : result ? [result] : []
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue
    }
    const r = row as Record<string, unknown>
    // n: "15m_XAU_USDT" или contract отдельно
    const name = String(r.n ?? r.name ?? '')
    const contract = String(r.contract ?? '')
      .trim()
      .toUpperCase()
    let interval = ''
    let symbol = contract
    if (name.includes('_')) {
      const idx = name.indexOf('_')
      // 15m_XAU_USDT → interval=15m, rest=XAU_USDT
      const first = name.slice(0, idx)
      if (/^\d+[mhd]$/i.test(first) || first === '1d' || first === '7d') {
        interval = first
        symbol = name.slice(idx + 1).toUpperCase()
      }
    }
    if (!symbol || !interval) {
      // payload was [interval, contract] — match any candle room for symbol
      for (const [key, room] of candleRooms) {
        if (!key.endsWith(`:${symbol}`) && !key.includes(`:${symbol}`)) {
          continue
        }
        pushCandle(room, r)
      }
      continue
    }
    const room = candleRooms.get(`candle:${interval}:${symbol}`)
    if (!room) {
      continue
    }
    pushCandle(room, r)
  }
}

function pushCandle(room: ChannelRoom<GateWsCandle>, r: Record<string, unknown>): void {
  const t = Number(r.t ?? r.time)
  const open = Number(r.o ?? r.open)
  const high = Number(r.h ?? r.high)
  const low = Number(r.l ?? r.low)
  const close = Number(r.c ?? r.close)
  const volume = Number(r.v ?? r.volume ?? 0)
  if (!(t > 0) || ![open, high, low, close].every(Number.isFinite)) {
    return
  }
  const timeSec = t > 1e12 ? Math.floor(t / 1000) : Math.floor(t)
  const bar: GateWsCandle = {
    time: timeSec,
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
 * Подписка на futures.tickers.
 */
export function subscribeGateMarkPrice(symbol: string, onData: QuoteListener): () => void {
  const sym = symbol.trim().toUpperCase()
  if (!sym) {
    return () => undefined
  }
  const key = `ticker:${sym}`
  let room = quoteRooms.get(key)
  const isNew = !room
  if (!room) {
    room = {
      listeners: new Set(),
      key,
      payload: [sym],
      channel: 'futures.tickers',
      last: null,
    }
    quoteRooms.set(key, room)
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
    subscribeRoom(room as ChannelRoom<unknown>)
  }

  return () => {
    const current = quoteRooms.get(key)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    quoteRooms.delete(key)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeRoom(current as ChannelRoom<unknown>)
    }
    maybeCloseIdle()
  }
}

/**
 * Подписка на futures.candlesticks (`15m`, contract).
 */
export function subscribeGateKline(
  symbol: string,
  interval: string,
  onData: CandleListener,
): () => void {
  const sym = symbol.trim().toUpperCase()
  const iv = interval.trim()
  if (!sym || !iv) {
    return () => undefined
  }
  const key = `candle:${iv}:${sym}`
  let room = candleRooms.get(key)
  const isNew = !room
  if (!room) {
    room = {
      listeners: new Set(),
      key,
      payload: [iv, sym],
      channel: 'futures.candlesticks',
      last: null,
    }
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
  if (isNew && ws?.readyState === WebSocket.OPEN) {
    subscribeRoom(room as ChannelRoom<unknown>)
  }

  return () => {
    const current = candleRooms.get(key)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    candleRooms.delete(key)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeRoom(current as ChannelRoom<unknown>)
    }
    maybeCloseIdle()
  }
}
