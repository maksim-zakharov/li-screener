import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  CASSANDRA_TOKEN_REFRESHED_EVENT,
  ensureCassandraSession,
  hasCassandraSession as hasSessionFromApi,
  loadCassandraTradeAccountNumber,
} from '@/api/cassandra.api'
import { cassandraFinRezStore } from './cassandra-finrez.store'
import {
  filterCassandraFinRezByAccount,
  resetCassandraFinRezHub,
  subscribeCassandraFinRezHub,
} from './cassandra-finrez.signalr'
import type { CassandraHubFinRez } from './cassandra-finrez.types'
import { cassandraOrdersStore } from './cassandra-orders.store'
import {
  cassandraOrderPrice,
  cassandraOrderSideLabel,
  filterCassandraGroupOrdersByAccount,
  filterCassandraOrdersByAccount,
  resetCassandraOrderHub,
  subscribeCassandraOrderHub,
} from './cassandra-orders.signalr'
import type { CassandraHubGroupOrder, CassandraHubOrder } from './cassandra-orders.types'
import { cassandraPositionsStore } from './cassandra-positions.store'
import {
  cassandraSignedVolume,
  normalizeCassandraAccountNumber,
  resetCassandraPositionsHub,
  subscribeCassandraPositionsHub,
} from './cassandra-positions.signalr'
import type { CassandraHubPosition } from './cassandra-positions.types'

/** Событие смены логина/логаута Cassandra */
export const CASSANDRA_SETTINGS_EVENT = 'cassandra-settings-changed'

/**
 * Уведомляет о смене сессии Cassandra.
 */
export function notifyCassandraSettingsChanged(): void {
  if (typeof window === 'undefined') {
    return
  }
  window.dispatchEvent(new Event(CASSANDRA_SETTINGS_EVENT))
}

/**
 * Есть ли сохранённая сессия Cassandra.
 */
export function hasCassandraSession(): boolean {
  return hasSessionFromApi()
}

/**
 * Фильтр позиций по выбранному торговому счёту (если задан).
 */
export function filterCassandraPositionsByAccount(
  positions: readonly CassandraHubPosition[],
  tradeAccountNumber?: string | null,
): CassandraHubPosition[] {
  const wanted = normalizeCassandraAccountNumber(tradeAccountNumber)
  if (!wanted) {
    return positions as CassandraHubPosition[]
  }
  return positions.filter((p) => normalizeCassandraAccountNumber(p.ac) === wanted)
}

/**
 * Держит FinRez hub при активной сессии (для страницы Балансы).
 */
export function useCassandraFinRezSync(): void {
  useCassandraLiveHubs({ finRez: true, positions: false, orders: false })
}

/**
 * Держит SignalR Cassandra hubs при активной сессии.
 * Смена tradeAccount не рвёт WS — фильтр на клиенте.
 */
export function useCassandraPositionsSync(): void {
  useCassandraLiveHubs({ finRez: true, positions: true, orders: true })
}

interface CassandraLiveHubsFlags {
  /** FinRez / балансы */
  finRez: boolean
  /** Хаб позиций */
  positions: boolean
  /** Хаб заявок */
  orders: boolean
}

/**
 * Общая подписка на живые хабы Cassandra после восстановления сессии.
 */
function useCassandraLiveHubs(flags: CassandraLiveHubsFlags): void {
  const [sessionAlive, setSessionAlive] = useState(() => hasCassandraSession())
  const [hubEpoch, setHubEpoch] = useState(0)

  useEffect(() => {
    const syncSession = () => setSessionAlive(hasCassandraSession())
    const onTokenRefreshed = () => setHubEpoch((v) => v + 1)
    window.addEventListener(CASSANDRA_SETTINGS_EVENT, syncSession)
    window.addEventListener('storage', syncSession)
    window.addEventListener(CASSANDRA_TOKEN_REFRESHED_EVENT, onTokenRefreshed)
    return () => {
      window.removeEventListener(CASSANDRA_SETTINGS_EVENT, syncSession)
      window.removeEventListener('storage', syncSession)
      window.removeEventListener(CASSANDRA_TOKEN_REFRESHED_EVENT, onTokenRefreshed)
    }
  }, [])

  useEffect(() => {
    if (!sessionAlive) {
      if (flags.finRez) {
        resetCassandraFinRezHub()
      }
      if (flags.positions) {
        resetCassandraPositionsHub()
      }
      if (flags.orders) {
        resetCassandraOrderHub()
      }
      return
    }
    let cancelled = false
    const unsubs: Array<() => void> = []
    void ensureCassandraSession()
      .catch((error) => {
        console.warn('[cassandra] live hubs session', error)
        return false
      })
      .then(() => {
        if (cancelled || !hasCassandraSession()) {
          return
        }
        if (flags.positions) {
          unsubs.push(subscribeCassandraPositionsHub())
        }
        if (flags.orders) {
          unsubs.push(subscribeCassandraOrderHub())
        }
        if (flags.finRez) {
          unsubs.push(subscribeCassandraFinRezHub())
        }
      })
    return () => {
      cancelled = true
      for (const unsub of unsubs) {
        unsub()
      }
    }
  }, [sessionAlive, hubEpoch, flags.finRez, flags.positions, flags.orders])
}

/**
 * Live-позиции Cassandra для UI.
 */
export function useCassandraPositions(
  filterBySelectedAccount = true,
): readonly CassandraHubPosition[] {
  const positions = useSyncExternalStore(
    cassandraPositionsStore.subscribe,
    cassandraPositionsStore.getPositions,
    () => [] as readonly CassandraHubPosition[],
  )
  const tradeAccount = filterBySelectedAccount ? loadCassandraTradeAccountNumber() : null
  return useMemo(() => {
    if (!filterBySelectedAccount) {
      return positions
    }
    return filterCassandraPositionsByAccount(positions, tradeAccount)
  }, [positions, filterBySelectedAccount, tradeAccount])
}

/**
 * Live-заявки Cassandra для UI.
 */
export function useCassandraOrders(filterBySelectedAccount = true): readonly CassandraHubOrder[] {
  const orders = useSyncExternalStore(
    cassandraOrdersStore.subscribe,
    cassandraOrdersStore.getOrders,
    () => [] as readonly CassandraHubOrder[],
  )
  const tradeAccount = filterBySelectedAccount ? loadCassandraTradeAccountNumber() : null
  return useMemo(() => {
    if (!filterBySelectedAccount) {
      return orders
    }
    return filterCassandraOrdersByAccount(orders, tradeAccount)
  }, [orders, filterBySelectedAccount, tradeAccount])
}

/**
 * Live GroupOrders Cassandra (агрегаты по цене) для стакана.
 */
export function useCassandraGroupOrders(
  filterBySelectedAccount = true,
): readonly CassandraHubGroupOrder[] {
  const groups = useSyncExternalStore(
    cassandraOrdersStore.subscribe,
    cassandraOrdersStore.getGroupOrders,
    () => [] as readonly CassandraHubGroupOrder[],
  )
  const tradeAccount = filterBySelectedAccount ? loadCassandraTradeAccountNumber() : null
  return useMemo(() => {
    if (!filterBySelectedAccount) {
      return groups
    }
    return filterCassandraGroupOrdersByAccount(groups, tradeAccount)
  }, [groups, filterBySelectedAccount, tradeAccount])
}

/**
 * Live FinRez rows.
 * @param filterBySelectedAccount — если true, только выбранный торговый счёт из настроек.
 */
export function useCassandraFinRez(
  filterBySelectedAccount = true,
): readonly CassandraHubFinRez[] {
  const rows = useSyncExternalStore(
    cassandraFinRezStore.subscribe,
    () => cassandraFinRezStore.getRows(),
    () => [],
  )
  if (!filterBySelectedAccount) {
    return rows
  }
  const account = loadCassandraTradeAccountNumber()
  return filterCassandraFinRezByAccount(rows, account || null)
}

/**
 * FinRez WS connected.
 */
export function useCassandraFinRezConnected(): boolean {
  return useSyncExternalStore(
    cassandraFinRezStore.subscribe,
    () => cassandraFinRezStore.isConnected(),
    () => false,
  )
}

export { cassandraOrderPrice, cassandraOrderSideLabel, cassandraSignedVolume, normalizeCassandraAccountNumber }
