import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { notifyAlertChartSubscribers, removeAlertChartLine } from './alerts-chart-bridge'
import { alertsLegacyStorage, allowNextEmptyAlertsPersist, markAlertsStorageHydrated } from './alerts.storage'
import type { Alert, AlertDraft } from './alerts.types'
import {
  areAlertsEqual,
  buildAlertsByTickerIndex,
  EMPTY_ALERTS,
  getAlertsFromIndex,
  normalizeAlert,
  normalizeAlertTickerKey,
} from './alerts.utils'

interface AlertsStoreState {
  /** Persisted: все алерты. */
  alerts: Alert[]
  /** Денормализованный индекс по тикеру (не persist). */
  alertsByTicker: Record<string, Alert[]>
  /** Черновик диалога настройки алерта (не persist). */
  alertDraft: AlertDraft | null
}

interface AlertsStoreActions {
  /** Добавляет алерт. */
  addAlert: (alert: Alert) => void
  /** Удаляет алерт. */
  deleteAlert: (alert: Alert) => void
  /** Обновляет цену алерта (drag линии), без перерисовки с нуля. */
  updateAlertPrice: (alert: Alert, price: number) => Alert | null
  /** Включает / выключает алерт. */
  setAlertEnabled: (alert: Alert, enabled: boolean) => void
  /** Открывает диалог настройки алерта. */
  openAlertDialog: (draft: AlertDraft) => void
  /** Закрывает диалог настройки алерта. */
  closeAlertDialog: () => void
  /** Алерты по тикеру (imperative, для datafeed). */
  getAlertsByTicker: (ticker: string, onlyEnabled?: boolean) => Alert[]
}

export type AlertsStore = AlertsStoreState & AlertsStoreActions

function applyAlertsMutation(
  set: (partial: Partial<AlertsStoreState>) => void,
  nextAlerts: Alert[],
  removed: Alert[],
  added: Alert[],
): void {
  if (nextAlerts.length === 0) {
    allowNextEmptyAlertsPersist()
  }
  set({
    alerts: nextAlerts,
    alertsByTicker: buildAlertsByTickerIndex(nextAlerts),
  })

  for (const alert of removed) {
    removeAlertChartLine(alert)
    notifyAlertChartSubscribers(alert, 'delete')
  }
  for (const alert of added) {
    if (alert.enabled !== false) {
      notifyAlertChartSubscribers(alert, 'add')
    }
  }
}

export const useAlertsStore = create<AlertsStore>()(
  persist(
    (set, get) => ({
      alerts: [],
      alertsByTicker: {},
      alertDraft: null,

      addAlert: (rawAlert) => {
        const alert = normalizeAlert(rawAlert)
        const alerts = [...get().alerts, alert]
        applyAlertsMutation(set, alerts, [], [alert])
      },

      deleteAlert: (alert) => {
        const alerts = get().alerts.filter((row) => !areAlertsEqual(row, alert))
        if (alerts.length === get().alerts.length) {
          return
        }
        applyAlertsMutation(set, alerts, [alert], [])
      },

      updateAlertPrice: (alert, price) => {
        if (!Number.isFinite(price) || price <= 0) {
          return null
        }
        let updated: Alert | null = null
        const alerts = get().alerts.map((row) => {
          if (!areAlertsEqual(row, alert)) {
            return row
          }
          updated = normalizeAlert({ ...row, price: Number(price.toFixed(5)) })
          return updated
        })
        if (!updated) {
          return null
        }
        if (alerts.length === 0) {
          allowNextEmptyAlertsPersist()
        }
        set({
          alerts,
          alertsByTicker: buildAlertsByTickerIndex(alerts),
        })
        return updated
      },

      setAlertEnabled: (alert, enabled) => {
        const alerts = get().alerts.map((row) => (areAlertsEqual(row, alert) ? { ...row, enabled } : row))
        const updated = alerts.find((row) => areAlertsEqual(row, alert))
        if (!updated) {
          return
        }
        set({
          alerts,
          alertsByTicker: buildAlertsByTickerIndex(alerts),
        })
        if (enabled) {
          notifyAlertChartSubscribers(updated, 'add')
        } else {
          removeAlertChartLine(updated)
          notifyAlertChartSubscribers(updated, 'delete')
        }
      },

      openAlertDialog: (draft) => {
        set({ alertDraft: draft })
      },

      closeAlertDialog: () => {
        set({ alertDraft: null })
      },

      getAlertsByTicker: (ticker, onlyEnabled = true) =>
        getAlertsFromIndex(get().alertsByTicker, ticker, onlyEnabled),
    }),
    {
      name: 'alerts-zustand',
      storage: alertsLegacyStorage,
      partialize: (state) => ({ alerts: state.alerts }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.alertsByTicker = buildAlertsByTickerIndex(state.alerts ?? [])
        }
      },
    },
  ),
)

/** Хук: алерты текущего тикера в диалоге. */
export function useAlertsForTicker(ticker: string | undefined): Alert[] {
  return useAlertsStore((state) => {
    if (!ticker) {
      return EMPTY_ALERTS
    }
    return state.alertsByTicker[normalizeAlertTickerKey(ticker)] ?? EMPTY_ALERTS
  })
}

/** Хук: черновик диалога алерта. */
export function useAlertDraft(): AlertDraft | null {
  return useAlertsStore((state) => state.alertDraft)
}

/** Imperative API для datafeed / AlorChart вне React. */
export const alertsStoreApi = {
  getState: () => useAlertsStore.getState(),
  getAlertsByTicker: (ticker: string, onlyEnabled = true) =>
    useAlertsStore.getState().getAlertsByTicker(ticker, onlyEnabled),
  deleteAlert: (alert: Alert) => useAlertsStore.getState().deleteAlert(alert),
  setAlertEnabled: (alert: Alert, enabled: boolean) =>
    useAlertsStore.getState().setAlertEnabled(alert, enabled),
  updateAlertPrice: (alert: Alert, price: number) =>
    useAlertsStore.getState().updateAlertPrice(alert, price),
  openAlertDialog: (draft: AlertDraft) => useAlertsStore.getState().openAlertDialog(draft),
}

const finishAlertsStoreHydration = (): void => {
  const { alerts } = useAlertsStore.getState()
  useAlertsStore.setState({ alertsByTicker: buildAlertsByTickerIndex(alerts) })
  markAlertsStorageHydrated()
}

if (useAlertsStore.persist.hasHydrated()) {
  finishAlertsStoreHydration()
} else {
  useAlertsStore.persist.onFinishHydration(finishAlertsStoreHydration)
}

/** Хук: true после загрузки алертов из localStorage. */
export function useAlertsStoreHydrated(): boolean {
  const [hydrated, setHydrated] = useState(() => useAlertsStore.persist.hasHydrated())

  useEffect(() => {
    if (useAlertsStore.persist.hasHydrated()) {
      setHydrated(true)
      return
    }
    return useAlertsStore.persist.onFinishHydration(() => {
      setHydrated(true)
    })
  }, [])

  return hydrated
}

export type { Alert, AlertDraft } from './alerts.types'
