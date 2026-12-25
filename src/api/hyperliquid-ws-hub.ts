/**
 * Tab-хаб Hyperliquid public WS: allMids (dex) + candle + l2Book + trades, refcount.
 */
import { hyperliquidDexFromCoin } from '@/api/hyperliquid-info'

const HL_WS_URL = 'wss://api.hyperliquid.xyz/ws'
const RECONNECT_MS = 2_000
const PING_MS = 20_000

/** Mid-котировки coin → price. */
export type HlMidsMap = Map<string, number>

/** Свеча HL (unix sec). */
export interface HlWsCandle {
  /** Unix sec */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

/** Уровень l2Book. */
export interface HlBookLevel {
  /** Цена */
  price: number
  /** Объём */
  qty: number
}

/** Снимок стакана HL. */
export interface HlOrderbook {
  bids: HlBookLevel[]
  asks: HlBookLevel[]
}

/** Публичная сделка HL для ленты стакана. */
export interface HlWsTrade {
  /** tid сделки */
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

type MidsListener = (mids: HlMidsMap) => void
type CandleListener = (bar: HlWsCandle) => void
type BookListener = (book: HlOrderbook) => void
type TradeListener = (trades: HlWsTrade[]) => void

interface DexRoom {
  /** Слушатели allMids */
  listeners: Set<MidsListener>
  /** Последний снимок */
  last: HlMidsMap | null
}

interface CandleRoom {
  /** Слушатели свечи */
  listeners: Set<CandleListener>
  /** coin */
  coin: string
  /** interval */
  interval: string
  /** Последняя свеча */
  last: HlWsCandle | null
}

interface BookRoom {
  /** Слушатели стакана */
  listeners: Set<BookListener>
  /** coin */
  coin: string
  /** Последний снимок */
  last: HlOrderbook | null
}

interface TradeRoom {
  /** Слушатели сделок */
  listeners: Set<TradeListener>
  /** coin */
  coin: string
}

let ws: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null
let intentionalClose = false

const dexRooms = new Map<string, DexRoom>()
const candleRooms = new Map<string, CandleRoom>()
const bookRooms = new Map<string, BookRoom>()
const tradeRooms = new Map<string, TradeRoom>()

function candleKey(coin: string, interval: string): string {
  return `${coin}|${interval}`
}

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
    console.warn('HL WS send:', error)
  }
}

function subscribeDex(dex: string): void {
  send({
    method: 'subscribe',
    subscription: dex === '' ? { type: 'allMids' } : { type: 'allMids', dex },
  })
}

function unsubscribeDex(dex: string): void {
  send({
    method: 'unsubscribe',
    subscription: dex === '' ? { type: 'allMids' } : { type: 'allMids', dex },
  })
}

function subscribeCandle(coin: string, interval: string): void {
  send({
    method: 'subscribe',
    subscription: { type: 'candle', coin, interval },
  })
}

function unsubscribeCandle(coin: string, interval: string): void {
  send({
    method: 'unsubscribe',
    subscription: { type: 'candle', coin, interval },
  })
}

function subscribeBook(coin: string): void {
  send({
    method: 'subscribe',
    subscription: { type: 'l2Book', coin },
  })
}

function unsubscribeBook(coin: string): void {
  send({
    method: 'unsubscribe',
    subscription: { type: 'l2Book', coin },
  })
}

function subscribeTrades(coin: string): void {
  send({
    method: 'subscribe',
    subscription: { type: 'trades', coin },
  })
}

function unsubscribeTrades(coin: string): void {
  send({
    method: 'unsubscribe',
    subscription: { type: 'trades', coin },
  })
}

function resubscribeAll(): void {
  for (const dex of dexRooms.keys()) {
    subscribeDex(dex)
  }
  for (const room of candleRooms.values()) {
    subscribeCandle(room.coin, room.interval)
  }
  for (const room of bookRooms.values()) {
    subscribeBook(room.coin)
  }
  for (const room of tradeRooms.values()) {
    subscribeTrades(room.coin)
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
    ws = new WebSocket(HL_WS_URL)
  } catch (error) {
    console.warn('HL WS open:', error)
    scheduleReconnect()
    return
  }

  ws.onopen = () => {
    clearPing()
    pingTimer = setInterval(() => {
      send({ method: 'ping' })
    }, PING_MS)
    resubscribeAll()
  }

  ws.onmessage = (ev) => {
    try {
      const frame = JSON.parse(String(ev.data)) as {
        channel?: string
        data?: unknown
      }
      if (!frame.channel || frame.channel === 'subscriptionResponse' || frame.channel === 'pong') {
        return
      }
      if (frame.channel === 'allMids') {
        handleAllMids(frame.data)
        return
      }
      if (frame.channel === 'candle') {
        handleCandle(frame.data)
        return
      }
      if (frame.channel === 'l2Book') {
        handleL2Book(frame.data)
        return
      }
      if (frame.channel === 'trades') {
        handleTrades(frame.data)
      }
    } catch (error) {
      console.warn('HL WS message:', error)
    }
  }

  ws.onerror = () => {
    // onclose сделает reconnect
  }

  ws.onclose = () => {
    clearPing()
    ws = null
    if (
      !intentionalClose &&
      (dexRooms.size > 0 || candleRooms.size > 0 || bookRooms.size > 0 || tradeRooms.size > 0)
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
  if (dexRooms.size > 0 || candleRooms.size > 0 || bookRooms.size > 0 || tradeRooms.size > 0) {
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

function handleAllMids(data: unknown): void {
  const raw =
    data && typeof data === 'object' && !Array.isArray(data)
      ? ((data as { mids?: Record<string, unknown> }).mids ?? (data as Record<string, unknown>))
      : null
  if (!raw || typeof raw !== 'object') {
    return
  }
  const mids = new Map<string, number>()
  for (const [coin, value] of Object.entries(raw)) {
    const n = typeof value === 'number' ? value : Number(value)
    if (coin && Number.isFinite(n) && n > 0) {
      mids.set(coin, n)
    }
  }
  if (mids.size === 0) {
    return
  }

  // Fan-out: каждый dex-room получает полный снимок (HL шлёт только свой dex).
  for (const [dex, room] of dexRooms) {
    const filtered = new Map<string, number>()
    for (const [coin, mid] of mids) {
      const coinDex = hyperliquidDexFromCoin(coin)
      if (dex === '') {
        if (!coinDex) {
          filtered.set(coin, mid)
        }
      } else if (coinDex === dex || coin.toLowerCase().startsWith(`${dex}:`)) {
        filtered.set(coin, mid)
      } else if (!coinDex && !coin.includes(':')) {
        // Некоторые кадры отдают bare name на HIP-3 — кладём как `${dex}:${coin}`.
        filtered.set(`${dex}:${coin}`, mid)
        filtered.set(coin, mid)
      }
    }
    const payload = filtered.size > 0 ? filtered : mids
    room.last = payload
    for (const listener of room.listeners) {
      try {
        listener(payload)
      } catch {
        // ignore
      }
    }
  }
}

function handleCandle(data: unknown): void {
  if (!data || typeof data !== 'object') {
    return
  }
  const c = data as Record<string, unknown>
  const coin = String(c.s ?? '').trim()
  const interval = String(c.i ?? '').trim()
  if (!coin || !interval) {
    return
  }
  const tMs = Number(c.t)
  const open = Number(c.o)
  const high = Number(c.h)
  const low = Number(c.l)
  const close = Number(c.c)
  const volume = Number(c.v ?? 0)
  if (!(tMs > 0) || ![open, high, low, close].every(Number.isFinite)) {
    return
  }
  const bar: HlWsCandle = {
    time: Math.floor(tMs / 1000),
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) ? volume : 0,
  }
  const key = candleKey(coin, interval)
  const room = candleRooms.get(key)
  if (!room) {
    return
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
 * Подписка на allMids dex (`xyz` / `''` main).
 */
export function subscribeHyperliquidMids(
  dex: string,
  onData: MidsListener,
): () => void {
  const key = dex.trim().toLowerCase()
  let room = dexRooms.get(key)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), last: null }
    dexRooms.set(key, room)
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
    subscribeDex(key)
  }

  return () => {
    const current = dexRooms.get(key)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    dexRooms.delete(key)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeDex(key)
    }
    maybeCloseIdle()
  }
}

function mapHlBookSide(raw: unknown, desc: boolean): HlBookLevel[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const out: HlBookLevel[] = []
  for (const row of raw) {
    if (row == null || typeof row !== 'object') continue
    const item = row as { px?: unknown; sz?: unknown }
    const price = Number(item.px)
    const qty = Number(item.sz)
    if (!(price > 0) || !(qty > 0) || !Number.isFinite(price) || !Number.isFinite(qty)) continue
    out.push({ price, qty })
  }
  return out.sort((a, b) => (desc ? b.price - a.price : a.price - b.price))
}

function handleL2Book(data: unknown): void {
  if (!data || typeof data !== 'object') {
    return
  }
  const payload = data as { coin?: unknown; levels?: unknown }
  const coin = String(payload.coin ?? '').trim()
  if (!coin) {
    return
  }
  const room = bookRooms.get(coin)
  if (!room) {
    return
  }
  const levels = Array.isArray(payload.levels) ? payload.levels : []
  const book: HlOrderbook = {
    bids: mapHlBookSide(levels[0], true),
    asks: mapHlBookSide(levels[1], false),
  }
  room.last = book
  for (const listener of room.listeners) {
    try {
      listener(book)
    } catch {
      // ignore
    }
  }
}

/**
 * Подписка на l2Book Hyperliquid.
 */
export function subscribeHyperliquidOrderbook(coin: string, onData: BookListener): () => void {
  const trimmed = coin.trim()
  if (!trimmed) {
    return () => undefined
  }
  let room = bookRooms.get(trimmed)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), coin: trimmed, last: null }
    bookRooms.set(trimmed, room)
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
    subscribeBook(trimmed)
  }
  return () => {
    const current = bookRooms.get(trimmed)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    bookRooms.delete(trimmed)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeBook(trimmed)
    }
    maybeCloseIdle()
  }
}

/**
 * Маппинг публичной сделки HL (`side`: B — покупка тейкера, A — продажа).
 */
export function mapHyperliquidPublicTrade(raw: unknown): HlWsTrade | null {
  if (raw == null || typeof raw !== 'object') {
    return null
  }
  const item = raw as { tid?: unknown; time?: unknown; px?: unknown; sz?: unknown; side?: unknown }
  const price = Number(item.px)
  const qty = Number(item.sz)
  const timeMs = Number(item.time)
  if (!(price > 0) || !(qty > 0) || !(timeMs > 0) || !Number.isFinite(price) || !Number.isFinite(qty)) {
    return null
  }
  const sideRaw = String(item.side ?? '')
    .trim()
    .toUpperCase()
  const side = sideRaw === 'B' || sideRaw === 'BUY' ? 'buy' : sideRaw === 'A' || sideRaw === 'SELL' ? 'sell' : null
  if (!side) {
    return null
  }
  const id = item.tid != null && String(item.tid) !== '' ? String(item.tid) : `${timeMs}|${price}|${qty}|${side}`
  return { id, timeMs: Math.floor(timeMs), price, qty, side }
}

function handleTrades(data: unknown): void {
  if (!Array.isArray(data) || data.length === 0) {
    return
  }
  const byCoin = new Map<string, HlWsTrade[]>()
  for (const row of data) {
    if (row == null || typeof row !== 'object') continue
    const coin = String((row as { coin?: unknown }).coin ?? '').trim()
    const trade = mapHyperliquidPublicTrade(row)
    if (!coin || !trade) continue
    const list = byCoin.get(coin)
    if (list) list.push(trade)
    else byCoin.set(coin, [trade])
  }
  for (const [coin, trades] of byCoin) {
    const room = tradeRooms.get(coin)
    if (!room || trades.length === 0) continue
    for (const listener of room.listeners) {
      try {
        listener(trades)
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Подписка на публичные сделки Hyperliquid (`trades`).
 */
export function subscribeHyperliquidTrades(coin: string, onData: TradeListener): () => void {
  const trimmed = coin.trim()
  if (!trimmed) {
    return () => undefined
  }
  let room = tradeRooms.get(trimmed)
  const isNew = !room
  if (!room) {
    room = { listeners: new Set(), coin: trimmed }
    tradeRooms.set(trimmed, room)
  }
  room.listeners.add(onData)
  ensureConnected()
  if (isNew && ws?.readyState === WebSocket.OPEN) {
    subscribeTrades(trimmed)
  }
  return () => {
    const current = tradeRooms.get(trimmed)
    if (!current) {
      return
    }
    current.listeners.delete(onData)
    if (current.listeners.size > 0) {
      return
    }
    tradeRooms.delete(trimmed)
    if (ws?.readyState === WebSocket.OPEN) {
      unsubscribeTrades(trimmed)
    }
    maybeCloseIdle()
  }
}

/**
 * Подписка на свечи HL (`xyz:GOLD`, `15m`).
 */
export function subscribeHyperliquidCandle(
  coin: string,
  interval: string,
  onData: CandleListener,
): () => void {
  const trimmedCoin = coin.trim()
  const trimmedInterval = interval.trim()
  if (!trimmedCoin || !trimmedInterval) {
    return () => undefined
  }
  const key = candleKey(trimmedCoin, trimmedInterval)
  let room = candleRooms.get(key)
  const isNew = !room
  if (!room) {
    room = {
      listeners: new Set(),
      coin: trimmedCoin,
      interval: trimmedInterval,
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
    subscribeCandle(trimmedCoin, trimmedInterval)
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
      unsubscribeCandle(trimmedCoin, trimmedInterval)
    }
    maybeCloseIdle()
  }
}
