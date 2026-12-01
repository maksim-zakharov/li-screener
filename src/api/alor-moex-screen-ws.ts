import { io, type Socket } from 'socket.io-client'
import { buildAlorMoexSocketIoUrl, buildAlorSocketIoEnginePath } from '@/api/alor-gateway'
import type {
  AlorServerSizeUpdate,
  AlorServerTwapUpdate,
  AlorServerTwapsSnapshot,
} from '@/ClusterChart/alor-moex-types'

export type AlorScreenTwapsPayload =
  | AlorServerTwapsSnapshot
  | AlorServerTwapUpdate
  | AlorServerSizeUpdate

type TwapsListener = (payload: AlorScreenTwapsPayload) => void

/**
 * Тонкий Socket.IO клиент роли screen: только subscribe_twaps / updates.
 * Без DataService — один синглтон на приложение.
 */
class AlorMoexScreenWsClient {
  private socket: Socket | null = null
  private twapSymbols: string[] = []
  private subscribed = false
  private readonly listeners = new Set<TwapsListener>()

  /** Подписка на события twaps / twap_update / size_update. */
  subscribe(listener: TwapsListener): () => void {
    this.listeners.add(listener)
    this.ensureConnected()
    this.emitSubscribeTwaps()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) {
        this.emitUnsubscribeTwaps()
        this.disconnectIdle()
      }
    }
  }

  /** Фильтр тикеров для subscribe_twaps (пусто = весь экран). */
  setTwapSymbols(symbols: readonly string[]): void {
    this.twapSymbols = [...symbols]
    if (this.subscribed) {
      this.emitSubscribeTwaps()
    }
  }

  private ensureConnected(): void {
    if (this.socket) {
      return
    }
    this.socket = io(buildAlorMoexSocketIoUrl(), {
      path: buildAlorSocketIoEnginePath(),
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
      withCredentials: true,
      forceNew: true,
      multiplex: false,
    })

    this.socket.on('connect', () => {
      if (this.listeners.size > 0) {
        this.emitSubscribeTwaps()
      }
    })

    this.socket.on('twaps', (payload: AlorServerTwapsSnapshot) => {
      if (!payload || !Array.isArray(payload.items)) {
        return
      }
      this.fanout({
        ...payload,
        sizes: Array.isArray(payload.sizes) ? payload.sizes : [],
      })
    })

    this.socket.on('twap_update', (payload: AlorServerTwapUpdate) => {
      if (!payload?.symbol || !Array.isArray(payload.items)) {
        return
      }
      this.fanout(payload)
    })

    this.socket.on('size_update', (payload: AlorServerSizeUpdate) => {
      if (!payload?.symbol || !Array.isArray(payload.items) || payload.items.length === 0) {
        return
      }
      this.fanout(payload)
    })
  }

  private emitSubscribeTwaps(): void {
    this.ensureConnected()
    if (!this.socket?.connected) {
      this.subscribed = true
      return
    }
    const payload =
      this.twapSymbols.length > 0 ? { symbol: this.twapSymbols.join(',') } : {}
    this.socket.emit('subscribe_twaps', payload)
    this.subscribed = true
  }

  private emitUnsubscribeTwaps(): void {
    if (!this.socket?.connected) {
      this.subscribed = false
      return
    }
    const payload =
      this.twapSymbols.length > 0 ? { symbol: this.twapSymbols.join(',') } : {}
    this.socket.emit('unsubscribe_twaps', payload)
    this.subscribed = false
  }

  private disconnectIdle(): void {
    if (!this.socket) {
      return
    }
    this.socket.removeAllListeners()
    this.socket.disconnect()
    this.socket = null
    this.subscribed = false
  }

  private fanout(payload: AlorScreenTwapsPayload): void {
    for (const listener of this.listeners) {
      try {
        listener(payload)
      } catch (error) {
        console.error('Ошибка слушателя alor-moex screen WS', error)
      }
    }
  }
}

/** Синглтон screen-клиента TWAP/sizes. */
export const alorMoexScreenWs = new AlorMoexScreenWsClient()
