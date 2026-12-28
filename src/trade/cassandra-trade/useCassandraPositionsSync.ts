import { useEffect, useState, useSyncExternalStore } from 'react'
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
 * Держит FinRez hub при активной сессии (для страницы Балансы).
 */
export function useCassandraFinRezSync(): void {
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
      resetCassandraFinRezHub()
      return
    }
    let cancelled = false
    let unsub: (() => void) | undefined
    void ensureCassandraSession()
      .then((ok) => {
        if (cancelled || !ok) {
          return
        }
        unsub = subscribeCassandraFinRezHub()
      })
      .catch((error) => {
        console.warn('[cassandra] finrez sync session', error)
      })
    return () => {
      cancelled = true
      unsub?.()
    }
  }, [sessionAlive, hubEpoch])
}

/** Alias: полный sync пока = finrez (остальные хабы — по мере надобности). */
export function useCassandraPositionsSync(): void {
  useCassandraFinRezSync()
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

/** Заглушки для стакана (пока без positions/orders hubs). */
export function useCassandraPositions(_enabled = true): readonly unknown[] {
  return []
}

export function useCassandraOrders(_enabled = true): readonly unknown[] {
  return []
}

export function useCassandraGroupOrders(_enabled = true): readonly unknown[] {
  return []
}
