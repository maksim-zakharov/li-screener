import {
  CASSANDRA_FRONTEND_HEADER,
  CASSANDRA_REFRESH_HEADER,
  absorbCassandraTokensFromResponse,
  getCassandraApiBaseSync,
  loadCassandraAccessToken,
  loadCassandraRefreshToken,
  reloginCassandraFromStoredCredentials,
} from '@/api/cassandra.api'
import type { CassandraNegotiateResponse, CassandraSignalrInvocation } from './cassandra-positions.types'

/** Разделитель кадров SignalR JSON protocol */
export const SIGNALR_RECORD_SEPARATOR = '\x1e'

/** База API Cassandra (после ensureCassandraBases). */
export function cassandraApiBaseUrl(): string {
  return getCassandraApiBaseSync()
}

/**
 * HTTP base → WS origin + path prefix.
 */
export function buildCassandraWsOrigin(
  httpBase = cassandraApiBaseUrl(),
  loc = typeof window !== 'undefined' ? window.location : null,
): string {
  if (/^https?:\/\//i.test(httpBase)) {
    return httpBase.replace(/^http/i, 'ws')
  }
  if (!loc) {
    return `ws://localhost${httpBase}`
  }
  const protocol = loc.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${loc.host}${httpBase}`
}

/**
 * Разбирает кадры SignalR (разделитель \x1e).
 */
export function splitSignalrRecords(
  chunk: string,
  pending: string,
): { frames: string[]; rest: string } {
  const combined = `${pending}${chunk}`
  const parts = combined.split(SIGNALR_RECORD_SEPARATOR)
  const rest = parts.pop() ?? ''
  return {
    frames: parts.map((p) => p.trim()).filter(Boolean),
    rest,
  }
}

/**
 * Negotiate SignalR для указанного хаба.
 */
export async function negotiateCassandraHub(
  hubPath: string,
  accessToken: string,
  email?: string | null,
  extraQuery?: Record<string, string>,
): Promise<string> {
  const query = new URLSearchParams({
    negotiateVersion: '1',
    ...extraQuery,
  })
  if (email?.trim()) {
    query.set('email', email.trim())
  }
  const url = `${cassandraApiBaseUrl()}/hubs/${hubPath}/negotiate?${query.toString()}`
  const buildNegotiateHeaders = (token: string): HeadersInit => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-frontend': CASSANDRA_FRONTEND_HEADER,
    }
    const refresh = loadCassandraRefreshToken()
    if (refresh) {
      headers[CASSANDRA_REFRESH_HEADER] = refresh
    }
    return headers
  }
  let tokenForNegotiate = accessToken
  let response = await fetch(url, {
    method: 'POST',
    headers: buildNegotiateHeaders(tokenForNegotiate),
  })
  absorbCassandraTokensFromResponse(response)
  if (response.status === 401 || response.status === 502) {
    const ok = await reloginCassandraFromStoredCredentials()
    const nextToken = loadCassandraAccessToken()
    if (ok && nextToken) {
      tokenForNegotiate = nextToken
      response = await fetch(url, {
        method: 'POST',
        headers: buildNegotiateHeaders(tokenForNegotiate),
      })
      absorbCassandraTokensFromResponse(response)
    }
  }
  const data = (await response.json().catch(() => null)) as CassandraNegotiateResponse | null
  if (!response.ok) {
    throw new Error(`Cassandra negotiate /hubs/${hubPath} HTTP ${response.status}`)
  }
  if (data?.error) {
    throw new Error(data.error)
  }
  const token = data?.connectionToken || data?.connectionId
  if (!token) {
    throw new Error(`Cassandra negotiate /hubs/${hubPath}: нет connectionToken`)
  }
  return token
}

/**
 * Собирает WS URL хаба.
 */
export function buildCassandraHubWsUrl(params: {
  hubPath: string
  connectionToken: string
  accessToken: string
  email?: string
  omitEmail?: boolean
  extraQuery?: Record<string, string>
  httpBase?: string
}): string {
  const origin = buildCassandraWsOrigin(params.httpBase ?? cassandraApiBaseUrl())
  const query = new URLSearchParams({
    id: params.connectionToken,
    access_token: params.accessToken,
    ...params.extraQuery,
  })
  if (!params.omitEmail && params.email?.trim()) {
    query.set('email', params.email.trim())
  }
  return `${origin}/hubs/${params.hubPath}?${query.toString()}`
}

export type CassandraHubListener = () => void

/** Параметры фабрики SignalR-хаба Cassandra */
export interface CreateCassandraSignalrHubOptions {
  hubPath: string
  logLabel: string
  negotiateExtraQuery?: Record<string, string>
  wsExtraQuery?: Record<string, string>
  omitEmailOnNegotiate?: boolean
  omitEmailOnWs?: boolean
  loadAccessToken: () => string | null
  loadEmail: () => string
  setConnected: (value: boolean) => void
  clearStore: () => void
  onInvocation: (message: CassandraSignalrInvocation) => void
  onReady?: (ctx: { send: (payload: object) => void }) => void
}

/**
 * RefCount SignalR-хаб с reconnect (JSON protocol).
 */
export function createCassandraSignalrHub(options: CreateCassandraSignalrHubOptions) {
  let ws: WebSocket | null = null
  let refCount = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let disconnectTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectAttempt = 0
  let stopped = true
  let receiveBuffer = ''
  let connectEpoch = 0
  let opening = false
  const hubListeners = new Set<CassandraHubListener>()

  function clearReconnectTimer(): void {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  function clearDisconnectTimer(): void {
    if (disconnectTimer) {
      clearTimeout(disconnectTimer)
      disconnectTimer = null
    }
  }

  function notifyHubListeners(): void {
    for (const listener of [...hubListeners]) {
      try {
        listener()
      } catch {
        // ignore
      }
    }
  }

  function isSocketOpen(socket: WebSocket): boolean {
    return socket.readyState === 1
  }

  function isSocketOpenOrConnecting(socket: WebSocket): boolean {
    return socket.readyState === 0 || socket.readyState === 1
  }

  function needsSocket(): boolean {
    return !stopped && refCount > 0
  }

  function sendSignalr(socket: WebSocket, payload: object): void {
    if (!isSocketOpen(socket)) {
      return
    }
    socket.send(`${JSON.stringify(payload)}${SIGNALR_RECORD_SEPARATOR}`)
  }

  function closeSocketQuiet(socket: WebSocket | null): void {
    if (!socket) {
      return
    }
    try {
      socket.onopen = null
      socket.onmessage = null
      socket.onerror = null
      socket.onclose = null
      socket.close()
    } catch {
      // ignore
    }
  }

  function handleFrame(socket: WebSocket, raw: string, handshakeDone: { value: boolean }): void {
    if (ws !== socket) {
      return
    }
    let parsed: CassandraSignalrInvocation | Record<string, unknown>
    try {
      parsed = JSON.parse(raw) as CassandraSignalrInvocation
    } catch {
      return
    }

    if (!handshakeDone.value) {
      if ('error' in parsed && parsed.error) {
        socket.close()
        return
      }
      handshakeDone.value = true
      sendSignalr(socket, { type: 6 })
      options.setConnected(true)
      reconnectAttempt = 0
      try {
        options.onReady?.({
          send: (payload) => {
            if (ws === socket) {
              sendSignalr(socket, payload)
            }
          },
        })
      } catch (error) {
        console.warn(`[cassandra] onReady ${options.logLabel}`, error)
      }
      notifyHubListeners()
      return
    }

    if (parsed.type === 6) {
      sendSignalr(socket, { type: 6 })
      return
    }

    if (parsed.type === 7) {
      socket.close()
      return
    }

    options.onInvocation(parsed as CassandraSignalrInvocation)
    notifyHubListeners()
  }

  async function connectOnce(epoch: number): Promise<void> {
    const accessToken = options.loadAccessToken()
    const email = options.loadEmail()
    if (!accessToken || !email) {
      options.clearStore()
      return
    }
    if (!needsSocket() || epoch !== connectEpoch) {
      return
    }
    if (ws && isSocketOpenOrConnecting(ws)) {
      return
    }

    const connectionToken = await negotiateCassandraHub(
      options.hubPath,
      accessToken,
      options.omitEmailOnNegotiate ? undefined : email,
      options.negotiateExtraQuery,
    )
    if (!needsSocket() || epoch !== connectEpoch) {
      return
    }

    const liveAccessToken = loadCassandraAccessToken() ?? accessToken
    const url = buildCassandraHubWsUrl({
      hubPath: options.hubPath,
      connectionToken,
      accessToken: liveAccessToken,
      email,
      omitEmail: options.omitEmailOnWs,
      extraQuery: options.wsExtraQuery,
    })
    const socket = new WebSocket(url)
    if (!needsSocket() || epoch !== connectEpoch) {
      closeSocketQuiet(socket)
      return
    }

    closeSocketQuiet(ws)
    ws = socket
    receiveBuffer = ''
    const handshakeDone = { value: false }

    socket.onopen = () => {
      if (ws !== socket) {
        return
      }
      if (epoch === connectEpoch) {
        opening = false
      }
      sendSignalr(socket, { protocol: 'json', version: 1 })
    }

    socket.onmessage = (event) => {
      if (ws !== socket) {
        return
      }
      const text = typeof event.data === 'string' ? event.data : ''
      const { frames, rest } = splitSignalrRecords(text, receiveBuffer)
      receiveBuffer = rest
      for (const frame of frames) {
        handleFrame(socket, frame, handshakeDone)
      }
    }

    socket.onerror = () => {
      if (ws !== socket) {
        return
      }
      console.warn(`[cassandra] WS error ${options.logLabel}`)
    }

    socket.onclose = (event) => {
      if (ws !== socket) {
        return
      }
      ws = null
      if (epoch === connectEpoch) {
        opening = false
      }
      options.setConnected(false)
      notifyHubListeners()
      if (event.code !== 1000) {
        console.warn(
          `[cassandra] WS close ${options.logLabel}: code=${event.code} reason=${event.reason || '—'}`,
        )
      }
      scheduleReconnect()
    }
  }

  function ensureSocket(): void {
    if (!needsSocket()) {
      return
    }
    if (ws && isSocketOpenOrConnecting(ws)) {
      return
    }
    if (opening) {
      return
    }

    opening = true
    const epoch = ++connectEpoch
    void connectOnce(epoch)
      .then(() => {
        if (epoch !== connectEpoch) {
          return
        }
        if (!(ws && isSocketOpenOrConnecting(ws))) {
          opening = false
        }
      })
      .catch((error) => {
        if (epoch !== connectEpoch) {
          return
        }
        opening = false
        console.warn(`[cassandra] не удалось открыть ${options.logLabel}`, error)
        options.setConnected(false)
        scheduleReconnect()
      })
  }

  function scheduleReconnect(): void {
    if (!needsSocket() || opening) {
      return
    }
    if (ws && isSocketOpenOrConnecting(ws)) {
      return
    }
    clearReconnectTimer()
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(reconnectAttempt, 5))
    reconnectAttempt += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      ensureSocket()
    }, delay)
  }

  function detachCurrentSocket(): void {
    clearReconnectTimer()
    clearDisconnectTimer()
    connectEpoch += 1
    opening = false
    const current = ws
    ws = null
    closeSocketQuiet(current)
  }

  return {
    subscribe(onUpdate?: CassandraHubListener): () => void {
      clearDisconnectTimer()
      stopped = false
      refCount += 1
      if (onUpdate) {
        hubListeners.add(onUpdate)
      }
      ensureSocket()

      return () => {
        if (onUpdate) {
          hubListeners.delete(onUpdate)
        }
        refCount = Math.max(0, refCount - 1)
        if (refCount === 0) {
          clearDisconnectTimer()
          disconnectTimer = setTimeout(() => {
            disconnectTimer = null
            if (refCount > 0) {
              return
            }
            stopped = true
            detachCurrentSocket()
            options.setConnected(false)
          }, 0)
        }
      }
    },

    send(payload: object): boolean {
      if (!ws || !isSocketOpen(ws)) {
        return false
      }
      sendSignalr(ws, payload)
      return true
    },

    reset(): void {
      reconnectAttempt = 0
      receiveBuffer = ''
      detachCurrentSocket()
      options.clearStore()
      if (needsSocket()) {
        ensureSocket()
      }
    },
  }
}
