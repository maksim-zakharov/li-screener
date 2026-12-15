/**
 * Tab ↔ локальный Alor trades hub (Rust / Tauri).
 */
import { invoke } from '@tauri-apps/api/core'
import { getAlorRefreshToken } from '@/api/alor-client'
import type { AggregatedTradeRow } from '@/pages/TradesPage/aggregate-trades'
import type { TradesTapeSubscriptionHandlers } from '@/api/shared-ws/trades-shared-bridge'
import { isTauriShell } from '@/tauri/is-tauri-shell'

let cachedBase: string | null = null
let ws: WebSocket | null = null
let ready = false
let initFailed = false
let nextSubId = 1
const pendingSubs = new Map<
  string,
  { symbol: string; handlers: TradesTapeSubscriptionHandlers }
>()
const outbox: string[] = []
let readyWaiters: Array<(ok: boolean) => void> = []

async function resolveBase(): Promise<string | null> {
  if (!isTauriShell()) return null
  if (cachedBase) return cachedBase
  try {
    const base = (await invoke<string>('get_alor_trades_api_base')).replace(/\/$/, '')
    cachedBase = base
    return base
  } catch (err) {
    console.warn('[AlorTradesTauri]', err)
    return null
  }
}

function flushOutbox(): void {
  if (!ws || ws.readyState !== WebSocket.OPEN || !ready) return
  while (outbox.length) {
    const msg = outbox.shift()
    if (msg) ws.send(msg)
  }
}

function post(obj: Record<string, unknown>): void {
  const text = JSON.stringify(obj)
  if (!ws || ws.readyState !== WebSocket.OPEN || !ready) {
    outbox.push(text)
    return
  }
  try {
    ws.send(text)
  } catch (err) {
    console.warn('[AlorTradesTauri] send failed', err)
  }
}

function syncAuth(): void {
  const refresh = getAlorRefreshToken()
  if (!refresh) {
    post({ type: 'clearAuth' })
    return
  }
  const access = localStorage.getItem('accessToken')?.trim() || null
  post({ type: 'setAuth', refreshToken: refresh, accessToken: access })
}

function fanoutBySymbol(
  symbol: string,
  apply: (handlers: TradesTapeSubscriptionHandlers) => void,
): void {
  const needle = symbol.trim().toUpperCase()
  for (const sub of pendingSubs.values()) {
    if (sub.symbol.toUpperCase() === needle) {
      apply(sub.handlers)
    }
  }
}

function handleMessage(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return
  const msg = raw as Record<string, unknown>
  switch (msg.type) {
    case 'ready':
      ready = true
      syncAuth()
      flushOutbox()
      for (const w of readyWaiters) w(true)
      readyWaiters = []
      return
    case 'authUpdated': {
      const access = typeof msg.accessToken === 'string' ? msg.accessToken.trim() : ''
      if (access) {
        localStorage.setItem('accessToken', access)
        window.dispatchEvent(
          new CustomEvent('alor-access-token-updated', { detail: { accessToken: access } }),
        )
      }
      return
    }
    case 'authError':
      console.warn('[AlorTradesTauri] auth:', msg.message)
      return
    case 'tapeStatus': {
      const subId = String(msg.subId ?? '')
      const sub = pendingSubs.get(subId)
      if (!sub) return
      sub.handlers.onStatus({
        loading: Boolean(msg.loading),
        live: Boolean(msg.live),
        error: typeof msg.error === 'string' ? msg.error : msg.error == null ? null : String(msg.error),
      })
      return
    }
    case 'tapeSnapshot': {
      const subId = String(msg.subId ?? '')
      const sub = pendingSubs.get(subId)
      if (!sub) return
      sub.handlers.onSnapshot((msg.rows as AggregatedTradeRow[]) ?? [])
      return
    }
    case 'tapeUpsert': {
      const subId = String(msg.subId ?? '')
      const sub = pendingSubs.get(subId)
      if (!sub) return
      sub.handlers.onUpsert((msg.rows as AggregatedTradeRow[]) ?? [])
      return
    }
    case 'tapeStatusBySymbol': {
      const symbol = String(msg.symbol ?? '')
      fanoutBySymbol(symbol, (h) =>
        h.onStatus({
          loading: Boolean(msg.loading),
          live: Boolean(msg.live),
          error:
            typeof msg.error === 'string' ? msg.error : msg.error == null ? null : String(msg.error),
        }),
      )
      return
    }
    case 'tapeSnapshotBySymbol': {
      const symbol = String(msg.symbol ?? '')
      fanoutBySymbol(symbol, (h) => h.onSnapshot((msg.rows as AggregatedTradeRow[]) ?? []))
      return
    }
    case 'tapeUpsertBySymbol': {
      const symbol = String(msg.symbol ?? '')
      fanoutBySymbol(symbol, (h) => h.onUpsert((msg.rows as AggregatedTradeRow[]) ?? []))
      return
    }
    case 'error': {
      const subId = typeof msg.subId === 'string' ? msg.subId : ''
      if (subId) {
        pendingSubs.get(subId)?.handlers.onStatus({
          loading: false,
          live: false,
          error: String(msg.message ?? 'error'),
        })
      } else {
        console.warn('[AlorTradesTauri]', msg.message)
      }
      return
    }
    default:
      return
  }
}

async function ensureSocket(): Promise<boolean> {
  if (!isTauriShell()) return false
  if (initFailed) return false
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return true
  }
  const base = await resolveBase()
  if (!base) {
    initFailed = true
    return false
  }
  return new Promise((resolve) => {
    try {
      const url = base.replace(/^http/, 'ws') + '/ws'
      const socket = new WebSocket(url)
      ws = socket
      const timeout = window.setTimeout(() => {
        if (!ready) {
          initFailed = true
          try {
            socket.close()
          } catch {
            // ignore
          }
          for (const w of readyWaiters) w(false)
          readyWaiters = []
          resolve(false)
        }
      }, 4000)
      socket.onopen = () => {
        // ждём ready от сервера
      }
      socket.onmessage = (ev) => {
        try {
          handleMessage(JSON.parse(String(ev.data)))
        } catch {
          // ignore
        }
      }
      socket.onerror = () => {
        window.clearTimeout(timeout)
        initFailed = true
        for (const w of readyWaiters) w(false)
        readyWaiters = []
        resolve(false)
      }
      socket.onclose = () => {
        ready = false
        ws = null
      }
      readyWaiters.push((ok) => {
        window.clearTimeout(timeout)
        resolve(ok)
      })
    } catch (err) {
      console.warn('[AlorTradesTauri]', err)
      initFailed = true
      resolve(false)
    }
  })
}

/** Доступен ли Tauri Alor trades hub. */
export function canTryAlorTradesTauri(): boolean {
  return isTauriShell() && !initFailed
}

/** Ждёт ready локального hub. */
export async function waitAlorTradesTauriReady(timeoutMs = 4000): Promise<boolean> {
  if (!canTryAlorTradesTauri()) return false
  if (ready && ws?.readyState === WebSocket.OPEN) return true
  const ok = await ensureSocket()
  if (!ok) return false
  if (ready) return true
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(false), timeoutMs)
    readyWaiters.push((v) => {
      window.clearTimeout(timer)
      resolve(v)
    })
  })
}

/**
 * Подписка на ленту через Rust hub.
 * `null` — hub недоступен.
 */
export function subscribeAlorTradesTauri(
  symbol: string,
  handlers: TradesTapeSubscriptionHandlers,
): (() => void) | null {
  const ticker = symbol.trim()
  if (!ticker || !ws || !ready) return null
  const subId = `t${nextSubId++}`
  pendingSubs.set(subId, { symbol: ticker, handlers })
  syncAuth()
  post({ type: 'subscribeTape', subId, symbol: ticker })
  return () => {
    pendingSubs.delete(subId)
    post({ type: 'unsubscribeTape', subId })
  }
}
