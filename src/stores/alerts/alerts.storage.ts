import type { PersistStorage, StorageValue } from 'zustand/middleware'

import type { Alert, AlertsPersistedState } from './alerts.types'
import { normalizeAlert } from './alerts.utils'

/** Разрешает persist.setItem после завершения rehydrate. */
let alertsStorageHydrated = false

/**
 * Разрешает одну запись пустого массива (пользователь удалил все алерты).
 * Без флага пустая запись поверх непустого localStorage блокируется.
 */
let allowEmptyAlertsWrite = false

/** Возвращает true, если rehydrate из localStorage завершён. */
export function isAlertsStorageHydrated(): boolean {
  return alertsStorageHydrated
}

/** Помечает storage как готовый к записи. */
export function markAlertsStorageHydrated(): void {
  alertsStorageHydrated = true
}

/** Разрешает следующую запись пустого списка алертов в localStorage. */
export function allowNextEmptyAlertsPersist(): void {
  allowEmptyAlertsWrite = true
}

/**
 * Persist в ключ `alerts` (массив JSON).
 */
export const alertsLegacyStorage: PersistStorage<AlertsPersistedState> = {
  getItem: (_name): StorageValue<AlertsPersistedState> | null => {
    try {
      const raw = localStorage.getItem('alerts')
      if (!raw) {
        return null
      }
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) {
        return {
          state: {
            alerts: parsed.map((item) => normalizeAlert(item as Alert)),
          },
          version: 0,
        }
      }
      return null
    } catch {
      return null
    }
  },
  setItem: (_name, value): void => {
    if (!alertsStorageHydrated) {
      return
    }
    try {
      const nextAlerts = value.state?.alerts ?? []
      if (nextAlerts.length === 0) {
        if (!allowEmptyAlertsWrite) {
          const raw = localStorage.getItem('alerts')
          if (raw) {
            const existing = JSON.parse(raw) as unknown
            if (Array.isArray(existing) && existing.length > 0) {
              return
            }
          }
        }
        allowEmptyAlertsWrite = false
      }
      localStorage.setItem('alerts', JSON.stringify(nextAlerts))
    } catch {
      allowEmptyAlertsWrite = false
    }
  },
  removeItem: (): void => {
    localStorage.removeItem('alerts')
  },
}
