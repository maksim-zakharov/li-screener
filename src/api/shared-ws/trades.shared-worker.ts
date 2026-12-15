/// <reference lib="webworker" />
/**
 * SharedWorker: день alltrades + WS + агрегация 200 мс для страницы «Сделки».
 * Refcount по тикеру между вкладками/карточками.
 */
import {
  AlorApi,
  AuthEndpoint,
  Endpoint,
  Exchange,
  Format,
  WssEndpoint,
  WssEndpointBeta,
  type AlorApi as AlorApiType,
} from 'alor-api'
import { resolveMoscowDayStartMs } from '@/ClusterChart/cluster-chart-today'
import {
  ensureAlorMarketSubscriptionBigIntIdsPatched,
  mapAlorAlltrade,
} from '@/ClusterChart/deps/api/alor-alltrade-map'
import {
  mergeAggregatedTrades,
  TRADES_AGGREGATE_MS,
  type AggregatedTradeRow,
  type RawTradePrint,
} from '@/pages/TradesPage/aggregate-trades'
import {
  fetchAlorAlltradesHttp,
  mapAlorTradeToPrint,
  splitTradesDayChunksNewestFirst,
} from '@/pages/TradesPage/trades-tape-helpers'
import { createAlorAccessTokenRefresher } from './alor-auth'
import type { TradesSharedTabMessage, TradesSharedWorkerMessage } from './trades-shared-protocol'

declare const self: SharedWorkerGlobalScope

interface PortState {
  /** Id порта */
  id: string
  /** MessagePort вкладки */
  port: MessagePort
  /** subId вкладки → symbol */
  subs: Map<string, string>
}

interface TapeListener {
  /** Id порта */
  portId: string
  /** Id подписки вкладки */
  subId: string
}

interface TapeRoom {
  /** Тикер */
  symbol: string
  /** Слушатели (portId+subId) */
  listeners: TapeListener[]
  /** Агрегированные строки */
  rows: AggregatedTradeRow[]
  /** Дедуп id сделок */
  seenIds: Set<string>
  /** Seed REST готов */
  seedReady: boolean
  /** Буфер WS до seed */
  wsBuffer: RawTradePrint[]
  /** Pending prints для flush */
  pendingPrints: RawTradePrint[]
  /** Изменённые ключи с последнего upsert */
  dirtyKeys: Set<string>
  /** Abort загрузки дня */
  abort: AbortController | null
  /** Unsubscribe Alor WS */
  unsubscribe: (() => void | Promise<void>) | null
  /** Идёт старт комнаты */
  starting: Promise<void> | null
  /** loading */
  loading: boolean
  /** live */
  live: boolean
  /** error */
  error: string | null
  /** Interval flush */
  flushTimer: ReturnType<typeof setInterval> | null
}

const ports = new Map<string, PortState>()
const rooms = new Map<string, TapeRoom>()
const auth = createAlorAccessTokenRefresher()
let nextPortId = 1
let alorApi: AlorApiType | null = null
let boundRefresh: string | null = null

function post(port: MessagePort, msg: TradesSharedWorkerMessage): void {
  try {
    port.postMessage(msg)
  } catch {
    // ignore closed port
  }
}

function broadcast(msg: TradesSharedWorkerMessage): void {
  for (const ps of ports.values()) {
    post(ps.port, msg)
  }
}

function postToListeners(room: TapeRoom, build: (subId: string) => TradesSharedWorkerMessage): void {
  for (const listener of room.listeners) {
    const ps = ports.get(listener.portId)
    if (!ps) continue
    post(ps.port, build(listener.subId))
  }
}

function fanoutStatus(room: TapeRoom): void {
  postToListeners(room, (subId) => ({
    type: 'tapeStatus',
    subId,
    loading: room.loading,
    live: room.live,
    error: room.error,
  }))
}

function fanoutSnapshot(room: TapeRoom): void {
  postToListeners(room, (subId) => ({
    type: 'tapeSnapshot',
    subId,
    rows: room.rows,
  }))
}

function fanoutUpsert(room: TapeRoom, rows: AggregatedTradeRow[]): void {
  if (!rows.length) return
  postToListeners(room, (subId) => ({
    type: 'tapeUpsert',
    subId,
    rows,
  }))
}

async function ensureWorkerAccessToken(force = false): Promise<string | null> {
  const before = auth.getAccessToken()
  try {
    const next = await auth.ensureAccessToken(force)
    if (next && next !== before) {
      broadcast({ type: 'authUpdated', accessToken: next })
      applyTokenToApi(next)
    } else if (next) {
      applyTokenToApi(next)
    }
    return next
  } catch (err) {
    broadcast({
      type: 'authError',
      message: err instanceof Error ? err.message : String(err),
    })
    return auth.getAccessToken()
  }
}

function applyTokenToApi(accessToken: string): void {
  const api = getOrCreateApi()
  if (!api) return
  api.accessToken = accessToken
  if (api.http?.defaults?.headers?.common) {
    api.http.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`
  }
}

function getOrCreateApi(): AlorApiType | null {
  const refresh = auth.getRefreshToken()
  if (!refresh) {
    alorApi = null
    boundRefresh = null
    return null
  }
  if (!alorApi || boundRefresh !== refresh) {
    const access = auth.getAccessToken() ?? undefined
    alorApi = new AlorApi({
      token: refresh,
      accessToken: access,
      authEndpoint: AuthEndpoint.PROD,
      endpoint: Endpoint.PROD,
      wssEndpoint: WssEndpoint.PROD,
      wssEndpointBeta: WssEndpointBeta.PROD,
      refreshType: 'dev',
    })
    if (access) {
      alorApi.accessToken = access
      alorApi.http.defaults.headers.common['Authorization'] = `Bearer ${access}`
    }
    alorApi.onAuthCallback = (accessToken: string) => {
      if (!accessToken) return
      auth.setAuth({ refreshToken: refresh, accessToken })
      broadcast({ type: 'authUpdated', accessToken })
    }
    boundRefresh = refresh
  }
  return alorApi
}

function getOrCreateRoom(symbol: string): TapeRoom {
  let room = rooms.get(symbol)
  if (!room) {
    room = {
      symbol,
      listeners: [],
      rows: [],
      seenIds: new Set(),
      seedReady: false,
      wsBuffer: [],
      pendingPrints: [],
      dirtyKeys: new Set(),
      abort: null,
      unsubscribe: null,
      starting: null,
      loading: false,
      live: false,
      error: null,
      flushTimer: null,
    }
    rooms.set(symbol, room)
  }
  return room
}

function mergePrintsIntoRoom(room: TapeRoom, prints: RawTradePrint[]): AggregatedTradeRow[] {
  if (!prints.length) return []
  const beforeKeys = new Set(room.rows.map((r) => r.key))
  const prevByKey = new Map(room.rows.map((r) => [r.key, r] as const))
  room.rows = mergeAggregatedTrades(room.rows, prints, {
    aggregateMs: TRADES_AGGREGATE_MS,
    maxRows: 0,
  })
  const changed: AggregatedTradeRow[] = []
  for (const row of room.rows) {
    const prev = prevByKey.get(row.key)
    if (!prev || prev.qty !== row.qty || prev.count !== row.count || prev.lastTimeMs !== row.lastTimeMs) {
      changed.push(row)
      room.dirtyKeys.add(row.key)
    } else if (!beforeKeys.has(row.key)) {
      changed.push(row)
      room.dirtyKeys.add(row.key)
    }
  }
  return changed
}

function flushRoomPending(room: TapeRoom): void {
  const batch = room.pendingPrints
  if (!batch.length) return
  room.pendingPrints = []
  const changed = mergePrintsIntoRoom(room, batch)
  if (changed.length) {
    fanoutUpsert(room, changed)
    room.dirtyKeys.clear()
  }
}

function ensureFlushTimer(room: TapeRoom): void {
  if (room.flushTimer != null) return
  room.flushTimer = setInterval(() => {
    flushRoomPending(room)
  }, TRADES_AGGREGATE_MS)
}

function stopFlushTimer(room: TapeRoom): void {
  if (room.flushTimer == null) return
  clearInterval(room.flushTimer)
  room.flushTimer = null
}

function enqueuePrint(room: TapeRoom, print: RawTradePrint): void {
  if (print.id) {
    if (room.seenIds.has(print.id)) return
    room.seenIds.add(print.id)
  }
  if (!room.seedReady) {
    room.wsBuffer.push(print)
    return
  }
  room.pendingPrints.push(print)
  ensureFlushTimer(room)
}

function flushWsBuffer(room: TapeRoom): void {
  if (!room.wsBuffer.length) return
  const buffered = room.wsBuffer
  room.wsBuffer = []
  mergePrintsIntoRoom(room, buffered)
}

function ingestRestPrints(room: TapeRoom, raw: Parameters<typeof mapAlorTradeToPrint>[0][]): void {
  const prints: RawTradePrint[] = []
  for (const item of raw) {
    const print = mapAlorTradeToPrint(item)
    if (!print) continue
    if (print.id) {
      if (room.seenIds.has(print.id)) continue
      room.seenIds.add(print.id)
    }
    prints.push(print)
  }
  if (!prints.length) return
  // REST chunk descending → для merge нужен хронологический порядок
  prints.reverse()
  mergePrintsIntoRoom(room, prints)
}

async function loadDayHistory(room: TapeRoom): Promise<void> {
  const token = await ensureWorkerAccessToken(false)
  if (!token) {
    throw new Error('Нет Alor accessToken для alltrades')
  }
  const nowMs = Date.now()
  const dayStartMs = resolveMoscowDayStartMs(nowMs)
  const chunks = splitTradesDayChunksNewestFirst(dayStartMs, nowMs)
  const signal = room.abort?.signal

  for (const chunk of chunks) {
    if (signal?.aborted) return
    const fresh = await ensureWorkerAccessToken(false)
    if (!fresh) throw new Error('Нет Alor accessToken для alltrades')
    const raw = await fetchAlorAlltradesHttp(fresh, room.symbol, {
      fromSec: Math.floor(chunk.fromMs / 1000),
      toSec: Math.ceil(chunk.toMs / 1000),
      descending: true,
      signal,
    })
    if (signal?.aborted) return
    ingestRestPrints(room, raw)
    if (!room.seedReady) {
      room.seedReady = true
      flushWsBuffer(room)
    }
    fanoutSnapshot(room)
  }
}

async function startWs(room: TapeRoom): Promise<void> {
  await ensureWorkerAccessToken(false)
  const api = getOrCreateApi()
  if (!api) {
    throw new Error('Нет AlorApi для alltrades WS')
  }
  ensureAlorMarketSubscriptionBigIntIdsPatched()
  room.unsubscribe = await api.subscriptions.alltrades(
    {
      code: room.symbol,
      exchange: Exchange.MOEX,
      format: Format.Slim,
      depth: 0,
      includeVirtualTrades: false,
      frequency: 25,
    } as Parameters<AlorApiType['subscriptions']['alltrades']>[0],
    (trade) => {
      const mapped = mapAlorAlltrade(trade)
      if (!mapped) return
      const print = mapAlorTradeToPrint(mapped)
      if (!print) return
      if (mapped.existing !== true) {
        print.timeMs = Date.now()
      }
      enqueuePrint(room, print)
    },
  )
  room.live = true
}

async function startRoom(room: TapeRoom): Promise<void> {
  if (room.starting) {
    await room.starting
    return
  }
  if (room.abort || room.unsubscribe) {
    // Уже запущена / в процессе
    return
  }

  room.starting = (async () => {
    room.abort = new AbortController()
    room.loading = true
    room.error = null
    room.live = false
    fanoutStatus(room)

    try {
      // WS раньше REST, чтобы не пропустить сделки во время загрузки дня
      await startWs(room)
      fanoutStatus(room)
      await loadDayHistory(room)
    } catch (err) {
      if (room.abort?.signal.aborted) return
      room.error = err instanceof Error ? err.message : String(err)
      room.live = false
    } finally {
      if (!room.abort?.signal.aborted) {
        room.loading = false
        if (!room.seedReady) {
          room.seedReady = true
          flushWsBuffer(room)
          fanoutSnapshot(room)
        }
        fanoutStatus(room)
      }
    }
  })()
    .finally(() => {
      room.starting = null
    })

  await room.starting
}

async function stopRoomIfEmpty(symbol: string): Promise<void> {
  const room = rooms.get(symbol)
  if (!room) return
  if (room.listeners.length > 0) return

  room.abort?.abort()
  room.abort = null
  stopFlushTimer(room)
  const unsub = room.unsubscribe
  room.unsubscribe = null
  rooms.delete(symbol)
  try {
    await unsub?.()
  } catch {
    // ignore
  }
}

function sendCurrentStateToListener(room: TapeRoom, portId: string, subId: string): void {
  const ps = ports.get(portId)
  if (!ps) return
  post(ps.port, {
    type: 'tapeStatus',
    subId,
    loading: room.loading,
    live: room.live,
    error: room.error,
  })
  if (room.rows.length || room.seedReady) {
    post(ps.port, {
      type: 'tapeSnapshot',
      subId,
      rows: room.rows,
    })
  }
}

function handleSubscribe(ps: PortState, subId: string, symbolRaw: string): void {
  const symbol = symbolRaw.trim()
  if (!symbol) {
    post(ps.port, { type: 'error', subId, message: 'Пустой тикер' })
    return
  }
  if (!auth.getRefreshToken()) {
    post(ps.port, {
      type: 'tapeStatus',
      subId,
      loading: false,
      live: false,
      error: 'Нужен Alor refresh token в Настройках',
    })
    return
  }

  // Одна subId — один символ на порту
  const prevSymbol = ps.subs.get(subId)
  if (prevSymbol && prevSymbol !== symbol) {
    const prevRoom = rooms.get(prevSymbol)
    if (prevRoom) {
      prevRoom.listeners = prevRoom.listeners.filter(
        (l) => !(l.portId === ps.id && l.subId === subId),
      )
      void stopRoomIfEmpty(prevSymbol)
    }
  }

  ps.subs.set(subId, symbol)
  const room = getOrCreateRoom(symbol)
  const already = room.listeners.some((l) => l.portId === ps.id && l.subId === subId)
  if (!already) {
    room.listeners.push({ portId: ps.id, subId })
  }

  sendCurrentStateToListener(room, ps.id, subId)
  void startRoom(room).catch((err) => {
    room.error = err instanceof Error ? err.message : String(err)
    room.loading = false
    room.live = false
    fanoutStatus(room)
  })
}

function handleUnsubscribe(ps: PortState, subId: string): void {
  const symbol = ps.subs.get(subId)
  ps.subs.delete(subId)
  if (!symbol) return
  const room = rooms.get(symbol)
  if (!room) return
  room.listeners = room.listeners.filter((l) => !(l.portId === ps.id && l.subId === subId))
  void stopRoomIfEmpty(symbol)
}

function handlePortMessage(ps: PortState, msg: TradesSharedTabMessage): void {
  switch (msg.type) {
    case 'ping':
      post(ps.port, { type: 'ready' })
      return
    case 'setAuth':
      auth.setAuth({
        refreshToken: msg.refreshToken,
        accessToken: msg.accessToken,
      })
      if (msg.accessToken) {
        applyTokenToApi(msg.accessToken)
      }
      return
    case 'clearAuth':
      auth.setAuth({ refreshToken: null, accessToken: null })
      alorApi = null
      boundRefresh = null
      return
    case 'goodbye':
      void detachPort(ps.id)
      return
    case 'subscribeTape':
      handleSubscribe(ps, msg.subId, msg.symbol)
      return
    case 'unsubscribeTape':
      handleUnsubscribe(ps, msg.subId)
      return
    default:
      return
  }
}

async function detachPort(portId: string): Promise<void> {
  const ps = ports.get(portId)
  if (!ps) return
  ports.delete(portId)
  const symbols = new Set(ps.subs.values())
  for (const symbol of symbols) {
    const room = rooms.get(symbol)
    if (!room) continue
    room.listeners = room.listeners.filter((l) => l.portId !== portId)
    void stopRoomIfEmpty(symbol)
  }
  ps.subs.clear()
  try {
    ps.port.close()
  } catch {
    // ignore
  }
}

function onSharedWorkerConnect(event: MessageEvent): void {
  const port = event.ports[0]
  if (!port) return
  const id = `p${nextPortId++}`
  const portState: PortState = { id, port, subs: new Map() }
  ports.set(id, portState)

  port.onmessage = (ev: MessageEvent<TradesSharedTabMessage>) => {
    handlePortMessage(portState, ev.data)
  }
  port.onmessageerror = () => {
    void detachPort(id)
  }
  port.start()
  post(port, { type: 'ready' })
  console.info('[TradesShared worker] port connected', id)
}

addEventListener('connect', onSharedWorkerConnect as EventListener)
